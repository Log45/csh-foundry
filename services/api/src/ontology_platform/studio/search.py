"""Live PostgreSQL search. Visibility is part of every candidate query, before paging."""

from datetime import datetime
from typing import Any, Literal
from urllib.parse import urlencode
from uuid import UUID

from pydantic import Field, model_validator
from sqlalchemy import (
    String,
    case,
    cast,
    exists,
    func,
    literal,
    literal_column,
    null,
    or_,
    select,
    union_all,
)
from sqlalchemy.orm import InstrumentedAttribute, Session
from sqlalchemy.sql import ColumnElement, Select

from ontology_platform.db.governance import missing
from ontology_platform.db.models import (
    ApplicationVersion,
    DatasetVersion,
    Folder,
    ObjectType,
    Ontology,
    Project,
    ProjectMember,
    Resource,
    StudioPersonalization,
    Tenant,
)
from ontology_platform.errors import ApplicationError
from ontology_platform.projects.browse import entry, escape, folder_path
from ontology_platform.projects.contracts import FileEntry
from ontology_platform.queries.ast import QueryObject
from ontology_platform.security.interfaces import Principal
from ontology_platform.studio.catalog import APPS
from ontology_platform.studio.contracts import StudioModel, StudioOpen, StudioPreferences
from ontology_platform.studio.dataset_search import column_match, dataset_matches, eligible_versions
from ontology_platform.studio.service import StudioService


class SearchQuery(StudioModel):
    q: str = Field(default="", max_length=8192)
    mode: Literal["quick", "full"] = "full"
    kind: Literal["all", "app", "project", "folder", "resource", "object_type", "object"] = "all"
    resource_type: (
        Literal[
            "ONTOLOGY_OBJECT_TYPE",
            "ONTOLOGY_LINK_TYPE",
            "ONTOLOGY_ACTION",
            "ONTOLOGY_VERSION",
            "ARTIFACT",
            "DATASET",
            "PIPELINE",
            "MAPPING",
            "MEDIA_SET",
            "FUNCTION",
            "AUTOMATION",
            "APPLICATION",
        ]
        | None
    ) = None
    ontology_id: str | None = Field(default=None, min_length=1, max_length=200)
    object_type_id: str | None = Field(default=None, min_length=1, max_length=200)
    project_id: UUID | None = None
    folder_id: UUID | None = None
    creator: str | None = Field(default=None, min_length=1, max_length=200)
    updated_after: datetime | None = None
    limit: int = Field(default=25, ge=1, le=50)
    offset: int = Field(default=0, ge=0, le=10000)

    @model_validator(mode="after")
    def valid_scope(self) -> "SearchQuery":
        if self.kind != "object" and len(self.q) > 200:
            raise ValueError("Metadata queries are limited to 200 characters")
        if self.folder_id and not self.project_id:
            raise ValueError("Folder scope requires a Project")
        if self.updated_after and self.updated_after.tzinfo is None:
            raise ValueError("Updated time requires a timezone")
        if self.mode == "quick" and (self.limit > 12 or self.offset):
            raise ValueError("Quicksearch is limited to 12 results without pagination")
        if self.kind == "object" and (
            self.mode != "full"
            or self.limit > 25
            or self.offset > 1000
            or any((self.project_id, self.resource_type, self.creator, self.updated_after))
        ):
            raise ValueError(
                "Objects requires full mode, limit <=25, offset <=1000 and ontology/type scope only"
            )
        return self


