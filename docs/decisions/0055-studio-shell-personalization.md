# ADR 0055: Studio shell and private navigation state

Date: 2026-12-01. Status: accepted within the explicit Studio A/B authorization.

Studio gains Home, Applications and Settings around the existing workspaces. The closed Python
registration catalog is the authoritative built-in inventory; its Pydantic contract is exported
into Studio and the TypeScript/React SDKs. Registrations specify stable ID, icon, description,
category, target, required context and permission. Availability is rechecked by the server.
Resource-oriented built-ins open filtered Files, using existing creation/edit/run services.
Governed resources and published declarative applications remain resource identities, rather than
being copied into a second app registry. There is no installation or executable plugin mechanism.

One additive `studio_personalization` table holds `(tenant_id, principal_id)`, revision, preferences,
favorites and recent identities. All authenticated preferences, including theme, are tenant-scoped
and actor-private. Nothing is shared between users or tenants. There is no user-global authenticated
preference store in this release. The existing public `foundry-theme` cookie remains a browser-global
pre-authentication display fallback; an explicit authenticated theme overrides it after loading.
A null theme follows that browser preference. An explicit toggle made while authenticated
preferences are still loading is queued and saved after resolution, avoiding a late-response overwrite. The cookie never contains identity or protected data.
New users default to Home. An allowlisted saved landing applies only when the URL has no explicit
workspace, so bookmarks, Files parameters and browser history take precedence.

Favorites persist only `{kind, id}` and maintain a single ordered list, with separate sidebar
sections for apps and resources. Recent history maintains at most 50 distinct identities in open
order. Recent apps display defaults to four and is configurable from zero to ten. Favorites are
bounded at 100. Disabling history clears it atomically. Reads/prefetches of personalization never
record opens. The explicit open command resolves an authorized launch before recording history;
Files records an explicitly mounted authorized resource, and published runtime reads record only
after successful runtime resolution. Rendering updates do not create additional history entries.
The same identity is deduplicated; paths and app versions are not identity keys.

The service reuses ProjectService's governed transaction: security snapshot first, tenant lock
second, then the private row lock. This serializes preferences with existing Project/share revocation
and avoids conflicting lock order. Add/remove favorites and history operations merge under the lock;
whole-preference saves and reorder use revision compare-and-swap (412 on stale revisions). Reorder
requires exactly the currently accessible identities and discards inaccessible persisted entries.
Private navigation mutations do not alter business resources, permissions, grants, audit or outbox
semantics. Worker, delegated, service and tenant-share execution contexts cannot personalize Studio.

Every response resolves current resource titles and authorized location labels through the existing
resource and Files services. Revoked/archived resources are omitted, including their IDs, titles,
types and paths; favorites and history grant no authority. Shared-only resource paths follow Files'
existing owner-label suppression. No protected metadata is stored in browser storage or the new
JSON columns. Authenticated responses use no-store. Client state is keyed by tenant, principal,
CSRF session and policy revision; stale reads and launches cannot cross this boundary. Focus,
refresh and failed launches revalidate metadata. There is no live revocation push protocol; an
already displayed page updates at these revalidation boundaries or navigation/reload.

Files' stable-ID direct opener supplements its listing context. A resource moved beyond the current
page can be resolved independently through the same resource authorization and Files hydration.
Existing `workspace` and `files_*` URLs remain valid. `ontology` preserves selected ontology in launch
URLs and browser history; `files_mode` selects View/Edit without changing resource identity. Edit
requires owning Project authority; Run on the shared launcher is restricted to existing published
application runtime, whose dependencies are revalidated. Pipeline/function/automation execution
continues through its existing governed panel, without adding a second execution mechanism.

Home, Files, Applications and Settings require no selected ontology. Ontology tools declare their
context requirements; an unactivated schema cannot launch operational tools. Expensive ontology
workspaces use Next.js dynamic imports. Search is explicitly unavailable until separately approved
C1. No deployment, shared migration, external identity changes, new app families or later release
implementation is included. The additive migration is `0031_studio_personalization`, after verified
head `0030_directory_shares`; strict readiness now expects 0031, requiring coordinated code/schema
rollout even though operational tables are unchanged.
