"""Private navigation state; all identities are resolved under current governance."""

from collections.abc import Iterator
from contextlib import contextmanager
from urllib.parse import urlencode
from uuid import UUID

from pydantic import JsonValue
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from ontology_platform.applications.service import ApplicationService
from ontology_platform.db.governance import missing
from ontology_platform.db.models import ApplicationVersion, StudioPersonalization
from ontology_platform.errors import ApplicationError
from ontology_platform.projects.browse import entry
from ontology_platform.projects.contracts import ResourceView
from ontology_platform.projects.service import ProjectService
from ontology_platform.security.interfaces import Principal
from ontology_platform.studio.catalog import APPS, REGISTRY
from ontology_platform.studio.contracts import (
    AppRegistration,
    ReorderStudioFavorites,
    SaveStudioPreferences,
    StudioFavoriteChange,
    StudioIdentity,
    StudioItem,
    StudioLaunch,
    StudioOpen,
    StudioPreferences,
    StudioState,
)


class StudioService(ProjectService):
    @contextmanager
    def private(self, p: Principal) -> Iterator[tuple[Session, StudioPersonalization]]:
        if (
            p.authentication_method in {"job", "delegated"}
            or p.share_id is not None
            or p.principal_type != "user"
        ):
            raise ApplicationError("forbidden", "Studio requires a direct user session", 403)
        # Reuse the security snapshot then tenant governance lock, including revocations.
        with self.scope(p, "tenant:read") as s:
            s.execute(
                insert(StudioPersonalization)
                .values(
                    tenant_id=p.tenant_id,
                    principal_id=p.principal_id,
                    revision=0,
                    preferences={},
                    favorites=[],
                    recent=[],
                )
                .on_conflict_do_nothing()
            )
            row = s.get(StudioPersonalization, (p.tenant_id, p.principal_id), with_for_update=True)
            assert row is not None
            yield s, row

    def registration(self, p: Principal, key: str) -> AppRegistration:
        app = REGISTRY.get(key)
        if app is None:
            raise missing("App")
        self.authorizer.require(p, app.permission, f"{p.tenant_id}/studio")
        return app

    def resolve(self, s: Session, p: Principal, identity: StudioIdentity) -> StudioItem:
        if identity.kind == "app":
            app = self.registration(p, identity.id)
            return StudioItem(**identity.model_dump(), name=app.name)
        self.authorizer.require(p, "project:read", f"{p.tenant_id}/projects")
        r = self.resource(s, p, UUID(identity.id))
        file = entry(self, s, p, "resource", r.id, r.project_id)
        return StudioItem(
            **identity.model_dump(),
            name=r.name,
            resource=ResourceView.model_validate(r),
            path=" / ".join(x.name for x in file.location) or None,
        )

    def resolved(self, s: Session, p: Principal, values: list[JsonValue]) -> list[StudioItem]:
        result = []
        for value in values:
            try:
                result.append(self.resolve(s, p, StudioIdentity.model_validate(value)))
            except ApplicationError as exc:
                if exc.status_code not in {403, 404}:
                    raise
                # No stale names, paths, types or resource IDs in responses after revocation.
        return result

    def view(self, s: Session, p: Principal, row: StudioPersonalization) -> StudioState:
        apps = []
        for app in APPS:
            try:
                self.registration(p, app.id)
            except ApplicationError as exc:
                if exc.status_code != 403:
                    raise
                apps.append(
                    app.model_copy(
                        update={"available": False, "unavailable_reason": "Permission required"}
                    )
                )
            else:
                apps.append(app)
        return StudioState(
            revision=row.revision,
            preferences=StudioPreferences.model_validate(row.preferences),
            favorites=self.resolved(s, p, row.favorites),
            recent=self.resolved(s, p, row.recent),
            apps=apps,
        )

    def get(self, p: Principal) -> StudioState:
        with self.private(p) as (s, row):
            return self.view(s, p, row)

    @staticmethod
    def expect(row: StudioPersonalization, revision: int) -> None:
        if row.revision != revision:
            raise ApplicationError("revision_conflict", "Reload Studio preferences and retry", 412)

    def save(self, p: Principal, body: SaveStudioPreferences) -> StudioState:
        with self.private(p) as (s, row):
            self.expect(row, body.expected_revision)
            row.preferences = body.preferences.model_dump(mode="json")
            if not body.preferences.history_enabled:
                row.recent = []
            row.revision += 1
            return self.view(s, p, row)

    def favorite(self, p: Principal, body: StudioFavoriteChange) -> StudioState:
        with self.private(p) as (s, row):
            identity = StudioIdentity(kind=body.kind, id=body.id)
            raw = identity.model_dump(mode="json")
            values = [x for x in row.favorites if x != raw]
            if body.enabled:
                self.resolve(s, p, identity)
                values.append(raw)
            if len(values) > 100:
                raise ApplicationError("favorites_limit", "At most 100 favorites are allowed", 422)
            row.favorites = values
            row.revision += 1
            return self.view(s, p, row)

    def reorder(self, p: Principal, body: ReorderStudioFavorites) -> StudioState:
        with self.private(p) as (s, row):
            self.expect(row, body.expected_revision)
            visible = self.resolved(s, p, row.favorites)
            keys = [(x.kind, x.id) for x in body.favorites]
            if len(keys) != len(set(keys)) or set(keys) != {(x.kind, x.id) for x in visible}:
                raise ApplicationError(
                    "invalid_order",
                    "Order must contain current accessible favorites exactly once",
                    422,
                )
            # Inaccessible identities are discarded, never echoed for client-side sorting.
            row.favorites = [x.model_dump(mode="json") for x in body.favorites]
            row.revision += 1
            return self.view(s, p, row)

    def clear(self, p: Principal) -> StudioState:
        with self.private(p) as (s, row):
            row.recent = []
            row.revision += 1
            return self.view(s, p, row)

    def open(self, p: Principal, body: StudioOpen) -> StudioLaunch:
        with self.private(p) as (s, row):
            identity = StudioIdentity(kind=body.kind, id=body.id)
            item = self.resolve(s, p, identity)
            params = {"workspace": "files"}
            if body.kind == "app":
                app = self.registration(p, body.id)
                if body.mode != "view":
                    raise ApplicationError(
                        "unsupported_mode", "Built-in apps support launch only", 422
                    )
                if app.required_context != "tenant":
                    if not body.ontology_id:
                        raise ApplicationError(
                            "context_required", "Select an ontology to launch this app", 422
                        )
                    ontology = self.ontology(s, p, body.ontology_id)
                    self.authorizer.require(p, app.permission, f"{p.tenant_id}/{body.ontology_id}")
                    if app.required_context == "active_ontology" and not ontology.active_version:
                        raise ApplicationError(
                            "context_required", "Activate an ontology schema first", 409
                        )
                params = {"workspace": app.launch_target}
                if app.resource_type:
                    params["files_resource_type"] = app.resource_type
                if body.ontology_id:
                    params["ontology"] = body.ontology_id
            else:
                assert item.resource is not None
                r = item.resource
                if body.mode == "edit":
                    self.project(s, p, r.project_id, write=True)
                params.update(files_opened=r.id.__str__(), files_selected=r.id.__str__())
                if body.mode == "run":
                    if r.resource_type != "APPLICATION":
                        raise ApplicationError(
                            "unsupported_mode", "Run is supported for published applications", 422
                        )
                    version = s.scalar(
                        select(ApplicationVersion.id)
                        .where(
                            ApplicationVersion.tenant_id == p.tenant_id,
                            ApplicationVersion.application_id == r.id,
                        )
                        .order_by(ApplicationVersion.sequence.desc())
                        .limit(1)
                    )
                    if version is None:
                        raise missing("Published application")
                    ApplicationService(self.sessions, self.authorizer).version_in(
                        s, p, r.id, version
                    )
                    target = f"/applications/{r.id}/versions/{version}"
                else:
                    params["files_mode"] = body.mode
            if body.kind != "resource" or body.mode != "run":
                target = "/?" + urlencode(params)
            if StudioPreferences.model_validate(row.preferences).history_enabled:
                raw = identity.model_dump(mode="json")
                # The explicit launcher and mounted direct/runtime resolver may both confirm
                # one navigation. Consecutive confirmation must not create another history event.
                recent = ([raw] + [x for x in row.recent if x != raw])[:50]
                if recent != row.recent:
                    row.recent = recent
                    row.revision += 1
            return StudioLaunch(target=target, item=item)
