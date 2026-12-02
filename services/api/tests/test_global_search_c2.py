"""C2 canonical metadata, lifecycle and SQL authorization acceptance on real PostgreSQL."""

from urllib.parse import parse_qs, urlsplit

import pytest
from ontology_platform.db.models import Object
from ontology_platform.errors import ApplicationError
from ontology_platform.projects.service import ProjectService
from ontology_platform.security.query import QueryGrant
from ontology_platform.studio.search import SearchOpen, SearchQuery, open_result, search
from ontology_platform.studio.service import StudioService
from pydantic import ValidationError
from sqlalchemy import delete
from test_artifacts import store  # noqa: F401
from test_datasets import commit, dataset, initiate, make_service
from test_global_search import setup
from test_phase1 import active, database, factory, machine, world  # noqa: F401
from test_projects import resource
from test_security_platform import restrict, security  # noqa: F401

pytestmark = pytest.mark.integration


def query(**values):
    return SearchQuery(
        kind="object", ontology_id="manufacturing", object_type_id="Factory", **values
    )


def test_c2_contract_bounds_and_opaque_identity():
    identity = SearchOpen(
        kind="object", id="a/b ?#東京", ontology_id="m", object_type_id="T", schema_version="1"
    )
    assert identity.id == "a/b ?#東京"
    for values in (
        {"mode": "quick", "limit": 12},
        {"limit": 26},
        {"offset": 1001},
        {"q": "x" * 8193},
    ):
        with pytest.raises(ValidationError):
            query(**values)
    assert query(q="x" * 500).q == "x" * 500
    with pytest.raises(ValidationError):
        SearchOpen(kind="object", id="valid")


def test_active_type_discovery_registry_identity_and_collisions(world):  # noqa: F811
    w = world
    # Draft only is outside discovery.
    w.registry.create(w.actor, w.definition)
    svc, projects, p, _ = setup(w)
    assert not search(svc, w.actor, SearchQuery(kind="object_type")).results
    w.registry.publish(w.actor, w.definition.id, w.definition.version)
    w.registry.activate(w.actor, w.definition.id, w.definition.version)
    types = search(svc, w.actor, SearchQuery(kind="object_type", q="Machine")).results
    assert [(r.ontology_id, r.id) for r in types] == [("manufacturing", "Machine")]
    a = resource(projects, w.actor, p.id, name="Machine alias")
    # Registered Machine is represented once in All, preserving C1 resource identity.
    assert [(r.kind, r.id) for r in search(svc, w.actor, SearchQuery(q="Machine")).results] == [
        ("resource", str(a.id))
    ]
    assert (
        search(svc, w.actor, SearchQuery(q="Machine", kind="object_type")).results[0].id
        == "Machine"
    )
    target = open_result(
        svc,
        w.actor,
        SearchOpen(
            **types[0].model_dump(
                include={"kind", "id", "ontology_id", "object_type_id", "schema_version"}
            )
        ),
    ).target
    assert parse_qs(urlsplit(target).query)["manager_type"] == ["Machine"]
    from test_projects import project

    other_project = project(projects, w.actor, "Second Project")
    resource(projects, w.actor, other_project.id, name="Machine alias two")
    assert len(search(svc, w.actor, SearchQuery(q="Machine")).results) == 1
    assert len(search(svc, w.actor, SearchQuery(q="Machine", mode="quick", limit=12)).results) == 1
    second = w.definition.model_copy(
        update={
            "id": "second",
            "object_types": tuple(
                t.model_copy(update={"name": "Milling cell", "description": "precision spindle"})
                if t.id == "Machine"
                else t
                for t in w.definition.object_types
            ),
        }
    )
    w.registry.create(w.actor, second)
    w.registry.publish(w.actor, second.id, second.version)
    w.registry.activate(w.actor, second.id, second.version)
    assert {
        r.ontology_id
        for r in search(svc, w.actor, SearchQuery(q="Machine", kind="object_type")).results
    } == {"manufacturing", "second"}

    assert (
        search(svc, w.actor, SearchQuery(q="Milling", kind="object_type")).results[0].ontology_id
        == "second"
    )
    assert (
        search(svc, w.actor, SearchQuery(q="spindle", kind="object_type")).results[0].id
        == "Machine"
    )
    assert {r.kind for r in search(svc, w.actor, SearchQuery(ontology_id="second")).results} == {
        "object_type"
    }
    assert not search(svc, w.actor, SearchQuery(q="Milling", kind="resource")).results
    inactive = second.model_copy(
        update={
            "version": "1.1.0",
            "object_types": tuple(
                t.model_copy(update={"name": "InactiveUnique"}) for t in second.object_types
            ),
        }
    )
    w.registry.draft(w.actor, second.id, inactive)
    w.registry.publish(w.actor, second.id, inactive.version)
    assert not search(svc, w.actor, SearchQuery(q="InactiveUnique", kind="object_type")).results

    class SchemaOnly:
        def require(self, principal, operation, resource):
            if operation.startswith("object:"):
                raise ApplicationError("forbidden", "No object authority", 403)
            w.registry.authorizer.require(principal, operation, resource)

    restricted = StudioService(w.sessions, SchemaOnly())
    assert search(restricted, w.actor, SearchQuery(q="Milling", kind="object_type")).results
    with pytest.raises(ApplicationError):
        search(restricted, w.actor, query(q="F1"))


