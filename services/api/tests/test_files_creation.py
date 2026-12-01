"""Release D destinations, actual domain resources and concurrent upload recovery."""

import hashlib
import io
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from ontology_platform.applications.service import ApplicationService
from ontology_platform.artifacts.contracts import CreateArtifact, InitiateUpload
from ontology_platform.artifacts.service import ArtifactService
from ontology_platform.automations.service import AutomationService
from ontology_platform.datasets.contracts import InitiateDataset
from ontology_platform.datasets.service import DatasetService
from ontology_platform.functions.service import FunctionService
from ontology_platform.mappings.service import MappingService
from ontology_platform.media.service import MediaService
from ontology_platform.pipelines.service import PipelineService
from ontology_platform.projects.contracts import (
    CreateFolder,
    CreateFolderAtDestination,
    CreateProject,
    MemberChange,
    UpdateFolder,
)
from ontology_platform.projects.service import ProjectService
from ontology_platform.studio.search import SearchQuery, search
from ontology_platform.studio.service import StudioService
from test_artifacts import store  # noqa: F401
from test_phase1 import client_for, database, world  # noqa: F401
from test_projects import grant_projects, raises
from test_security_platform import security  # noqa: F401

pytestmark = pytest.mark.integration


@pytest.mark.parametrize("family", [ArtifactService, DatasetService])
def test_reservation_replay_concurrency_and_committed_recovery(world, store, family):  # noqa: F811
    svc = family(world.sessions, world.registry.authorizer, store.settings, store)
    actor = world.actor
    project = svc.create_project(actor, CreateProject(name="Recovery"))
    resource = svc.create(actor, project.id, CreateArtifact(name="File"))
    data = b"id,name\n1,Example\n"
    values = dict(
        upload_id=uuid4(),
        filename="rows.csv",
        size=len(data),
        checksum=hashlib.sha256(data).hexdigest(),
    )
    body = (
        InitiateDataset(**values, format="csv")
        if family is DatasetService
        else InitiateUpload(**values)
    )
    reserve = svc.initiate_dataset if family is DatasetService else svc.initiate
    with ThreadPoolExecutor(max_workers=2) as pool:
        versions = list(pool.map(lambda _: reserve(actor, resource.id, body), range(2)))
    assert versions[0].id == versions[1].id == body.upload_id
    assert versions[0].sequence == versions[1].sequence == 1
    raises(
        409,
        lambda: reserve(actor, resource.id, body.model_copy(update={"filename": "different.csv"})),
    )
    if family is DatasetService:
        raises(409, lambda: reserve(actor, resource.id, body.model_copy(update={"format": "json"})))
    version = versions[0]
    # Lost byte-transfer acknowledgement: same immutable address is verified, not overwritten.
    svc.upload(actor, resource.id, version.id, io.BytesIO(data), len(data), version.checksum)
    svc.upload(actor, resource.id, version.id, io.BytesIO(data), len(data), version.checksum)
    finalize = svc.finalize_dataset if family is DatasetService else svc.finalize
    committed = finalize(actor, resource.id, version.id)
    assert committed.state == "COMMITTED"
    assert reserve(actor, resource.id, body).id == committed.id
    assert finalize(actor, resource.id, version.id).id == committed.id
    stream, size = svc.download(actor, resource.id, version.id)
    with stream:
        assert size == len(data) and stream.read() == data
    if family is DatasetService:
        assert svc.preview(actor, resource.id, version.id).rows == [[1, "Example"]]
    rows = (
        svc.dataset_versions(actor, resource.id, 50, 0)
        if family is DatasetService
        else svc.versions(actor, resource.id)
    )
    assert len(rows) == 1


