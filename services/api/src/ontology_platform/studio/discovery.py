"""Bounded operational discovery using the canonical SQL query authorization compiler."""

from typing import TYPE_CHECKING, Any
from urllib.parse import urlencode

from ontology_schema.models import OntologyDefinition
from sqlalchemy import case, func, literal, or_, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from ontology_platform.db.governance import missing
from ontology_platform.db.models import Object, Tenant
from ontology_platform.errors import ApplicationError
from ontology_platform.metadata.storage import active_definition
from ontology_platform.objects.validation import object_type
from ontology_platform.projects.browse import escape
from ontology_platform.queries.compiler import QueryCompiler
from ontology_platform.security.interfaces import Principal
from ontology_platform.studio.service import StudioService

if TYPE_CHECKING:
    from ontology_platform.studio.search import SearchOpen, SearchPage, SearchQuery, SearchTarget


def context(svc: StudioService, s: Session, p: Principal, ontology: str) -> OntologyDefinition:
    svc.authorizer.require(p, "schema:read", f"{p.tenant_id}/{ontology}")
    svc.authorizer.require(p, "object:query", f"{p.tenant_id}/{ontology}/queries")
    return active_definition(s, svc.ontology(s, p, ontology))


def object_search(svc: StudioService, s: Session, p: Principal, q: "SearchQuery") -> "SearchPage":
    from ontology_platform.studio.search import SearchPage, SearchResult

    if not q.ontology_id or not q.object_type_id:
        return SearchPage(
            results=[],
            has_more=False,
            next_offset=None,
            scope_notice=(
                "Objects requires an ontology ID and object type ID. "
                "One type is searched per request."
            ),
        )
    schema = context(svc, s, p, q.ontology_id)
    typed = object_type(schema, q.object_type_id)
    compiler = QueryCompiler(schema, p, svc.authorizer)
    visible = compiler.grant(typed.id).visible_properties
    # Existing canonical examples use factoryName/machineName/employeeName. Do not guess
    # arbitrary string fields such as descriptions, locations, status or free-form JSON.
    labels = [
        prop.id
        for prop in typed.properties
        if prop.id in {"name", typed.id[:1].lower() + typed.id[1:] + "Name"}
        and prop.data_type == "string"
        and not prop.array
        and (visible is None or prop.id in visible)
    ][:2]
    expressions = [compiler.text(Object, compiler.prop(typed.id, key).id) for key in labels]
    term = q.q  # Canonical string IDs may contain leading/trailing whitespace.
    match = or_(
        Object.object_id == term,
        *(e.ilike("%" + escape(term) + "%", escape="\\") for e in expressions),
    )
    label = (
        func.coalesce(*(func.nullif(e, "") for e in expressions), Object.object_id)
        if expressions
        else Object.object_id
    )
    statement = (
        select(Object.object_id, Object.updated_at, func.left(label, 300).label("label"))
        .where(compiler.authorized(Object, typed.id), match if term else literal(False))
        .order_by(case((Object.object_id == term, 0), else_=1), Object.object_id.collate("C"))
    )
    try:
        # No joins/traversals or client predicates. Existing grant complexity bounds still apply.
        s.execute(text("SET LOCAL statement_timeout = '2000ms'"))
        rows = list(s.execute(statement.offset(q.offset).limit(q.limit + 1)))
    except DBAPIError as exc:
        if getattr(exc.orig, "sqlstate", "") in {"57014", "55P03"}:
            raise ApplicationError(
                "query_timeout", "Search exceeded its database time budget", 503
            ) from exc
        raise
    more = len(rows) > q.limit
    return SearchPage(
        results=[
            SearchResult(
                kind="object",
                id=r.object_id,
                ontology_id=schema.id,
                object_type_id=typed.id,
                schema_version=schema.version,
                name=r.label[:300],
                description="",
                resource_type="Object",
                updated_at=r.updated_at,
            )
            for r in rows[: q.limit]
        ],
        has_more=more,
        next_offset=q.offset + q.limit if more and q.offset + q.limit <= 1000 else None,
        scope_notice=f"One type: {schema.id} / {typed.id}; active schema {schema.version}. "
        + (
            "Matches exact identity and permitted name fields. "
            if labels
            else "Identity-only matching; no permitted conventional name field. "
        )
        + (
            "Maximum 25 results per page and offset 1000; two-second SQL budget. "
            "Enter a query to search. Other types are outside this scope."
        ),
        explorer_target="/?"
        + urlencode(
            {
                "workspace": "explorer",
                "ontology": schema.id,
                "explorer_type": typed.id,
                "explorer_schema": schema.version,
            }
        ),
    )


def open_operational(svc: StudioService, p: Principal, body: "SearchOpen") -> "SearchTarget":
    from ontology_platform.queries.ast import QueryObject
    from ontology_platform.queries.service import serial
    from ontology_platform.studio.search import SearchTarget

    if body.mode != "view":
        raise ApplicationError("unsupported_mode", "Operational discovery supports View only", 422)
    assert body.ontology_id and body.object_type_id
    with svc.operation(p, "tenant:read", "studio") as s:
        s.scalar(select(Tenant).where(Tenant.id == p.tenant_id).with_for_update(read=True))
        svc.authorizer.require(p, "schema:read", f"{p.tenant_id}/{body.ontology_id}")
        schema = active_definition(s, svc.ontology(s, p, body.ontology_id))
        if schema.version != body.schema_version:
            raise ApplicationError(
                "search_schema_changed", "Active schema changed; search again", 409
            )
        typed = object_type(schema, body.object_type_id)
        detail = None
        params = {
            "workspace": "manager",
            "ontology": schema.id,
            "manager_type": body.object_type_id,
            "manager_schema": schema.version,
        }
        if body.kind == "object":
            svc.authorizer.require(p, "object:query", f"{p.tenant_id}/{schema.id}/queries")
            compiler = QueryCompiler(schema, p, svc.authorizer)
            visible = compiler.grant(typed.id).visible_properties
            selected = [
                prop.id for prop in typed.properties if visible is None or prop.id in visible
            ]
            if len(selected) > 32:
                raise ApplicationError(
                    "projection_required", "Use Explorer to select up to 32 properties", 422
                )
            columns: list[Any] = [
                Object.object_id,
                Object.tenant_id,
                Object.ontology_id,
                Object.object_type_id,
                Object.schema_version,
                Object.version,
                Object.created_at,
                Object.updated_at,
            ]
            for i, key in enumerate(selected):
                compiler.prop(typed.id, key)
                columns.extend(
                    [
                        Object.properties[key].label(f"p_{i}"),
                        Object.properties.has_key(key).label(f"has_{i}"),
                    ]
                )
            row = s.execute(
                select(*columns).where(
                    compiler.authorized(Object, typed.id), Object.object_id == body.id
                )
            ).first()
            if row is None:
                raise missing("Object")
            data = row._mapping
            detail = QueryObject(
                **{
                    key: data[key]
                    for key in (
                        "object_id",
                        "tenant_id",
                        "ontology_id",
                        "object_type_id",
                        "schema_version",
                        "version",
                        "created_at",
                        "updated_at",
                    )
                },
                properties={
                    key: serial(data[f"p_{i}"])
                    for i, key in enumerate(selected)
                    if data[f"has_{i}"]
                },
            )
            params = {
                "workspace": "explorer",
                "ontology": schema.id,
                "explorer_type": body.object_type_id,
                "explorer_object": body.id,
                "explorer_schema": schema.version,
            }
        # Operational identities never enter resource history/favorites.
        return SearchTarget(target="/?" + urlencode(params), object_detail=detail)