class SearchIdentity(StudioModel):
    kind: Literal["app", "resource", "project", "folder", "object_type", "object"]
    id: str = Field(min_length=1)
    project_id: UUID | None = None

    ontology_id: str | None = Field(default=None, max_length=200)
    object_type_id: str | None = Field(default=None, min_length=1, max_length=200)
    schema_version: str | None = Field(default=None, min_length=1, max_length=200)
    dataset_version_id: UUID | None = None

    @model_validator(mode="after")
    def valid_id(self) -> "SearchIdentity":
        if self.kind != "object" and len(self.id) > 200:
            raise ValueError("Metadata identities are limited to 200 characters")
        if self.dataset_version_id and self.kind != "resource":
            raise ValueError("Dataset version context requires a resource identity")
        if self.kind in {"resource", "project", "folder"}:
            self.id = str(UUID(self.id))
        if self.kind == "folder" and self.project_id is None:
            raise ValueError("Folder identity requires a Project")
        if self.kind in {"object_type", "object"} and not (
            self.ontology_id and self.object_type_id and self.schema_version
        ):
            raise ValueError("Operational identity requires ontology, type and schema context")
        if self.kind == "object_type" and self.id != self.object_type_id:
            raise ValueError("Type identity must equal the stable type ID")
        return self


class SearchOpen(SearchIdentity):
    mode: Literal["view", "edit", "run"] = "view"


class SearchResult(SearchIdentity):
    name: str
    description: str
    resource_type: str
    published: bool = False
    updated_at: datetime | None = None
    file: FileEntry | None = None
    matched_columns: list[str] = Field(default_factory=list)
    columns_truncated: bool = False


class SearchPage(StudioModel):
    results: list[SearchResult]
    next_offset: int | None
    has_more: bool
    scope_notice: str | None = None
    explorer_target: str | None = None


class SearchTarget(StudioModel):
    target: str
    object_detail: QueryObject | None = None


def direct(p: Principal) -> None:
    if p.principal_type != "user" or p.share_id or p.authentication_method in {"job", "delegated"}:
        raise ApplicationError("forbidden", "Search requires a direct user session", 403)


def vector(
    name: ColumnElement[str] | InstrumentedAttribute[str],
    description: ColumnElement[str] | InstrumentedAttribute[str],
) -> ColumnElement[Any]:
    # Keep identical to the expression indexes; simple avoids language-dependent stemming.
    return func.to_tsvector(
        literal_column("'simple'::regconfig"), name + literal(" ") + description
    )


def search(svc: StudioService, p: Principal, q: SearchQuery) -> SearchPage:
    direct(p)
    # SHARE serializes with existing governance mutations, but concurrent search readers do
    # not acquire the tenant FOR UPDATE lock or initialize/lock a personalization row.
    with svc.operation(p, "tenant:read", "studio") as s:
        s.scalar(select(Tenant).where(Tenant.id == p.tenant_id).with_for_update(read=True))
        if q.kind == "object":
            from ontology_platform.studio.discovery import object_search

            return object_search(svc, s, p, q)
        return search_in(svc, s, p, q)


