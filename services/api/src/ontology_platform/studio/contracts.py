from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from ontology_platform.projects.contracts import ResourceView


class StudioModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AppRegistration(StudioModel):
    id: str
    name: str
    description: str
    icon: str
    category: str
    launch_target: str
    required_context: Literal["tenant", "ontology", "active_ontology"] = "tenant"
    permission: str
    available: bool = True
    unavailable_reason: str | None = None
    resource_type: str | None = None


class StudioPreferences(StudioModel):
    theme: Literal["light", "dark"] | None = None
    landing: Literal["home", "files", "applications", "settings", "manager"] = "home"
    recent_app_count: int = Field(default=4, ge=0, le=10)
    history_enabled: bool = True
    collapsed: list[Literal["recent", "apps", "resources"]] = Field(
        default_factory=list, max_length=3
    )


class StudioIdentity(StudioModel):
    kind: Literal["app", "resource"]
    id: str = Field(min_length=1, max_length=200)

    @model_validator(mode="after")
    def resource_uuid(self) -> "StudioIdentity":
        if self.kind == "resource":
            self.id = str(UUID(self.id))
        return self


class StudioItem(StudioIdentity):
    name: str
    resource: ResourceView | None = None
    path: str | None = None


class StudioState(StudioModel):
    revision: int
    preferences: StudioPreferences
    favorites: list[StudioItem]
    recent: list[StudioItem]
    apps: list[AppRegistration]


class SaveStudioPreferences(StudioModel):
    expected_revision: int = Field(ge=0)
    preferences: StudioPreferences


class StudioFavoriteChange(StudioIdentity):
    enabled: bool


class ReorderStudioFavorites(StudioModel):
    expected_revision: int = Field(ge=0)
    favorites: list[StudioIdentity] = Field(max_length=100)


class StudioOpen(StudioIdentity):
    mode: Literal["view", "edit", "run"] = "view"
    ontology_id: str | None = Field(default=None, max_length=200)


class StudioLaunch(StudioModel):
    target: str
    item: StudioItem