def test_label_identity_paging_deletion_activation_and_scope(world):  # noqa: F811
    w = world
    active(w)
    svc = StudioService(w.sessions, w.registry.authorizer)
    opaque = "FAC/a ?#東京"
    w.objects.create(w.actor, w.definition.id, factory(" spaced ", factoryName="Padded identity"))
    assert search(svc, w.actor, query(q=" spaced ")).results[0].id == " spaced "
    w.objects.create(w.actor, w.definition.id, factory(opaque, factoryName="Unique label"))
    w.objects.create(w.actor, w.definition.id, machine("MCH-1", machineName="Unique label"))
    for i in range(30):
        w.objects.create(w.actor, w.definition.id, factory(f"FAC-{i:03}", factoryName="Common"))
    page = search(svc, w.actor, query(q="Common"))
    assert len(page.results) == 25 and page.has_more and page.next_offset == 25
    tail = search(svc, w.actor, query(q="Common", offset=25))
    assert len(tail.results) == 5 and not tail.has_more
    assert len({r.id for r in page.results + tail.results}) == 30
    assert "Other types are outside" in page.scope_notice
    assert search(svc, w.actor, SearchQuery(kind="object")).scope_notice
    assert not search(svc, w.actor, query()).results
    exact = search(svc, w.actor, query(q=opaque)).results[0]
    assert exact.name == "Unique label" and exact.id == opaque
    assert len(search(svc, w.actor, query(q="Unique")).results) == 1
    identity = exact.model_dump(
        include={"kind", "id", "ontology_id", "object_type_id", "schema_version"}
    )
    opened = open_result(svc, w.actor, SearchOpen(**identity))
    assert parse_qs(urlsplit(opened.target).query)["explorer_object"] == [opaque]
    assert opened.object_detail.properties["factoryName"] == "Unique label"
    assert not svc.get(w.actor).recent
    with w.sessions.begin() as s:
        s.execute(
            delete(Object).where(Object.tenant_id == w.actor.tenant_id, Object.object_id == opaque)
        )
    assert not search(svc, w.actor, query(q=opaque)).results
    with pytest.raises(ApplicationError):
        open_result(svc, w.actor, SearchOpen(**identity))
    changed = w.definition.model_copy(update={"version": "1.1.0"})
    w.registry.draft(w.actor, changed.id, changed)
    w.registry.publish(w.actor, changed.id, changed.version)
    w.registry.activate(w.actor, changed.id, changed.version)
    with pytest.raises(ApplicationError, match="Active schema changed"):
        open_result(svc, w.actor, SearchOpen(**identity))


