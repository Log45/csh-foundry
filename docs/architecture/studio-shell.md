# Studio shell

Studio's shared shell provides Home, a compact customizable sidebar, an Applications library and
User settings. See [ADR 0055](../decisions/0055-studio-shell-personalization.md) and the
[validation report](../development/studio-shell-report.md).

The shell always offers Home, Files, Applications, global Search, and User settings.
Recent apps default to four. Pin apps in Applications and resources in Files; use named Up/Down
buttons to order favorites and section buttons to collapse them. Settings controls theme, landing,
recent-app count and history. Favorites and preferences are private to the signed-in user within
each tenant. No ontology selection is needed for these five surfaces.

The complete built-in inventory is server registered. Resource-oriented entries open existing
Files filters rather than pretending to be new workspace implementations. Custom application
resources are separately listed, with View/Edit and latest-publication Run using the existing
runtime. Missing publications, permissions and incompatible dependencies fail closed. The library
shows only a bounded preview of custom resources and links to paginated Files for the rest.

Explicit workspace/Files links take precedence over saved landing preferences. Browser back and
forward restore workspace and ontology context. Stable resource IDs survive rename/move; current
metadata and owning-Project permissions determine each subsequent open. No arbitrary URLs or code
can become a registration or saved landing target. The browser-global theme cookie continues to
work before sign-in; an explicit tenant theme supersedes that display fallback after authentication.

Modules: `ontology_platform/studio` owns registration and personalization; `features/studio` owns
shell views and client state; Files retains resource rendering; existing domain services own all
business mutations. Migration 0031 adds one private table. No storage service or operational/RDF
schema changes are involved.

C1 enables the sidebar Search button and global Cmd+J/Ctrl+J modal. The full `workspace=search`
view requires no ontology; `search_*` URL parameters preserve query, type, Project/folder,
creator, updated-time and pagination across reload/history. Search results use current governed
services and existing validated launch contracts. See [ADR 0056](../decisions/0056-global-search.md)
for authorization, indexing, identity, lifecycle and performance limits. Migration 0032 adds only
one canonical resource GIN expression index; there is no search projection or query-history store.

Release D adds a separate typed creation registry in `features/files/creation-registry.ts`.
Files' New dialog and Project resource creation dispatch the same existing domain panels. Destination
browsing uses bounded authorized Project/direct-child folder pages; root uploads require explicit
selection. Successful creation returns stable identity for Files reveal or the existing validated
Edit launch. Creation and reveal alone do not record recent use. Upload reservation UUID replay is
scoped to the existing artifact/dataset version protocol. ADR 0057 documents concurrency and recovery.

C2 extends the same Search component with canonical Object types and a dedicated narrowed Objects
mode. `search_ontology_id`/`search_object_type_id` preserve filters in browser history. Validated links
carry `dataset_version` or `explorer_type`/`explorer_object`/`explorer_schema`, or Manager type/schema.
The existing dataset/Manager/Explorer panels resolve these contexts; no parallel app is introduced.
Focus and identity changes invalidate protected results; response generations reject stale requests,
including A→B→A searches and opens. ADR 0058 records security, eligible fields, bounds and lifecycle.
