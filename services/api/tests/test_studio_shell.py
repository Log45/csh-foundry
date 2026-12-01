"""Studio A/B contracts and real PostgreSQL governance/personalization acceptance."""

from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from ontology_platform.db.models import StudioPersonalization
from ontology_platform.errors import ApplicationError
from ontology_platform.projects.contracts import MemberChange, UpdateResource
from ontology_platform.projects.service import ProjectService
from ontology_platform.studio.catalog import APPS
from ontology_platform.studio.contracts import (
    ReorderStudioFavorites,
    SaveStudioPreferences,
    StudioFavoriteChange,
    StudioIdentity,
    StudioOpen,
    StudioPreferences,
)
from ontology_platform.studio.service import StudioService
from pydantic import ValidationError
from sqlalchemy import inspect
from test_phase1 import active, client_for, database, world  # noqa: F401
from test_projects import grant_projects, project, resource
from test_security_platform import security  # noqa: F401


def service(w, auth=None):
    return StudioService(w.sessions, auth or w.registry.authorizer)


def test_contract_allowlists_and_stable_catalog():
    assert len({a.id for a in APPS}) == len(APPS)
    for body in ({"landing": "https://evil.invalid"}, {"recent_app_count": 11}, {"theme": "blue"}):
        with pytest.raises(ValidationError):
            StudioPreferences.model_validate(body)
    with pytest.raises(ValidationError):
        StudioOpen(kind="resource", id="a/path")
    with pytest.raises(ValidationError):
        StudioFavoriteChange(kind="app", id="manager", enabled=True, name="stale name")


def test_persistence_history_bounds_clear_and_no_background_reads(world):  # noqa: F811
    w = world
    svc = service(w)
    initial = svc.get(w.actor)
    assert initial.preferences.landing == "home" and not initial.recent
    saved = svc.save(
        w.actor,
        SaveStudioPreferences(
            expected_revision=0,
            preferences=StudioPreferences(theme="dark", landing="applications", recent_app_count=3),
        ),
    )
    assert service(w).get(w.actor) == saved
    assert svc.get(w.actor).recent == []
    svc.favorite(w.actor, StudioFavoriteChange(kind="app", id="datasets", enabled=True))
    svc.open(w.actor, StudioOpen(kind="app", id="datasets"))
    svc.open(w.actor, StudioOpen(kind="app", id="datasets"))
    assert len(svc.get(w.actor).recent) == 1
    # Populate 51 identities through successful authorized resource opens.
    projects = ProjectService(w.sessions, w.registry.authorizer)
    p = project(projects, w.actor)
    from ontology_platform.applications.service import ApplicationService
    from ontology_platform.artifacts.contracts import CreateArtifact

    apps = ApplicationService(w.sessions, w.registry.authorizer)
    for n in range(51):
        r = apps.create(w.actor, p.id, CreateArtifact(name=f"App {n}"))
        svc.open(w.actor, StudioOpen(kind="resource", id=str(r.id)))
    state = svc.get(w.actor)
    assert len(state.recent) == 50
    assert state.recent[0].name == "App 50"
    assert state.recent[-1].name == "App 1"
    svc.save(
        w.actor,
        SaveStudioPreferences(
            expected_revision=state.revision,
            preferences=StudioPreferences(history_enabled=False),
        ),
    )
    svc.open(w.actor, StudioOpen(kind="app", id="datasets"))
    assert not svc.get(w.actor).recent
    svc.clear(w.actor)
    assert not svc.get(w.actor).recent


