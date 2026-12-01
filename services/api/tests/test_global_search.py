"""C1 acceptance against real PostgreSQL; candidates are governed before paging."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from ontology_platform.applications.service import ApplicationService
from ontology_platform.artifacts.contracts import CreateArtifact
from ontology_platform.db.models import Resource, StudioPersonalization
from ontology_platform.errors import ApplicationError
from ontology_platform.projects.contracts import (
    CreateFolder,
    MemberChange,
    ShareChange,
    UpdateResource,
)
from ontology_platform.projects.service import ProjectService
from ontology_platform.studio.contracts import StudioFavoriteChange
from ontology_platform.studio.search import SearchOpen, SearchQuery, open_result, search
from ontology_platform.studio.service import StudioService
from pydantic import ValidationError
from sqlalchemy import select
from test_phase1 import active, client_for, database, world  # noqa: F401
from test_projects import grant_projects, project, resource
from test_security_platform import security  # noqa: F401

pytestmark = pytest.mark.integration


def setup(w):
    svc = StudioService(w.sessions, w.registry.authorizer)
    projects = ProjectService(w.sessions, w.registry.authorizer)
    p = project(projects, w.actor)
    apps = ApplicationService(w.sessions, w.registry.authorizer)
    return svc, projects, p, apps


def test_query_contract_bounds():
    for values in (
        {"q": "x" * 201},
        {"offset": 10001},
        {"kind": "unknown"},
        {"folder_id": uuid4()},
        {"mode": "quick", "limit": 13},
        {"updated_after": "2026-12-01T00:00:00"},
    ):
        with pytest.raises(ValidationError):
            SearchQuery(**values)
    with pytest.raises(ValidationError):
        SearchOpen(kind="resource", id="/redirect")


def test_titles_descriptions_literal_unicode_paging_and_history(world):  # noqa: F811
    w = world
    svc, projects, p, apps = setup(w)
    ids = []
    for i in range(71):
        r = apps.create(w.actor, p.id, CreateArtifact(name=f"Motor {i:02}"))
        ids.append(str(r.id))
    special = apps.create(w.actor, p.id, CreateArtifact(name="100%_東京 !"))
    renamed = projects.update_resource(
        w.actor,
        special.id,
        UpdateResource(name=special.name, description="rare turbine", expected_revision=1),
        1,
    )
    assert len(search(svc, w.actor, SearchQuery(q="rare", mode="quick", limit=12)).results) == 0
    assert [r.id for r in search(svc, w.actor, SearchQuery(q="turbine")).results] == [
        str(special.id)
    ]
    for term in ("%_", "東京", "!"):
        assert [
            r.id for r in search(svc, w.actor, SearchQuery(q=term, mode="quick", limit=12)).results
        ] == [str(special.id)]
    assert search(svc, w.actor, SearchQuery(q="' & | : !")).results == []
    first = search(svc, w.actor, SearchQuery(q="Motor", limit=50))
    second = search(svc, w.actor, SearchQuery(q="Motor", limit=50, offset=first.next_offset))
    assert [r.id for r in first.results + second.results] == ids
    assert not second.has_more
    with w.sessions() as s:
        assert s.get(StudioPersonalization, (w.actor.tenant_id, w.actor.principal_id)) is None
    svc.favorite(w.actor, StudioFavoriteChange(kind="resource", id=ids[-1], enabled=True))
    assert search(svc, w.actor, SearchQuery(q="Motor")).results[0].id == ids[-1]
    assert svc.get(w.actor).recent == []
    target = open_result(svc, w.actor, SearchOpen(kind="resource", id=ids[-1])).target
    assert ids[-1] in target and len(svc.get(w.actor).recent) == 1
    projects.update_resource(w.actor, special.id, None, renamed.revision)
    assert not search(svc, w.actor, SearchQuery(q="turbine")).results


def test_visibility_before_paging_sharing_paths_and_scopes(security):  # noqa: F811
    w, auth, admin_service, owner, reader, _ = security
    grant_projects(admin_service, owner, reader)
    svc = StudioService(w.sessions, auth)
    projects = ProjectService(w.sessions, auth)
    p = project(projects, reader)
    projects.member(
        reader,
        p.id,
        MemberChange(principal_id=owner.principal_id, role="viewer", expected_revision=1),
    )
    apps = ApplicationService(w.sessions, auth)
    private = project(projects, owner, "Hidden Project")
    shared = resource(projects, owner, private.id, name="Shared turbine")
    for i in range(26):
        apps.create(owner, private.id, CreateArtifact(name=f"Turbine private {i}"))
    assert not search(svc, reader, SearchQuery(q="turbine")).results
    shared = projects.share(
        owner, shared.id, ShareChange(project_id=p.id, enabled=True, expected_revision=1)
    )
    page = search(svc, reader, SearchQuery(q="turbine", limit=1))
    assert [r.id for r in page.results] == [str(shared.id)] and not page.has_more
    assert page.results[0].file.location == []
    assert "Hidden Project" not in page.model_dump_json()
    assert not search(svc, reader, SearchQuery(q="turbine", project_id=p.id)).results
    folder = projects.create_folder(reader, p.id, CreateFolder(name="Workshop"))
    moved = projects.update_resource(
        owner,
        shared.id,
        UpdateResource(name="Renamed engine", expected_revision=shared.revision),
        shared.revision,
    )
    assert not search(svc, reader, SearchQuery(q="turbine")).results
    assert search(svc, reader, SearchQuery(q="engine")).results[0].id == str(shared.id)
    assert (
        "files_folder_id=" + str(folder.id)
        in open_result(
            svc, reader, SearchOpen(kind="folder", id=str(folder.id), project_id=p.id)
        ).target
    )
    assert (
        "files_scope=project"
        in open_result(svc, reader, SearchOpen(kind="project", id=str(p.id))).target
    )
    projects.share(
        owner,
        shared.id,
        ShareChange(project_id=p.id, enabled=False, expected_revision=moved.revision),
    )
    assert not search(svc, reader, SearchQuery(q="engine")).results
    with pytest.raises(ApplicationError):
        open_result(svc, reader, SearchOpen(kind="resource", id=str(shared.id)))


def test_drafts_metadata_filters_and_restricted_contexts(world):  # noqa: F811
    w = world
    svc, projects, p, apps = setup(w)
    draft = apps.create(w.actor, p.id, CreateArtifact(name="Unpublished custom"))
    all_results = search(svc, w.actor, SearchQuery(q="Unpublished"))
    assert len(all_results.results) == 1 and not all_results.results[0].published
    assert not search(svc, w.actor, SearchQuery(q="Unpublished", kind="app")).results
    assert search(svc, w.actor, SearchQuery(q="Unpublished", creator=w.actor.principal_id)).results
    assert not search(svc, w.actor, SearchQuery(q="Unpublished", creator="other")).results
    assert not search(
        svc, w.actor, SearchQuery(updated_after=datetime.now(UTC) + timedelta(days=1))
    ).results
    assert not search(svc, w.actor, SearchQuery(resource_type="DATASET")).results
    for actor in (
        w.actor.model_copy(update={"authentication_method": "delegated"}),
        w.actor.model_copy(update={"authentication_method": "job"}),
        w.actor.model_copy(update={"principal_type": "service"}),
        w.actor.model_copy(update={"share_id": uuid4()}),
    ):
        with pytest.raises(ApplicationError) as exc:
            search(svc, actor, SearchQuery())
        assert exc.value.status_code == 403
    # Other tenant rows cannot enter even the empty-query suggestions.
    with w.sessions() as s:
        assert s.scalar(select(Resource.id).where(Resource.id == draft.id))
    client = client_for(w)
    response = client.get("/api/v1/studio/search", params={"q": "Unpublished"})
    assert response.status_code == 200, response.text
    assert "no-store" in response.headers["cache-control"]


def test_publication_identity_move_and_current_open(world):  # noqa: F811
    from ontology_platform.applications.contracts import Document, Publish, Save
    from test_applications import document

    w = world
    active(w)
    svc, projects, p, apps = setup(w)
    r = apps.create(w.actor, p.id, CreateArtifact(name="Published custom"))
    draft = apps.save(
        w.actor, r.id, Save(expected_revision=0, document=Document.model_validate(document()))
    )
    publication = apps.publish(w.actor, r.id, Publish(expected_revision=draft.revision))
    matches = [
        x
        for x in search(svc, w.actor, SearchQuery(q="Published", kind="app")).results
        if x.id == str(r.id)
    ]
    assert len(matches) == 1 and matches[0].id == str(r.id) and matches[0].published
    assert (
        len(
            [
                x
                for x in search(svc, w.actor, SearchQuery(q="Published")).results
                if x.id == str(r.id)
            ]
        )
        == 1
    )
    target = open_result(svc, w.actor, SearchOpen(kind="resource", id=str(r.id), mode="run"))
    assert target.target == f"/applications/{r.id}/versions/{publication.id}"
    revision = svc.get(w.actor).revision
    open_result(svc, w.actor, SearchOpen(kind="resource", id=str(r.id)))
    assert svc.get(w.actor).revision == revision  # duplicate mount confirmation is idempotent
    folder = projects.create_folder(w.actor, p.id, CreateFolder(name="Destination"))
    current = projects.get_resource(w.actor, r.id)
    moved = projects.update_resource(
        w.actor,
        r.id,
        UpdateResource(name="Renamed", folder_id=folder.id, expected_revision=current.revision),
        current.revision,
    )
    assert (
        search(svc, w.actor, SearchQuery(q="Renamed", folder_id=folder.id, project_id=p.id))
        .results[0]
        .file.location[-1]
        .name
        == "Destination"
    )
    assert str(r.id) not in [x.id for x in search(svc, w.actor, SearchQuery(q="Published")).results]
    projects.update_resource(w.actor, r.id, None, moved.revision)
    assert not search(svc, w.actor, SearchQuery(q="Renamed")).results
    with pytest.raises(ApplicationError):
        open_result(svc, w.actor, SearchOpen(kind="resource", id=str(r.id), mode="run"))


def test_additive_search_migration_preserves_resources(world):  # noqa: F811
    from sqlalchemy import inspect
    from test_phase1 import migrate

    w = world
    svc, _, p, apps = setup(w)
    r = apps.create(w.actor, p.id, CreateArtifact(name="Preserved"))
    migrate(w.engine, "0031_studio_personalization", downgrade=True)
    assert "ix_resource_search" not in {
        i["name"] for i in inspect(w.engine).get_indexes("platform_resources")
    }
    migrate(w.engine)
    assert "ix_resource_search" in {
        i["name"] for i in inspect(w.engine).get_indexes("platform_resources")
    }
    assert search(svc, w.actor, SearchQuery(q="Preserved")).results[0].id == str(r.id)


def test_typed_identity_and_schema_authorization_before_page(world):  # noqa: F811
    from ontology_platform.db.models import Folder

    active(world)
    w = world
    svc, projects, p, _ = setup(w)
    r = resource(projects, w.actor, p.id, name="AAA schema")
    with w.sessions.begin() as s:
        # Same UUID across namespaces is valid and must not deduplicate unrelated entities.
        s.add(
            Resource(
                tenant_id=w.actor.tenant_id,
                id=p.id,
                project_id=p.id,
                name="Shared identity",
                resource_type="APPLICATION",
                description="",
                created_by=w.actor.principal_id,
                updated_by=w.actor.principal_id,
            )
        )
        s.add(
            Folder(
                tenant_id=w.actor.tenant_id,
                id=p.id,
                project_id=p.id,
                name="Shared identity",
                created_by=w.actor.principal_id,
                updated_by=w.actor.principal_id,
            )
        )
    values = search(svc, w.actor, SearchQuery()).results
    assert {x.kind for x in values if x.id == str(p.id)} == {"project", "folder", "resource"}

    class NoSchema:
        def require(self, principal, operation, resource):
            if operation == "schema:read":
                raise ApplicationError("forbidden", "Denied", 403)
            w.registry.authorizer.require(principal, operation, resource)

    restricted = StudioService(w.sessions, NoSchema())
    assert not search(restricted, w.actor, SearchQuery(q="schema", limit=1)).results
    assert str(r.id) not in search(restricted, w.actor, SearchQuery()).model_dump_json()


def test_selected_tenant_and_revoked_project_membership(security):  # noqa: F811
    from ontology_platform.security.bootstrap import bootstrap
    from test_security_platform import ISSUER

    w, auth, admin_service, admin, reader, _ = security
    grant_projects(admin_service, admin, reader)
    svc = StudioService(w.sessions, auth)
    projects = ProjectService(w.sessions, auth)
    p = project(projects, admin)
    r = resource(projects, admin, p.id, name="Isolated catalog")
    projects.member(
        admin,
        p.id,
        MemberChange(principal_id=reader.principal_id, role="viewer", expected_revision=1),
    )
    svc.favorite(reader, StudioFavoriteChange(kind="resource", id=str(r.id), enabled=True))
    assert search(svc, reader, SearchQuery(q="Isolated")).results[0].id == str(r.id)
    projects.member(
        admin, p.id, MemberChange(principal_id=reader.principal_id, role=None, expected_revision=2)
    )
    assert not search(svc, reader, SearchQuery(q="Isolated")).results
    with pytest.raises(ApplicationError):
        open_result(svc, reader, SearchOpen(kind="resource", id=str(r.id)))
    tenant = uuid4()
    with w.sessions.begin() as s:
        bootstrap(s, tenant, ISSUER, "admin", "Second authorized tenant")
    other = admin.model_copy(update={"tenant_id": tenant})
    assert not search(svc, other, SearchQuery(q="Isolated")).results
    assert search(svc, admin, SearchQuery(q="Isolated")).results[0].id == str(r.id)


def test_disabled_history_does_not_boost_or_record_search(world):  # noqa: F811
    from ontology_platform.studio.contracts import (
        SaveStudioPreferences,
        StudioOpen,
        StudioPreferences,
    )

    w = world
    svc, _, p, apps = setup(w)
    a = apps.create(w.actor, p.id, CreateArtifact(name="Equal A"))
    z = apps.create(w.actor, p.id, CreateArtifact(name="Equal Z"))
    svc.open(w.actor, StudioOpen(kind="resource", id=str(z.id)))
    assert search(svc, w.actor, SearchQuery(q="Equal")).results[0].id == str(z.id)
    state = svc.get(w.actor)
    svc.save(
        w.actor,
        SaveStudioPreferences(
            expected_revision=state.revision, preferences=StudioPreferences(history_enabled=False)
        ),
    )
    assert search(svc, w.actor, SearchQuery(q="Equal")).results[0].id == str(a.id)
    open_result(svc, w.actor, SearchOpen(kind="resource", id=str(z.id)))
    assert svc.get(w.actor).recent == []
    for term in ("%_", "東京", "!"):
        # All punctuation is literal, and Unicode is supported by the simple PostgreSQL parser.
        r = apps.create(w.actor, p.id, CreateArtifact(name=f"Literal {term}"))
        assert str(r.id) in [x.id for x in search(svc, w.actor, SearchQuery(q=term)).results]