def search_in(svc: StudioService, s: Session, p: Principal, q: SearchQuery) -> SearchPage:
    term = q.q.strip()
    favorites: list[object] = []
    recent: list[object] = []
    prefs = s.get(StudioPersonalization, (p.tenant_id, p.principal_id))
    if prefs:
        favorites = list(prefs.favorites)
        if StudioPreferences.model_validate(prefs.preferences).history_enabled:
            recent = list(prefs.recent)
    membership = exists(
        select(ProjectMember.project_id).where(
            ProjectMember.tenant_id == p.tenant_id,
            ProjectMember.project_id == Project.id,
            ProjectMember.principal_id == p.principal_id,
        )
    )
    accessible = select(Project.id).where(
        Project.tenant_id == p.tenant_id,
        Project.state == "ACTIVE",
        membership,
    )
    queries = []
    # Permission failures remove an entire family before any ranking or paging.
    try:
        svc.authorizer.require(p, "project:read", f"{p.tenant_id}/projects")
        can_files = True
    except ApplicationError as exc:
        if exc.status_code != 403:
            raise
        can_files = False
    if q.project_id:
        project, _ = svc.project(s, p, q.project_id)
        if project.state != "ACTIVE":
            raise missing("Project")
    descendants = None
    if q.folder_id:
        folder_path(s, p, q.project_id, q.folder_id)
        descendants = (
            select(Folder.id)
            .where(
                Folder.tenant_id == p.tenant_id,
                Folder.project_id == q.project_id,
                Folder.id == q.folder_id,
                Folder.state == "ACTIVE",
            )
            .cte("search_descendants", recursive=True)
        )
        descendants = descendants.union_all(
            select(Folder.id)
            .join(
                descendants,
                Folder.parent_id == descendants.c.id,
            )
            .where(
                Folder.tenant_id == p.tenant_id,
                Folder.project_id == q.project_id,
                Folder.state == "ACTIVE",
            )
        )

    def candidate(
        kind: str,
        key: ColumnElement[Any] | InstrumentedAttribute[Any],
        project: ColumnElement[Any] | InstrumentedAttribute[Any],
        name: ColumnElement[str] | InstrumentedAttribute[str],
        description: ColumnElement[str] | InstrumentedAttribute[str],
        resource_type: ColumnElement[str] | InstrumentedAttribute[str],
        updated: ColumnElement[Any] | InstrumentedAttribute[Any],
        published: ColumnElement[bool],
        base: Select[Any],
        extra: ColumnElement[Any] | None = None,
        ontology: ColumnElement[Any] | InstrumentedAttribute[Any] | None = None,
        type_id: ColumnElement[Any] | InstrumentedAttribute[Any] | None = None,
        schema: ColumnElement[Any] | InstrumentedAttribute[Any] | None = None,
    ) -> Select[Any]:
        title = func.lower(name)
        needle = func.lower(literal(term))
        title_match = name.ilike("%" + escape(term) + "%", escape="\\")
        score = case(
            (title == needle, 100),
            (name.ilike(escape(term) + "%", escape="\\"), 70),
            (title_match, 40),
            else_=10,
        )
        if term:
            if q.mode == "quick":
                base = base.where(title_match)
            else:
                tsquery = func.plainto_tsquery("simple", term)
                base = base.where(
                    or_(
                        vector(name, description).op("@@")(tsquery),
                        extra if extra is not None else literal(False),
                        # Literal punctuation-only input is never interpreted as tsquery syntax.
                        (func.numnode(tsquery) == 0)
                        & name.ilike("%" + escape(term) + "%", escape="\\"),
                    )
                )
        boost: ColumnElement[int] = literal(0)
        for values, weight in ((favorites, 4), (recent, 2)):
            for identity in values:
                if isinstance(identity, dict) and identity.get("kind") == kind:
                    boost = boost + case((cast(key, String) == identity.get("id"), weight), else_=0)
        return base.with_only_columns(
            literal(kind).label("kind"),
            cast(key, String).label("id"),
            project.label("project_id"),
            name.label("name"),
            description.label("description"),
            resource_type.label("resource_type"),
            updated.label("updated_at"),
            published.label("published"),
            (score + boost).label("score"),
            (ontology if ontology is not None else null()).label("ontology_id"),
            (type_id if type_id is not None else null()).label("object_type_id"),
            (schema if schema is not None else null()).label("schema_version"),
        )

    if can_files:
        resources = select(Resource).where(
            Resource.tenant_id == p.tenant_id,
            Resource.state == "ACTIVE",
            svc.visible(p),
            Resource.project_id.in_(
                select(Project.id).where(
                    Project.tenant_id == p.tenant_id, Project.state == "ACTIVE"
                )
            ),
        )
        permitted = []
        for ontology in s.scalars(
            resources.with_only_columns(Resource.ontology_id)
            .where(Resource.resource_type.startswith("ONTOLOGY_", autoescape=True))
            .distinct()
        ):
            try:
                svc.authorizer.require(p, "schema:read", f"{p.tenant_id}/{ontology}")
                permitted.append(ontology)
            except ApplicationError as exc:
                if exc.status_code != 403:
                    raise
        resources = resources.where(
            or_(
                ~Resource.resource_type.startswith("ONTOLOGY_", autoescape=True),
                Resource.ontology_id.in_(permitted),
            )
        )
        active_type = exists(
            select(ObjectType.id)
            .join(
                Ontology,
                (
                    (Ontology.tenant_id == ObjectType.tenant_id)
                    & (Ontology.id == ObjectType.ontology_id)
                    & (Ontology.active_version == ObjectType.schema_version)
                ),
            )
            .where(
                ObjectType.tenant_id == p.tenant_id,
                ObjectType.ontology_id == Resource.ontology_id,
                ObjectType.id == Resource.entity_id,
                ObjectType.schema_version == Resource.schema_version,
            )
        )
        resources = resources.where(
            or_(Resource.resource_type != "ONTOLOGY_OBJECT_TYPE", active_type)
        )
        type_match = exists(
            select(ObjectType.id).where(
                ObjectType.tenant_id == p.tenant_id,
                ObjectType.ontology_id == Resource.ontology_id,
                ObjectType.id == Resource.entity_id,
                ObjectType.schema_version == Resource.schema_version,
                or_(
                    ObjectType.id.ilike("%" + escape(term) + "%", escape="\\"),
                    ObjectType.definition["name"].astext.ilike(
                        "%" + escape(term) + "%", escape="\\"
                    ),
                    ObjectType.definition["description"].astext.ilike(
                        "%" + escape(term) + "%", escape="\\"
                    ),
                ),
            )
        ) & (Resource.resource_type == "ONTOLOGY_OBJECT_TYPE")
        publication = exists(
            select(ApplicationVersion.id).where(
                ApplicationVersion.tenant_id == p.tenant_id,
                ApplicationVersion.application_id == Resource.id,
            )
        )
        if q.ontology_id:
            resources = resources.where(Resource.ontology_id == q.ontology_id)
        if q.object_type_id:
            resources = resources.where(Resource.entity_id == q.object_type_id)
        if q.kind == "app":
            resources = resources.where(Resource.resource_type == "APPLICATION", publication)
        if q.kind in {"all", "app", "resource"}:
            if q.resource_type:
                resources = resources.where(Resource.resource_type == q.resource_type)
            if q.project_id:
                resources = resources.where(Resource.project_id == q.project_id)
            if descendants is not None:
                resources = resources.where(Resource.folder_id.in_(select(descendants.c.id)))
            if q.creator:
                resources = resources.where(Resource.created_by == q.creator)
            if q.updated_after:
                resources = resources.where(Resource.updated_at >= q.updated_after)
            queries.append(
                candidate(
                    "resource",
                    Resource.id,
                    Resource.project_id,
                    Resource.name,
                    Resource.description,
                    Resource.resource_type,
                    Resource.updated_at,
                    publication,
                    resources,
                    ontology=Resource.ontology_id,
                    type_id=Resource.entity_id,
                    schema=Resource.schema_version,
                    extra=or_(column_match(p, term), type_match) if q.mode == "full" else None,
                )
            )
        if not any((q.resource_type, q.ontology_id, q.object_type_id)) and q.kind in {
            "all",
            "project",
            "folder",
        }:
            for model, kind in ((Project, "project"), (Folder, "folder")):
                if q.kind not in {"all", kind} or (model is Project and q.folder_id):
                    continue
                project_col = Project.id if model is Project else Folder.project_id
                base = select(model).where(
                    model.tenant_id == p.tenant_id,
                    model.state == "ACTIVE",
                    project_col.in_(accessible),
                )
                if q.project_id:
                    base = base.where(project_col == q.project_id)
                if descendants is not None:
                    base = base.where(Folder.id.in_(select(descendants.c.id)))
                if q.creator:
                    base = base.where(model.created_by == q.creator)
                if q.updated_after:
                    base = base.where(model.updated_at >= q.updated_after)
                queries.append(
                    candidate(
                        kind,
                        model.id,
                        project_col,
                        model.name,
                        Project.description if model is Project else literal(""),
                        literal(kind.title()),
                        model.updated_at,
                        literal(False),
                        base,
                    )
                )
    if (
        q.mode == "full"
        and q.kind in {"all", "object_type"}
        and (
            q.resource_type in {None, "ONTOLOGY_OBJECT_TYPE"}
            and not any((q.project_id, q.folder_id, q.creator, q.updated_after))
        )
    ):
        permitted = []
        for ontology in s.scalars(
            select(Ontology.id)
            .where(Ontology.tenant_id == p.tenant_id, Ontology.active_version.is_not(None))
            .order_by(Ontology.id)
        ):
            if q.ontology_id and ontology != q.ontology_id:
                continue
            try:
                svc.authorizer.require(p, "schema:read", f"{p.tenant_id}/{ontology}")
                permitted.append(ontology)
            except ApplicationError as exc:
                if exc.status_code != 403:
                    raise
        if permitted:
            list(
                s.scalars(
                    select(Ontology)
                    .where(Ontology.tenant_id == p.tenant_id, Ontology.id.in_(permitted))
                    .order_by(Ontology.id)
                    .with_for_update(read=True)
                )
            )
        types_base = (
            select(ObjectType)
            .join(
                Ontology,
                (
                    (Ontology.tenant_id == ObjectType.tenant_id)
                    & (Ontology.id == ObjectType.ontology_id)
                    & (Ontology.active_version == ObjectType.schema_version)
                ),
            )
            .where(ObjectType.tenant_id == p.tenant_id, ObjectType.ontology_id.in_(permitted))
        )
        if q.object_type_id:
            types_base = types_base.where(ObjectType.id == q.object_type_id)
        if q.kind != "object_type" and can_files:
            represented = exists(
                select(Resource.id).where(
                    Resource.tenant_id == p.tenant_id,
                    Resource.state == "ACTIVE",
                    svc.visible(p),
                    Resource.resource_type == "ONTOLOGY_OBJECT_TYPE",
                    Resource.ontology_id == ObjectType.ontology_id,
                    Resource.entity_id == ObjectType.id,
                    Resource.schema_version == ObjectType.schema_version,
                    Resource.project_id.in_(
                        select(Project.id).where(
                            Project.tenant_id == p.tenant_id, Project.state == "ACTIVE"
                        )
                    ),
                )
            )
            types_base = types_base.where(~represented)
        name = ObjectType.definition["name"].astext
        description = func.coalesce(ObjectType.definition["description"].astext, "")
        queries.append(
            candidate(
                "object_type",
                ObjectType.id,
                null(),
                name,
                description,
                literal("ONTOLOGY_OBJECT_TYPE"),
                null(),
                literal(False),
                types_base,
                extra=ObjectType.id.ilike("%" + escape(term) + "%", escape="\\"),
                ontology=ObjectType.ontology_id,
                type_id=ObjectType.id,
                schema=ObjectType.schema_version,
            )
        )
    if q.kind in {"all", "app"} and not any(
        (q.resource_type, q.project_id, q.creator, q.updated_after, q.ontology_id, q.object_type_id)
    ):
        for app in APPS:
            try:
                svc.registration(p, app.id)
            except ApplicationError as exc:
                if exc.status_code != 403:
                    raise
                continue
            queries.append(
                candidate(
                    "app",
                    literal(app.id),
                    null(),
                    literal(app.name),
                    literal(app.description),
                    literal("App"),
                    null(),
                    literal(False),
                    select(literal(1)),
                )
            )
    if not queries:
        return SearchPage(results=[], next_offset=None, has_more=False)
    combined = union_all(*queries).subquery()
    deduped = select(
        combined,
        func.row_number()
        .over(
            partition_by=[
                combined.c.kind,
                case(
                    (
                        combined.c.resource_type == "ONTOLOGY_OBJECT_TYPE",
                        combined.c.ontology_id,
                    ),
                    else_=combined.c.id,
                ),
                case(
                    (
                        combined.c.resource_type == "ONTOLOGY_OBJECT_TYPE",
                        combined.c.object_type_id,
                    ),
                    else_=combined.c.id,
                ),
            ],
            order_by=[combined.c.score.desc(), combined.c.id],
        )
        .label("reference_rank"),
    ).subquery()
    combined = (
        select(*[deduped.c[key] for key in combined.c.keys()])
        .where(deduped.c.reference_rank == 1)
        .subquery()
    )
    rows = list(
        s.execute(
            select(combined)
            .order_by(
                combined.c.score.desc(),
                func.lower(combined.c.name),
                combined.c.kind,
                combined.c.id,
                combined.c.project_id,
                combined.c.ontology_id,
            )
            .offset(q.offset)
            .limit(q.limit + 1)
        )
    )
    dataset_metadata = (
        dataset_matches(
            s,
            p,
            [
                UUID(r.id)
                for r in rows[: q.limit]
                if r.kind == "resource" and r.resource_type == "DATASET"
            ],
            term,
        )
        if q.mode == "full"
        else {}
    )
    results = []
    for row in rows[: q.limit]:
        file = None
        if row.kind in {"resource", "project", "folder"}:
            file = entry(svc, s, p, row.kind, UUID(row.id), row.project_id)
        results.append(
            SearchResult(
                kind=row.kind,
                id=row.id,
                project_id=row.project_id,
                name=row.name,
                description=row.description,
                resource_type=row.resource_type,
                updated_at=row.updated_at,
                published=row.published,
                file=file,
                ontology_id=row.ontology_id,
                object_type_id=row.object_type_id,
                schema_version=row.schema_version,
                **dataset_metadata.get(row.id, {}),
            )
        )
    more = len(rows) > q.limit
    return SearchPage(
        results=results,
        has_more=more,
        next_offset=q.offset + q.limit if more and q.offset + q.limit <= 10000 else None,
    )


