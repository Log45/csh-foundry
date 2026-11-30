"""Read-only virtual filesystem. Authorization and global ordering precede paging."""

from uuid import UUID

from sqlalchemy import exists, literal, null, or_, select, union_all
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from ontology_platform.db.governance import missing
from ontology_platform.db.models import Folder, Project, ProjectMember, Resource, ResourceShare
from ontology_platform.errors import ApplicationError
from ontology_platform.projects.contracts import (
    BrowsePage,
    BrowseQuery,
    FileEntry,
    FolderView,
    LocationPart,
    ResourceView,
)
from ontology_platform.projects.service import ProjectService
from ontology_platform.security.interfaces import Principal


def browse(svc: ProjectService, p: Principal, q: BrowseQuery) -> BrowsePage:
    # An interactive catalog must not broaden bounded worker/delegation grants.
    if p.authentication_method in {"job", "delegated"}:
        raise ApplicationError("forbidden", "Files requires a non-delegated session", 403)
    if (
        (q.scope in {"project", "folder", "shared"} and q.project_id is None)
        or (q.scope == "folder" and q.folder_id is None)
        or (q.scope != "folder" and q.folder_id is not None)
    ):
        raise ApplicationError(
            "invalid_scope", "Scope requires a valid Project/folder location", 422
        )
    with svc.scope(p) as s:
        membership: ColumnElement[bool] = exists(
            select(ProjectMember.project_id).where(
                ProjectMember.tenant_id == p.tenant_id,
                ProjectMember.project_id == Project.id,
                ProjectMember.principal_id == p.principal_id,
            )
        )
        if p.share_id is not None:
            from ontology_platform.security.sharing import live_share

            grant = live_share(s, p)
            membership = Project.id == grant.project_id
        accessible = select(Project.id).where(
            Project.tenant_id == p.tenant_id, Project.state == "ACTIVE", membership
        )
        current = None
        if q.project_id:
            row, member = svc.project(s, p, q.project_id)
            if row.state != "ACTIVE":
                raise missing("Project")
            current = svc.project_view(row, member)
            accessible = accessible.where(Project.id == q.project_id)
        breadcrumbs: list[LocationPart] = []
        if current:
            breadcrumbs = [LocationPart(kind="project", id=current.id, name=current.name)]
        if q.folder_id:
            breadcrumbs += folder_path(s, p, q.project_id, q.folder_id)
        folders = select(Folder).where(
            Folder.tenant_id == p.tenant_id,
            Folder.state == "ACTIVE",
            Folder.project_id.in_(accessible),
        )
        visibility = svc.visible(p)
        if p.share_id is not None:
            visibility = Resource.project_id.in_(accessible)
        resources = select(Resource).where(
            Resource.tenant_id == p.tenant_id,
            Resource.state == "ACTIVE",
            visibility,
            Resource.project_id.in_(
                select(Project.id).where(
                    Project.tenant_id == p.tenant_id, Project.state == "ACTIVE"
                )
            ),
        )
        if q.scope == "shared":
            resources = resources.where(
                exists(
                    select(ResourceShare.resource_id).where(
                        ResourceShare.tenant_id == p.tenant_id,
                        ResourceShare.project_id == q.project_id,
                        ResourceShare.resource_id == Resource.id,
                    )
                )
            )
        elif q.project_id:
            resources = resources.where(Resource.project_id == q.project_id)
        # Resolve schema permissions once per distinct candidate ontology, before paging.
        ontologies = s.scalars(
            resources.with_only_columns(Resource.ontology_id)
            .where(Resource.resource_type.startswith("ONTOLOGY_", autoescape=True))
            .distinct()
        )
        permitted: list[str] = []
        for ontology in ontologies:
            try:
                svc.authorizer.require(p, "schema:read", f"{p.tenant_id}/{ontology}")
            except ApplicationError as exc:
                if exc.status_code != 403:
                    raise
            else:
                if ontology:
                    permitted.append(ontology)
        resources = resources.where(
            or_(
                ~Resource.resource_type.startswith("ONTOLOGY_", autoescape=True),
                Resource.ontology_id.in_(permitted),
            )
        )
        if q.scope in {"project", "folder"}:
            if q.search.strip():
                if q.folder_id:
                    descendants = (
                        select(Folder.id)
                        .where(
                            Folder.tenant_id == p.tenant_id,
                            Folder.project_id == q.project_id,
                            Folder.id == q.folder_id,
                            Folder.state == "ACTIVE",
                        )
                        .cte("descendants", recursive=True)
                    )
                    descendants = descendants.union_all(
                        select(Folder.id)
                        .join(descendants, Folder.parent_id == descendants.c.id)
                        .where(
                            Folder.tenant_id == p.tenant_id,
                            Folder.project_id == q.project_id,
                            Folder.state == "ACTIVE",
                        )
                    )
                    folders = folders.where(Folder.parent_id.in_(select(descendants.c.id)))
                    resources = resources.where(Resource.folder_id.in_(select(descendants.c.id)))
            else:
                folders = folders.where(Folder.parent_id == q.folder_id)
                resources = resources.where(Resource.folder_id == q.folder_id)
        projects = select(Project).where(
            Project.id.in_(accessible), Project.tenant_id == p.tenant_id
        )
        term = q.search.strip().lower()
        projects = projects.where(Project.name.ilike("%" + escape(term) + "%", escape="\\"))
        folders = folders.where(Folder.name.ilike("%" + escape(term) + "%", escape="\\"))
        resources = resources.where(Resource.name.ilike("%" + escape(term) + "%", escape="\\"))
        if q.resource_type:
            resources = resources.where(Resource.resource_type == q.resource_type)
        queries = []
        if q.scope in {"all", "projects"} and not q.resource_type:
            queries.append(
                projects.with_only_columns(
                    literal("project").label("kind"),
                    Project.id.label("id"),
                    Project.id.label("project_id"),
                    Project.name.label("name"),
                    literal("Project").label("type"),
                    Project.updated_at.label("modified"),
                    literal(0).label("rank"),
                )
            )
        if q.scope not in {"projects", "shared"} and not q.resource_type:
            queries.append(
                folders.with_only_columns(
                    literal("folder"),
                    Folder.id,
                    Folder.project_id,
                    Folder.name,
                    literal("Folder"),
                    null(),
                    literal(1),
                )
            )
        if q.scope != "projects":
            queries.append(
                resources.with_only_columns(
                    literal("resource"),
                    Resource.id,
                    Resource.project_id,
                    Resource.name,
                    Resource.resource_type,
                    Resource.updated_at,
                    literal(2),
                )
            )
        if not queries:
            return BrowsePage(
                entries=[],
                breadcrumbs=breadcrumbs,
                project=current,
                has_more=False,
                next_offset=None,
            )
        # Label the union explicitly even when its first branch is folders/resources.
        combined = union_all(*queries).subquery()
        cols = list(combined.c)
        sort = cols[{"name": 3, "type": 4, "modified": 5}[q.sort]]
        order = sort.desc() if q.direction == "desc" else sort.asc()
        ordering = [order.nulls_last(), cols[3], cols[1], cols[0]]
        if q.scope in {"project", "folder"} and q.sort == "name":
            ordering.insert(0, cols[6])
        rows = list(
            s.execute(select(*cols).order_by(*ordering).offset(q.offset).limit(q.limit + 1))
        )
        entries = [entry(svc, s, p, row[0], row[1], row[2]) for row in rows[: q.limit]]
        more = len(rows) > q.limit
        capped = more and q.offset + q.limit > 10000
        return BrowsePage(
            entries=entries,
            breadcrumbs=breadcrumbs,
            project=current,
            has_more=more,
            next_offset=q.offset + q.limit if more and not capped else None,
            paging_limit_reached=capped,
        )


