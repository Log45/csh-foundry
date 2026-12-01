# ADR 0057: Governed resource creation from Files

Date: 2026-12-01. Status: accepted within the explicit release D authorization.

The typed Studio creation registry describes organization and existing domain creation capabilities.
It remains separate from app registration and resource opening. The registry's form dispatcher
reuses the existing Project creation panels; it never registers an unbacked generic resource row.
Files root offers Project creation and file upload with explicit destination selection. Writable
Project/folder locations offer folders and the eight existing resource families. The Project resource
entry point uses the same registry and forms; Home's existing Create in Files shortcut remains.
No selected ontology is required for context-free creation. Ontology authoring stays in Manager;
registered ontology references do not establish ownership.

Destination selection reads bounded authorized Project pages and direct-child folder pages. It does
not flatten the tree, assume that the first page contains all writable destinations, infer authority
from a search/share, or borrow a previously used Project. Stable IDs identify destinations; labels
are informational. Forms retain their destination snapshot and input across focus refresh and
correctable errors. They can review/reselect a changed destination. Client revalidation is UX only:
existing domain application services check tenant, membership, Project write permission, active
Project and folder inside their governed PostgreSQL transaction.

Existing CreateArtifact inputs gain optional `expected_folder_revision`; all eight domain creation
services enforce it through the existing destination check. Folder creation accepts the additive
CreateFolderAtDestination input with the same optional field. A moved/renamed destination fails with
412, and an inactive destination fails closed. Omitting the revision retains existing client behavior.
A revision without a folder is rejected. This protects the selected folder's revision, not a new
recursive snapshot of every ancestor. Folder identity remains authoritative across ancestor moves.
There is no persisted schema change; the sole migration head remains 0032_global_search.

Existing upload initiation inputs gain optional `upload_id`, a client-generated reservation UUID.
The existing tenant-governance transaction serializes reservations. Identity is scoped to tenant,
resource and creator; replay requires identical filename, size, SHA-256 and source, plus dataset
format. Matching replay returns the existing version without another sequence or audit creation.
Conflicting metadata returns 409. Authorization is rechecked before replay, including after revocation.
Legacy calls without an ID retain fresh-version semantics. Dataset logical and physical reservation
records still commit in one PostgreSQL transaction. Existing version constraints and storage addresses
provide persistence; no idempotency table, expiry process or general execution subsystem is added.
This guarantee lasts while the existing reservation metadata exists; explicit authorized cleanup of
pending records can remove it. IDs must not be reused after cleanup.

The shared upload panels retain the UUID and original file metadata until successful recovery.
Lost initiation responses repeat that reservation; transfer reuses its immutable address and the
existing server verifies existing bytes instead of overwriting them. Finalization is already
idempotent. Pending version history also offers resume with matching original bytes after closing
or reloading the form. Dataset validation, jobs and previews use existing services and limits.
The UI reports reservation, checksum, byte transfer, finalization and validation progress. It does
not claim that an HTTP failure means the server rolled back. PostgreSQL and object storage do not
share a transaction.

Resource creation itself has no new general idempotency protocol. Shared resource creation panels
block ambiguous replay; Files tells the user to refresh and inspect the destination before starting
again. Correctable API errors preserve inputs. Synchronous submission guards prevent two callbacks
before React renders the disabled button. Closing is disabled during an active operation; otherwise
it closes the form and retains committed resources and pending uploads. No destructive cleanup is
automatic. Existing authorized cleanup/archive APIs remain authoritative.

A successful result identifies its actual Project, folder or resource. Project/folder completion
enters the new location. Resource completion clears listing filters, selects the stable ID, and
resolves details independently of the current page. Opening is explicit and passes through Studio's
validated Edit launch contract. Selection/reveal does not record recent use; launch and mounted
opening retain existing deduplication. Pipeline creation never runs it; application creation never
publishes or runs it. Search discovers canonical rows immediately under C1 authorization; there is
no new search index or client-only registration.

A native modal dialog supplies modal focus behavior and Escape dismissal. New uses menu/menuitem
semantics with arrows, Home, End, Enter and Escape, visible focus and trigger focus restoration.
Both palettes and narrow layouts use existing Studio tokens. Session/tenant/policy/location changes
unmount old creation state; late launch results cannot navigate into another scope.