def test_hidden_predicates_labels_and_rows_before_pagination(world):  # noqa: F811
    w = world
    active(w)
    w.objects.create(
        w.actor,
        w.definition.id,
        factory("visible", factoryName="secret needle", location="allowed"),
    )
    w.objects.create(
        w.actor, w.definition.id, factory("hidden", factoryName="secret needle", location="denied")
    )

    class Policy:
        def require(self, principal, operation, resource):
            w.registry.authorizer.require(principal, operation, resource)

        def query_grant(self, principal, ontology_id, object_type):
            return QueryGrant(
                revision="1",
                visible_properties=("factoryId",),
                filter={"property": "location", "operator": "eq", "value": "allowed"},
            )

    svc = StudioService(w.sessions, Policy())
    assert not search(svc, w.actor, query(q="needle")).results
    assert not search(svc, w.actor, query(q="denied")).results
    assert not search(svc, w.actor, query(q="hidden", limit=1)).results
    result = search(svc, w.actor, query(q="visible", limit=1)).results[0]
    assert (
        result.name == "visible"
        and "Identity-only" in search(svc, w.actor, query(q="visible")).scope_notice
    )
    opened = open_result(
        svc,
        w.actor,
        SearchOpen(
            kind="object",
            id=result.id,
            ontology_id="manufacturing",
            object_type_id="Factory",
            schema_version="1.0.0",
        ),
    )
    assert opened.object_detail.properties == {"factoryId": "visible"}
    assert "needle" not in opened.model_dump_json()


def test_dataset_schema_replacement_pending_failed_and_archive(world, store):  # noqa: F811
    w = world
    ds = make_service(w, store)
    item = dataset(ds, w.actor)
    svc = StudioService(w.sessions, w.registry.authorizer)
    v1 = commit(ds, w.actor, item.id, b"temperatureOld,temperatureOther\n1,2\n")
    results = search(svc, w.actor, SearchQuery(q="temperature")).results
    assert len(results) == 1
    assert results[0].dataset_version_id == v1.id
    assert results[0].matched_columns == ["temperatureOld", "temperatureOther"]
    pending = initiate(ds, w.actor, item.id, b"pendingColumn\n1\n")
    failed = commit(ds, w.actor, item.id, b"bad,bad\n1,2\n")
    assert failed.state == "FAILED"
    assert search(svc, w.actor, SearchQuery(q="temperature")).results[0].dataset_version_id == v1.id
    assert not search(svc, w.actor, SearchQuery(q="pendingColumn")).results
    assert not search(svc, w.actor, SearchQuery(q="temperature", mode="quick", limit=12)).results
    v2 = commit(ds, w.actor, item.id, b"newColumn\n3\n")
    assert not search(svc, w.actor, SearchQuery(q="temperature")).results
    current = search(svc, w.actor, SearchQuery(q="newColumn")).results[0]
    assert current.dataset_version_id == v2.id and pending.id != v2.id
    import io

    data = b"pendingColumn\n1\n"
    ds.upload(w.actor, item.id, pending.id, io.BytesIO(data), len(data), pending.checksum)
    ds.finalize_dataset(w.actor, item.id, pending.id)
    assert not search(svc, w.actor, SearchQuery(q="pendingColumn")).results
    assert search(svc, w.actor, SearchQuery(q="newColumn")).results[0].dataset_version_id == v2.id
    # Prior searched immutable version can still be opened with explicit identity.
    assert (
        "dataset_version=" + str(v1.id)
        in open_result(
            svc, w.actor, SearchOpen(kind="resource", id=str(item.id), dataset_version_id=v1.id)
        ).target
    )
    with pytest.raises(ApplicationError):
        open_result(
            svc, w.actor, SearchOpen(kind="resource", id=str(item.id), dataset_version_id=failed.id)
        )
    ProjectService(w.sessions, w.registry.authorizer).update_resource(
        w.actor, item.id, None, item.revision
    )
    assert not search(svc, w.actor, SearchQuery(q="newColumn")).results
    with pytest.raises(ApplicationError):
        open_result(
            svc, w.actor, SearchOpen(kind="resource", id=str(item.id), dataset_version_id=v1.id)
        )


