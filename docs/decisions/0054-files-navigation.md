# 0054: Files is an authorized virtual catalog

Date: 2026-11-30. Status: accepted for the user-approved Files release.

Files uses the existing PostgreSQL Projects, folders and resource registry. It is a logical
navigation surface; it does not move storage objects or translate operational identity into OWL.
There is no new service, datastore, persistence preference, migration or deployment.

`GET /api/v1/files/browse` lives in the Projects module and uses the same governed operation
and security snapshot as its existing services. Its bounded SQL union combines Project,
folder and resource identities, filters authorized candidates and orders the combined set before
paging. Resource visibility uses membership or existing live Project resource references, with
schema permission checked per candidate ontology before pagination. `EXISTS` grants avoid duplicate
resources when several Projects grant access. No unauthorized total or facet inventory is returned.
Only the returned page is hydrated with metadata and authorized ancestor labels. Folder traversal
is bounded by the existing 32-level tree invariant. No new indexes are justified by this release.

An empty search at a Project or folder returns immediate children; a nonempty search covers its
descendants. All files covers accessible active Projects, folders and resources. Project and
resource-type filters apply before paging. Sort keys and direction are allowlisted, missing dates
sort last, and stable IDs break ties. Default Project name sorting groups folders first. Responses
use a limit-plus-one continuation, bounded offsets, and an explicit paging-limit indicator so a
large catalog cannot be mistaken for an exhausted result set. There is no exact total count.

Shared-only resources retain existing stable ownership identity but disclose no owner Project name
or folder path. Their controls derive from the owning Project's authority, never the writable
state of a destination Project. Incoming tenant shares use the existing Sharing/claim workflow;
Shared into this Project uses existing resource references. These are different grants and views.
No cross-tenant inventory or expanded tenant-share route allowlist is introduced.
The interactive catalog rejects job and delegated execution identities rather than widening their
resource-bounded grants.

Studio stores Files view, IDs, search, filters, sorting, offset, selection and opened editor in URL
parameters, subscribes to browser history, and waits for URL initialization before issuing a read.
Session identity keys remount the browser; effect cleanup ignores stale responses, and query changes
immediately hide previous rows and details. Copied selection links are resolved in their authorized
listing context. A moved/deleted/unavailable selection displays an explicit unavailable notice.

The listing mounts no resource editor. A shared resource opener dispatches one explicitly opened
resource to the existing editor. Existing creation, upload and sharing forms are reused. Rename,
move and archive call existing revisioned services; the lazy destination browser stays within the
owning Project. Conflicts require explicit reload and review before retry. Archive retains the
existing empty-folder and lifecycle semantics. No bulk write or new ACL editor is implied.

The existing global rail and default landing remain. Files uses scoped light-surface styles,
single selection, table semantics, named buttons and responsive filter/detail panels. Browser
acceptance runs against a deterministic manufacturing Project and disposable API/OIDC/PostgreSQL/
MinIO services. Subsequent favorites and view preferences require separate authorization.