def open_result(svc: StudioService, p: Principal, body: SearchOpen) -> SearchTarget:
    direct(p)
    if body.kind in {"object_type", "object"}:
        from ontology_platform.studio.discovery import open_operational

        return open_operational(svc, p, body)
    if body.kind == "app":
        launch = svc.open(
            p, StudioOpen(kind="app", id=body.id, mode=body.mode, ontology_id=body.ontology_id)
        )
        return SearchTarget(target=launch.target)
    if body.kind == "resource":
        with svc.scope(p) as s:
            row = svc.resource(s, p, UUID(body.id))
            bound = StudioService(svc.sessions, svc.authorizer, session=s)
            target = None
            if row.resource_type == "ONTOLOGY_OBJECT_TYPE" and body.mode == "view":
                from ontology_platform.studio.discovery import open_operational

                target = open_operational(
                    bound,
                    p,
                    SearchOpen(
                        kind="object_type",
                        id=row.entity_id,
                        ontology_id=row.ontology_id,
                        object_type_id=row.entity_id,
                        schema_version=row.schema_version,
                        mode=body.mode,
                    ),
                ).target
            if body.dataset_version_id:
                if row.resource_type != "DATASET":
                    raise missing("Dataset")
                version = s.scalar(
                    eligible_versions(p)
                    .where(
                        DatasetVersion.id == body.dataset_version_id,
                        DatasetVersion.artifact_id == row.id,
                    )
                    .with_only_columns(DatasetVersion.id)
                )
                if version is None:
                    raise missing("Dataset version")
            launch = bound.open(p, StudioOpen(kind="resource", id=body.id, mode=body.mode))
            target = target or launch.target
            if body.dataset_version_id:
                target += "&dataset_version=" + str(body.dataset_version_id)
            return SearchTarget(target=target)
    if body.mode != "view":
        raise ApplicationError("unsupported_mode", "Locations support View only", 422)
    with svc.scope(p) as s:
        project_id = UUID(body.id) if body.kind == "project" else body.project_id
        assert project_id is not None
        project, _ = svc.project(s, p, project_id)
        if project.state != "ACTIVE":
            raise missing("Project")
        params = {
            "workspace": "files",
            "files_scope": body.kind,
            "files_project_id": str(project_id),
        }
        if body.kind == "folder":
            folder_path(s, p, project_id, UUID(body.id))
            params["files_folder_id"] = body.id
        return SearchTarget(target="/?" + urlencode(params))