def test_favorites_rename_move_archive_and_failed_open_rollback(world):  # noqa: F811
    w = world
    active(w)
    svc = service(w)
    projects = ProjectService(w.sessions, w.registry.authorizer)
    p = project(projects, w.actor)
    r = resource(projects, w.actor, p.id)
    identity = StudioIdentity(kind="resource", id=str(r.id))
    svc.favorite(w.actor, StudioFavoriteChange(**identity.model_dump(), enabled=True))
    projects.update_resource(w.actor, r.id, UpdateResource(name="Renamed", expected_revision=1), 1)
    assert svc.get(w.actor).favorites[0].name == "Renamed"
    assert str(r.id) in svc.open(w.actor, StudioOpen(**identity.model_dump())).target
    before = svc.get(w.actor)
    with pytest.raises(ApplicationError):
        svc.open(w.actor, StudioOpen(**identity.model_dump(), mode="run"))
    assert svc.get(w.actor) == before
    projects.update_resource(w.actor, r.id, None, 2)
    state = svc.get(w.actor)
    assert state.favorites == [] and state.recent == []
    assert "Renamed" not in state.model_dump_json()
    with pytest.raises(ApplicationError):
        svc.open(w.actor, StudioOpen(**identity.model_dump()))


def test_concurrent_pin_reorder_and_settings_conflicts(world):  # noqa: F811
    w = world
    svc = service(w)
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(
            pool.map(
                lambda key: svc.favorite(
                    w.actor,
                    StudioFavoriteChange(
                        kind="app",
                        id=key,
                        enabled=True,
                    ),
                ),
                ["datasets", "projects"],
            )
        )
    state = svc.get(w.actor)
    assert {x.id for x in state.favorites} == {"datasets", "projects"}
    order = [StudioIdentity(kind=x.kind, id=x.id) for x in reversed(state.favorites)]
    reordered = svc.reorder(
        w.actor,
        ReorderStudioFavorites(
            expected_revision=state.revision,
            favorites=order,
        ),
    )
    assert [x.id for x in reordered.favorites] == [x.id for x in order]

    def save(theme):
        try:
            svc.save(
                w.actor,
                SaveStudioPreferences(
                    expected_revision=reordered.revision,
                    preferences=StudioPreferences(theme=theme),
                ),
            )
            return 200
        except ApplicationError as exc:
            return exc.status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(save, ["dark", "light"])) == [200, 412]
    with pytest.raises(ApplicationError) as caught:
        svc.reorder(
            w.actor,
            ReorderStudioFavorites(
                expected_revision=svc.get(w.actor).revision,
                favorites=order + order,
            ),
        )
    assert caught.value.status_code == 422


def test_revocation_identity_and_tenant_isolation(security):  # noqa: F811
    w, auth, admin_service, admin, reader, _ = security
    grant_projects(admin_service, admin, reader)
    projects = ProjectService(w.sessions, auth)
    p = project(projects, admin)
    r = resource(projects, admin, p.id)
    projects.member(
        admin,
        p.id,
        MemberChange(principal_id=reader.principal_id, role="viewer", expected_revision=1),
    )
    svc = service(w, auth)
    body = StudioFavoriteChange(kind="resource", id=str(r.id), enabled=True)
    svc.favorite(reader, body)
    svc.open(reader, StudioOpen(kind="resource", id=str(r.id)))
    assert svc.get(admin).favorites == []
    with pytest.raises(ApplicationError):
        svc.open(reader, StudioOpen(kind="resource", id=str(r.id), mode="edit"))
    projects.member(
        admin, p.id, MemberChange(principal_id=reader.principal_id, role=None, expected_revision=2)
    )
    state = svc.get(reader)
    assert state.favorites == [] and state.recent == []
    assert r.name not in state.model_dump_json()
    with pytest.raises(ApplicationError):
        svc.favorite(reader, body)
    other_tenant = reader.model_copy(update={"tenant_id": uuid4()})
    with pytest.raises(ApplicationError):
        svc.get(other_tenant)
    with w.sessions() as s:
        row = s.get(StudioPersonalization, (w.actor.tenant_id, reader.principal_id))
        assert row and row.favorites == [{"kind": "resource", "id": str(r.id)}]