def test_registry_domain_destinations_stale_archive_and_search(world, store):  # noqa: F811
    actor, auth = world.actor, world.registry.authorizer
    projects = ProjectService(world.sessions, auth)
    project = projects.create_project(actor, CreateProject(name="D workspace"))
    folder = projects.create_folder(actor, project.id, CreateFolder(name="Nested"))
    classes = [
        ArtifactService,
        DatasetService,
        PipelineService,
        MappingService,
        MediaService,
        FunctionService,
        AutomationService,
    ]
    services = [cls(world.sessions, auth, store.settings, store) for cls in classes]
    services.append(ApplicationService(world.sessions, auth))
    studio = StudioService(world.sessions, auth)
    for index, svc in enumerate(services):
        resource = svc.create(
            actor,
            project.id,
            CreateArtifact(
                name=f"CreationD{index}",
                folder_id=folder.id,
                expected_folder_revision=folder.revision,
            ),
        )
        assert resource.folder_id == folder.id and resource.project_id == project.id
        result = search(studio, actor, SearchQuery(q=resource.name)).results
        assert [r.id for r in result] == [str(resource.id)]
        assert projects.get_resource(actor, resource.id).id == resource.id

    moved = projects.update_folder(
        actor,
        project.id,
        folder.id,
        UpdateFolder(name="Moved", expected_revision=folder.revision),
        folder.revision,
    )
    for svc in services:
        raises(
            412,
            lambda svc=svc: svc.create(
                actor,
                project.id,
                CreateArtifact(
                    name="Stale", folder_id=folder.id, expected_folder_revision=folder.revision
                ),
            ),
        )
    raises(
        412,
        lambda: projects.create_folder(
            actor,
            project.id,
            CreateFolderAtDestination(
                name="Stale child", parent_id=folder.id, expected_folder_revision=folder.revision
            ),
        ),
    )
    # A fresh empty destination can be archived; stale writes cannot revive it.
    empty = projects.create_folder(actor, project.id, CreateFolder(name="Empty"))
    projects.update_folder(actor, project.id, empty.id, None, empty.revision)
    for svc in services:
        raises(
            404,
            lambda svc=svc: svc.create(
                actor,
                project.id,
                CreateArtifact(
                    name="Archived", folder_id=empty.id, expected_folder_revision=empty.revision
                ),
            ),
        )
    assert moved.revision > folder.revision


def test_authority_rechecked_after_display_and_tenant_isolation(security):  # noqa: F811
    w, auth, admin_service, admin, reader, _ = security
    grant_projects(admin_service, admin, reader)
    projects = ProjectService(w.sessions, auth)
    apps = ApplicationService(w.sessions, auth)
    project = projects.create_project(admin, CreateProject(name="Revocable"))
    project = projects.member(
        admin,
        project.id,
        MemberChange(
            principal_id=reader.principal_id, role="editor", expected_revision=project.revision
        ),
    )
    assert projects.get_project(reader, project.id).role == "editor"
    created = apps.create(reader, project.id, CreateArtifact(name="Discoverable D"))
    studio = StudioService(w.sessions, auth)
    assert search(studio, reader, SearchQuery(q=created.name)).results
    project = projects.member(
        admin,
        project.id,
        MemberChange(
            principal_id=reader.principal_id, role="viewer", expected_revision=project.revision
        ),
    )
    raises(403, lambda: apps.create(reader, project.id, CreateArtifact(name="Denied")))
    projects.member(
        admin,
        project.id,
        MemberChange(
            principal_id=reader.principal_id, role=None, expected_revision=project.revision
        ),
    )
    raises(404, lambda: apps.create(reader, project.id, CreateArtifact(name="Revoked")))
    assert not search(studio, reader, SearchQuery(q=created.name)).results
    outsider = reader.model_copy(update={"tenant_id": uuid4()})
    raises(403, lambda: apps.create(outsider, project.id, CreateArtifact(name="Cross tenant")))


def test_reservation_replay_rechecks_current_authority(security, store):  # noqa: F811
    w, auth, admin_service, owner, editor, _ = security
    grant_projects(admin_service, owner, editor)
    svc = ArtifactService(w.sessions, auth, store.settings, store)
    project = svc.create_project(owner, CreateProject(name="Reservation revocation"))
    project = svc.member(
        owner,
        project.id,
        MemberChange(
            principal_id=editor.principal_id, role="editor", expected_revision=project.revision
        ),
    )
    resource = svc.create(owner, project.id, CreateArtifact(name="Pending"))
    body = InitiateUpload(
        upload_id=uuid4(), filename="empty", size=0, checksum=hashlib.sha256(b"").hexdigest()
    )
    first = svc.initiate(editor, resource.id, body)
    assert first.id == body.upload_id
    # Another creator cannot repurpose the editor's reservation, even as owner.
    raises(409, lambda: svc.initiate(owner, resource.id, body))
    svc.member(
        owner,
        project.id,
        MemberChange(
            principal_id=editor.principal_id, role="viewer", expected_revision=project.revision
        ),
    )
    raises(403, lambda: svc.initiate(editor, resource.id, body))
    outsider = editor.model_copy(update={"tenant_id": uuid4()})
    raises(403, lambda: svc.initiate(outsider, resource.id, body))