def test_real_abac_property_revocation_and_tenant_isolation(security):  # noqa: F811
    from uuid import uuid4

    from ontology_platform.security.admin import AssignmentInput
    from ontology_platform.security.bootstrap import bootstrap
    from test_security_platform import ISSUER

    w, auth, admin_service, admin, reader, _ = security
    svc = StudioService(w.sessions, auth)
    restrict(
        admin_service, admin, principal_id=reader.principal_id, visible_properties=["factoryId"]
    )
    assert not search(svc, reader, query(q="Factory")).results
    assert not search(svc, reader, query(q="F2")).results
    result = search(svc, reader, query(q="F1")).results[0]
    identity = result.model_dump(
        include={"kind", "id", "ontology_id", "object_type_id", "schema_version"}
    )
    assert open_result(svc, reader, SearchOpen(**identity)).object_detail.properties == {
        "factoryId": "F1"
    }
    other = uuid4()
    with w.sessions.begin() as s:
        bootstrap(s, other, ISSUER, "admin", "Second tenant")
    selected = admin.model_copy(update={"tenant_id": other})
    assert not search(svc, selected, SearchQuery(kind="object_type")).results
    admin_service.assign(
        admin, AssignmentInput(principal_id=reader.principal_id, role_id="reader"), revoke=True
    )
    with pytest.raises(ApplicationError):
        search(svc, reader, query(q="F1"))
    with pytest.raises(ApplicationError):
        open_result(svc, reader, SearchOpen(**identity))


def test_ingested_objects_discovered_through_canonical_materialization(database, tmp_path):  # noqa: F811
    from test_ingestion import finish, submit
    from test_ingestion import setup as ingestion_setup

    ingestion = ingestion_setup(database, tmp_path)
    w, _, _ = ingestion
    run = finish(ingestion, submit(ingestion))
    assert run.status == "COMPLETED"
    svc = StudioService(w.sessions, w.registry.authorizer)
    assert search(svc, w.actor, query(q="FAC-001")).results[0].id == "FAC-001"
    assert (
        search(
            svc,
            w.actor,
            SearchQuery(
                kind="object", ontology_id="manufacturing", object_type_id="Machine", q="MCH-001"
            ),
        )
        .results[0]
        .id
        == "MCH-001"
    )


def test_bounded_columns_metadata_only_and_visibility(security, store):  # noqa: F811
    from ontology_platform.projects.contracts import ShareChange
    from test_projects import grant_projects, project

    w, auth, administration, owner, reader, _ = security
    grant_projects(administration, owner, reader)
    ds = make_service(w, store, auth)
    item = dataset(ds, owner)
    column_names = [f"sensor{i}" for i in range(8)]
    commit(
        ds,
        owner,
        item.id,
        (",".join(column_names) + "\n" + ",".join("1" for _ in column_names) + "\n").encode(),
    )
    svc = StudioService(w.sessions, auth)
    assert not search(svc, reader, SearchQuery(q="sensor")).results
    projects = ProjectService(w.sessions, auth)
    recipient = project(projects, reader)
    from ontology_platform.projects.contracts import MemberChange

    projects.member(
        reader,
        recipient.id,
        MemberChange(principal_id=owner.principal_id, role="viewer", expected_revision=1),
    )
    projects.share(
        owner, item.id, ShareChange(project_id=recipient.id, enabled=True, expected_revision=1)
    )
    result = search(svc, reader, SearchQuery(q="sensor")).results[0]
    assert result.matched_columns == column_names[:5] and result.columns_truncated
    assert result.file.location == []
    projects.share(
        owner, item.id, ShareChange(project_id=recipient.id, enabled=False, expected_revision=2)
    )
    assert not search(svc, reader, SearchQuery(q="sensor")).results
    empty = dataset(ds, owner)
    result = next(
        r for r in search(svc, owner, SearchQuery(q=empty.name)).results if r.id == str(empty.id)
    )
    assert result.dataset_version_id is None and result.matched_columns == []