def test_routes_context_and_migration(world):  # noqa: F811
    w = world
    client = client_for(w)
    result = client.get("/api/v1/studio/personalization")
    assert result.status_code == 200 and "no-store" in result.headers["cache-control"]
    assert result.json()["preferences"]["landing"] == "home"
    assert (
        client.post("/api/v1/studio/open", json={"kind": "app", "id": "manager"}).status_code == 422
    )
    assert not service(w).get(w.actor).recent
    assert (
        client.post("/api/v1/studio/open", json={"kind": "app", "id": "projects"}).status_code
        == 200
    )
    assert "studio_personalization" in inspect(w.engine).get_table_names()
    active(w)
    result = client.post(
        "/api/v1/studio/open",
        json={"kind": "app", "id": "explorer", "ontology_id": "manufacturing"},
    )
    assert result.status_code == 200 and "ontology=manufacturing" in result.json()["target"]
    assert (
        client.put(
            "/api/v1/studio/personalization", json={"expected_revision": 0, "preferences": {}}
        ).status_code
        == 412
    )
    assert client.delete("/api/v1/studio/recent").json()["recent"] == []
    for kind in ("job", "delegated"):
        with pytest.raises(ApplicationError):
            service(w).get(w.actor.model_copy(update={"authentication_method": kind}))


def test_same_principal_preferences_are_separate_in_two_authorized_tenants(security):  # noqa: F811
    from ontology_platform.security.bootstrap import bootstrap
    from test_security_platform import ISSUER

    w, auth, _, admin, _, _ = security
    svc = service(w, auth)
    svc.save(
        admin,
        SaveStudioPreferences(
            expected_revision=0,
            preferences=StudioPreferences(theme="dark", landing="files"),
        ),
    )
    svc.favorite(admin, StudioFavoriteChange(kind="app", id="projects", enabled=True))
    second = uuid4()
    with w.sessions.begin() as s:
        same_id = bootstrap(s, second, ISSUER, "admin", "Other authorized tenant")
    assert same_id == admin.principal_id
    other = admin.model_copy(update={"tenant_id": second})
    state = svc.get(other)
    assert state.preferences.theme is None and state.preferences.landing == "home"
    assert not state.favorites and not state.recent
    assert svc.get(admin).preferences.theme == "dark"
    assert svc.get(admin).favorites[0].id == "projects"


def test_run_uses_existing_publication_and_concurrent_opens_merge(world):  # noqa: F811
    from ontology_platform.applications.contracts import Document, Publish, Save
    from ontology_platform.applications.service import ApplicationService
    from ontology_platform.artifacts.contracts import CreateArtifact
    from test_applications import document

    w = world
    svc = service(w)
    projects = ProjectService(w.sessions, w.registry.authorizer)
    p = project(projects, w.actor)
    apps = ApplicationService(w.sessions, w.registry.authorizer)
    r = apps.create(w.actor, p.id, CreateArtifact(name="Published app"))
    with pytest.raises(ApplicationError):
        svc.open(w.actor, StudioOpen(kind="resource", id=str(r.id), mode="run"))
    assert not svc.get(w.actor).recent
    draft = apps.save(
        w.actor, r.id, Save(expected_revision=0, document=Document.model_validate(document()))
    )
    publication = apps.publish(w.actor, r.id, Publish(expected_revision=draft.revision))
    opened = svc.open(w.actor, StudioOpen(kind="resource", id=str(r.id), mode="run"))
    assert opened.target == f"/applications/{r.id}/versions/{publication.id}"
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(
            pool.map(
                lambda key: svc.open(w.actor, StudioOpen(kind="app", id=key)),
                ["datasets", "projects"],
            )
        )
    assert {x.id for x in svc.get(w.actor).recent} == {str(r.id), "datasets", "projects"}


def test_additive_upgrade_preserves_existing_resources(world):  # noqa: F811
    from test_phase1 import migrate

    w = world
    active(w)
    projects = ProjectService(w.sessions, w.registry.authorizer)
    p = project(projects, w.actor)
    r = resource(projects, w.actor, p.id)
    migrate(w.engine, "0030_directory_shares", downgrade=True)
    assert "studio_personalization" not in inspect(w.engine).get_table_names()
    assert projects.get_resource(w.actor, r.id) == r
    migrate(w.engine)
    assert projects.get_resource(w.actor, r.id) == r
    assert service(w).get(w.actor).preferences.landing == "home"