def escape(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def folder_path(
    s: Session, p: Principal, project: UUID | None, key: UUID | None
) -> list[LocationPart]:
    parts = []
    seen: set[UUID] = set()
    while key:
        if key in seen or len(seen) >= 32:
            raise missing("Folder")
        seen.add(key)
        row = s.get(Folder, (p.tenant_id, project, key))
        if row is None or row.state != "ACTIVE":
            raise missing("Folder")
        parts.append(LocationPart(kind="folder", id=row.id, name=row.name))
        key = row.parent_id
    return list(reversed(parts))


def entry(
    svc: ProjectService, s: Session, p: Principal, kind: str, key: UUID, project_id: UUID
) -> FileEntry:
    location = []
    project = None
    # Shared-only resources must never disclose their owner's folder or Project labels.
    try:
        project = svc.project_view(*svc.project(s, p, project_id))
    except ApplicationError as exc:
        if exc.status_code not in {403, 404}:
            raise
    if project:
        location = [LocationPart(kind="project", id=project.id, name=project.name)]
    row = (
        s.get(Project, (p.tenant_id, key))
        if kind == "project"
        else s.get(Folder, (p.tenant_id, project_id, key))
        if kind == "folder"
        else s.get(Resource, (p.tenant_id, key))
    )
    if row is None:
        raise missing("File")
    parent = (
        row.parent_id
        if isinstance(row, Folder)
        else row.folder_id
        if isinstance(row, Resource)
        else None
    )
    if project and parent:
        location += folder_path(s, p, project_id, parent)
    return FileEntry(
        kind=kind,
        id=key,
        name=row.name,
        project_id=project_id,
        parent_id=parent if project else None,
        resource_type=row.resource_type if isinstance(row, Resource) else kind.title(),
        updated_at=None if kind == "folder" else row.updated_at,
        updated_by=None if kind == "folder" else row.updated_by,
        location=location,
        project=project,
        folder=FolderView.model_validate(row) if kind == "folder" else None,
        resource=ResourceView.model_validate(row) if kind == "resource" else None,
    )
