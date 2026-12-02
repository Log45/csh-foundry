# Studio API: shell and global search

All routes are under `/api/v1/studio`. Personalization and launching require a direct authenticated
user with `tenant:read` and use the current principal and tenant, never a client-supplied owner.
Job, delegated, service, and resource-share contexts cannot use personalization. The read-only
Files resource resolver separately uses existing `project:read` and resource authority. Studio's BFF preserves CSRF and expected
tenant checks. Requests and responses are generated in the TypeScript SDK under `client.studio`.

| Method | Route | Contract |
| --- | --- | --- |
| GET | `/personalization` | Current revision, preferences, authorized favorites/recent, built-in registrations |
| PUT | `/personalization` | `expected_revision`, complete `preferences`; stale revision returns 412 |
| PUT | `/favorites` | `kind: app\|resource`, stable `id`, `enabled`; merge under lock |
| PUT | `/favorites/order` | `expected_revision`, exact ordered accessible identity list |
| DELETE | `/recent` | Clear bounded history |
| POST | `/open` | `kind`, `id`, optional `mode: view\|edit\|run` and `ontology_id`; resolved `target` and `item` |
| GET | `/resources/{resource_id}` | Independently authorized Files entry; requires `project:read`, does not record history |

`StudioPreferences` supports theme (`light`, `dark`, null/browser), landing (`home`, `files`,
`applications`, `settings`, `manager`), `recent_app_count` (0–10, default 4), `history_enabled`
and collapsed sidebar sections (`recent`, `apps`, `resources`). Disabling history clears it.
Favorites are limited to 100 and recent history to 50 distinct identities. A read may initialize
an empty private row but never records use. Identity values contain no names or paths.

`AppRegistration` exposes stable ID, name, description, icon, category, launch target, required
context, permission, availability/reason, and optional Files resource type. Unknown app IDs and
resources fail closed; context-free pages do not require an ontology. View/Edit reuse existing
resource panels; Run resolves the latest existing immutable application publication and revalidates
its dependencies. It is not a new pipeline execution API. Failed launches do not record history.

Inaccessible favorites and recents are omitted rather than returning stale metadata. Locations are
resolved with Files' existing owner-path suppression. Reorder must include accessible favorites
exactly once; stale/conflicting edits require reload and explicit retry. No custom redirect targets
are accepted. See actual exported OpenAPI for complete request/response fields and SDK types.

## Global search C1

`GET /api/v1/studio/search` accepts `q` (0–200 characters), `mode=quick|full`,
`kind=all|app|project|folder|resource`, an allowlisted `resource_type`, optional `project_id`,
`folder_id` (requires Project), `creator` (principal ID), `updated_after` (timezone-aware ISO time),
`limit` and `offset`. Quick mode requires explicit `limit<=12` and offset zero; full mode defaults
to 25, maximum 50 and offset 10000. Full mode searches name/description lexemes; quick mode matches
literal title substrings. Empty input returns bounded authorized suggestions. Metadata filters
exclude built-in catalog entries, which have no creator/location/timestamp. Folder timestamps and
creator filters use actual canonical folder metadata. No tags, contents, counts or facets exist.

`SearchPage` returns `results`, `has_more` and nullable `next_offset`. Each result has typed `kind`,
`id`, optional `project_id`, current `name`, `description`, `resource_type`, `published`, actual
`updated_at` where present, and optional authorized Files `file` metadata/location. Published custom
applications retain `resource` identity and appear in Apps; drafts appear only as resource results.
`has_more=true,next_offset=null` indicates the bounded offset ceiling. Stable ties use normalized
name/kind/ID/Project. Concurrent mutations or preference changes may reorder later pages.

`POST /api/v1/studio/search/open` accepts typed `kind`, `id`, `project_id` (required for folder),
optional `mode=view|edit|run` and `ontology_id`. It returns a server-validated `target`, with no
arbitrary URL input. App/resource opens reuse `/studio/open`; location opens revalidate Project
membership and folder ancestry. Locations support View only. Existing immutable publication and
View/Edit authority apply; failed launch metadata is not echoed.

Both routes require a direct user session and tenant:read; resource/Project candidates require
project:read and existing schema/resource authority. Job, delegated, service and tenant-share
sessions are forbidden. Existing same-tenant resource shares are included with owner-path
suppression; incoming cross-tenant shares are not traversed. Responses are no-store. Reads do not
record usage or initialize personalization. SDK methods are `client.studio.search` and
`client.studio.searchOpen`, with generated React hooks. See [ADR 0056](../decisions/0056-global-search.md).

## Files creation (release D)

Files creation reuses the existing Project, folder and domain endpoints. There is no generic
create-resource endpoint or creation app registration. `CreateArtifact` adds optional
`expected_folder_revision` (positive integer); artifact, dataset, pipeline, application, mapping,
media-set, function and automation creation check that folder revision in the mutation transaction.
The folder POST accepts `CreateFolderAtDestination` with the same optional revision check.
Existing callers may omit it. Stale revisions return 412; inactive/revoked destinations fail closed.

`InitiateUpload` and `InitiateDataset` add optional `upload_id` (UUID). Within one tenant/resource,
replay by the same creator with identical metadata returns the existing version, including an
already committed version. Filename, byte count, SHA-256, source and dataset format must match;
conflicts return 409. Authority is rechecked on every replay. Calls omitting it create fresh versions.
This reuses durable version identities, rather than adding a general idempotency service. Do not
reuse an upload ID after authorized pending-version cleanup. See ADR 0057 for recovery boundaries.

## Global search C2

Search adds `kind=object_type|object`, optional `ontology_id` and `object_type_id`. Object types come
from authorized active published schemas without selecting an ontology. All preserves registered
resource identities and suppresses duplicate canonical type references; Object types always uses
canonical ontology/type identity. Registry references to inactive versions are excluded.

Full Search adds literal column-name matching on the highest-sequence eligible committed dataset
schema. Results add `dataset_version_id`, `matched_columns` (maximum five) and `columns_truncated`.
Pending, failed and incomplete versions do not replace eligible schemas; datasets without one retain
name/description search. Quicksearch remains title-only. See ADR 0058 for precise version semantics.

Objects mode requires ontology/type narrowing, searches exactly one type and requires schema plus
object-query authority. It matches exact case-sensitive canonical IDs and up to two permitted scalar
string name fields (`name`, lower-first-letter Type ID + `Name`). Hidden fields cannot influence
predicates, labels or ranking. Empty queries return no instances. Object queries permit 8192 characters,
limit 25, offset 1000, with a 2000ms SQL matching statement timeout; C1 metadata bounds remain unchanged.
Resource/Project filters cannot be combined with Objects. `scope_notice` explains actual coverage and
identity-only limitations; `explorer_target` offers continuation. No counts/facets are returned.

Operational `SearchIdentity` uses `kind=object_type|object`, string `id`, `ontology_id`,
`object_type_id`, `schema_version`; instances may contain slashes/Unicode/punctuation. Search open
accepts these fields and optional `dataset_version_id` for dataset resources. It rechecks current
schema/access/existence, returning allowlisted Manager/Explorer/Files query URLs. Object responses
also include optional `object_detail` in the existing QueryObject shape with SQL-projected visible
properties only (maximum 32). Activation mismatch returns `search_schema_changed` (409); deleted or
revoked objects fail closed. Operational identities never enter resource favorites/history. SDK
methods remain `client.studio.search` and `client.studio.searchOpen` with regenerated additive types.
