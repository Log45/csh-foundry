"""Files read contract acceptance on isolated PostgreSQL schemas."""

from uuid import uuid4

from ontology_platform.projects.browse import browse
from ontology_platform.projects.contracts import (
    BrowseQuery,
    CreateFolder,
    MemberChange,
    ShareChange,
    UpdateResource,
)
from test_projects import (  # noqa: F401
    active,
    client_for,
    database,
    grant_projects,
    make_world,
    project,
    raises,
    resource,
    security,
    svc,
    world,
)


def test_mixed_paging_recursive_search_and_locations(world):  # noqa: F811
    w = world
    active(w)
    s = svc(w)
    a = project(s, w.actor)
    root = s.create_folder(w.actor, a.id, CreateFolder(name="Root"))
    child = s.create_folder(w.actor, a.id, CreateFolder(name="Child", parent_id=root.id))
    r = resource(s, w.actor, a.id, name="ZZ machines", folder_id=child.id)
    for i in range(55):
        s.create_folder(w.actor, a.id, CreateFolder(name=f"Folder {i:02}"))

    for method in ("job", "delegated"):
        raises(
            403,
            lambda method=method: browse(
                s, w.actor.model_copy(update={"authentication_method": method}), BrowseQuery()
            ),
        )

    def read(**kw):
        return browse(s, w.actor, BrowseQuery(**kw))

    first = read(scope="project", project_id=a.id)
    assert len(first.entries) == 50 and first.has_more and first.next_offset == 50
    second = read(scope="project", project_id=a.id, offset=50)
    assert not second.has_more
    assert not {e.id for e in first.entries} & {e.id for e in second.entries}
    assert all(e.kind == "folder" for e in first.entries)
    assert read(scope="project", project_id=a.id, search="machines").entries[0].id == r.id
    nested = read(scope="folder", project_id=a.id, folder_id=child.id)
    assert [p.name for p in nested.breadcrumbs] == [a.name, "Root", "Child"]
    assert nested.entries[0].id == r.id
    assert (
        read(scope="folder", project_id=a.id, folder_id=root.id, search="machines").entries[0].id
        == r.id
    )
    assert read(scope="project", project_id=a.id, search="%").entries == []
    assert read(scope="all", resource_type="ONTOLOGY_OBJECT_TYPE").entries[0].id == r.id
    assert read(scope="projects").entries[0].id == a.id
    modified = read(scope="all", sort="modified", direction="desc", limit=100)
    assert [e.kind for e in modified.entries[:2]] == ["resource", "project"]
    assert all(e.updated_at is None for e in modified.entries[2:])
    raises(422, lambda: read(scope="folder", project_id=a.id))
    raises(422, lambda: read(scope="all", folder_id=root.id))
    raises(404, lambda: read(scope="project", project_id=uuid4()))
    raises(404, lambda: read(scope="folder", project_id=a.id, folder_id=uuid4()))
    client = client_for(w)
    response = client.get(
        f"/api/v1/files/browse?scope=folder&project_id={a.id}&folder_id={child.id}"
    )
    assert response.status_code == 200, response.text
    assert response.json()["entries"][0]["id"] == str(r.id)
    assert client.get("/api/v1/files/browse?sort=sql").status_code == 422
    assert client.get("/api/v1/files/browse?limit=101").status_code == 422
    assert client.get("/api/v1/files/browse?resource_type=INVALID").status_code == 422

    # Mixed root rows paginate as one result set, with the resource beyond page one.
    s.update_resource(
        w.actor, r.id, UpdateResource(name=r.name, expected_revision=r.revision), r.revision
    )
    mixed = read(scope="project", project_id=a.id, offset=50)
    assert mixed.entries[-1].id == r.id and mixed.entries[-1].kind == "resource"
    assert len(read(scope="project", project_id=a.id).entries) + len(mixed.entries) == 57
    assert read(scope="project", project_id=a.id, search="machines").entries[0].id == r.id


def test_authorize_before_paging_and_redact_shared_ancestry(security):  # noqa: F811
    w, auth, admin_service, admin, reader, _ = security
    s = svc(w, auth)
    grant_projects(admin_service, admin, reader)
    a, b = project(s, admin, "Secret owner"), project(s, admin, "Visible")
    folder = s.create_folder(admin, a.id, CreateFolder(name="Secret folder"))
    r = resource(s, admin, a.id, folder_id=folder.id)
    assert browse(s, reader, BrowseQuery()).entries == []
    b = s.member(
        admin,
        b.id,
        MemberChange(principal_id=reader.principal_id, role="viewer", expected_revision=b.revision),
    )
    r = s.share(
        admin, r.id, ShareChange(project_id=b.id, enabled=True, expected_revision=r.revision)
    )
    # Reader already has schema permission from the security fixture.
    result = browse(s, reader, BrowseQuery(scope="shared", project_id=b.id))
    assert len(result.entries) == 1
    shared = result.entries[0]
    assert shared.id == r.id and shared.project is None and shared.location == []
    assert shared.parent_id is None
    assert "Secret" not in result.model_dump_json()
    all_files = browse(s, reader, BrowseQuery(limit=1))
    assert all_files.has_more
    all_ids = [e.id for e in browse(s, reader, BrowseQuery()).entries]
    assert all_ids.count(r.id) == 1
    raises(404, lambda: browse(s, reader, BrowseQuery(scope="project", project_id=a.id)))
    raises(404, lambda: browse(s, reader, BrowseQuery(project_id=uuid4())))
    raises(403, lambda: s.create_folder(reader, b.id, CreateFolder(name="Forbidden")))
    s.share(admin, r.id, ShareChange(project_id=b.id, enabled=False, expected_revision=r.revision))
    assert browse(s, reader, BrowseQuery(scope="shared", project_id=b.id)).entries == []
    assert r.id not in [e.id for e in browse(s, reader, BrowseQuery()).entries]
    stranger = reader.model_copy(update={"tenant_id": uuid4()})
    raises(403, lambda: browse(s, stranger, BrowseQuery()))


def test_ontology_denial_filters_before_page(world):  # noqa: F811
    from ontology_platform.errors import ApplicationError

    w = world
    active(w)
    s = svc(w)
    a = project(s, w.actor)
    resource(s, w.actor, a.id)
    f = s.create_folder(w.actor, a.id, CreateFolder(name="visible"))

    class NoSchema:
        def require(self, principal, operation, resource):
            if operation == "schema:read":
                raise ApplicationError("forbidden", "Denied", 403)
            w.registry.authorizer.require(principal, operation, resource)

    result = browse(
        svc(w, NoSchema()), w.actor, BrowseQuery(scope="project", project_id=a.id, limit=1)
    )
    assert [e.id for e in result.entries] == [f.id]
    assert not result.has_more
