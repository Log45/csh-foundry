from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response

from ontology_platform.projects.browse import entry
from ontology_platform.projects.contracts import FileEntry
from ontology_platform.projects.routes import Actor
from ontology_platform.studio.contracts import (
    ReorderStudioFavorites,
    SaveStudioPreferences,
    StudioFavoriteChange,
    StudioLaunch,
    StudioOpen,
    StudioState,
)
from ontology_platform.studio.search import (
    SearchOpen,
    SearchPage,
    SearchQuery,
    SearchTarget,
    open_result,
    search,
)
from ontology_platform.studio.service import StudioService

router = APIRouter(prefix="/api/v1/studio", tags=["studio"])


def service(request: Request, response: Response) -> StudioService:
    response.headers["Cache-Control"] = "no-store"
    return StudioService(request.app.state.sessions, request.app.state.authorizer)


Service = Annotated[StudioService, Depends(service)]


@router.get("/personalization", response_model=StudioState)
def get(actor: Actor, svc: Service) -> StudioState:
    return svc.get(actor)


@router.put("/personalization", response_model=StudioState)
def save(body: SaveStudioPreferences, actor: Actor, svc: Service) -> StudioState:
    return svc.save(actor, body)


@router.put("/favorites", response_model=StudioState)
def favorite(body: StudioFavoriteChange, actor: Actor, svc: Service) -> StudioState:
    return svc.favorite(actor, body)


@router.put("/favorites/order", response_model=StudioState)
def reorder(body: ReorderStudioFavorites, actor: Actor, svc: Service) -> StudioState:
    return svc.reorder(actor, body)


@router.delete("/recent", response_model=StudioState)
def clear(actor: Actor, svc: Service) -> StudioState:
    return svc.clear(actor)


@router.post("/open", response_model=StudioLaunch)
def open_item(body: StudioOpen, actor: Actor, svc: Service) -> StudioLaunch:
    return svc.open(actor, body)


@router.get("/resources/{resource_id}", response_model=FileEntry)
def resource(resource_id: UUID, actor: Actor, svc: Service) -> FileEntry:
    with svc.scope(actor) as s:
        row = svc.resource(s, actor, resource_id)
        return entry(svc, s, actor, "resource", row.id, row.project_id)


@router.get("/search", response_model=SearchPage)
def search_items(actor: Actor, svc: Service, query: Annotated[SearchQuery, Query()]) -> SearchPage:
    return search(svc, actor, query)


@router.post("/search/open", response_model=SearchTarget)
def search_open(body: SearchOpen, actor: Actor, svc: Service) -> SearchTarget:
    return open_result(svc, actor, body)
