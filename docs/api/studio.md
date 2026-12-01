# Studio A/B API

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
