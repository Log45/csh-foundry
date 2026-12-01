# ADR 0056: Permission-aware live PostgreSQL search

Date: 2026-12-01. Status: accepted within C1 authorization.

C1 adds global title-oriented Quicksearch and full Search to Studio. The interaction reference is
[Foundry Quicksearch](https://www.palantir.com/docs/foundry/compass/quicksearch/), read during
implementation. CSH uses its own actual catalog, Project, resource, schema and launch services.
No Palantir endpoints or Discover permission are introduced.

Search reads canonical Projects, folders and platform resources, plus the closed server-owned app
catalog. There is no search projection, asynchronous indexing job, content extraction, new database,
extension or service. PostgreSQL remains authoritative. Name/description vectors use the built-in
`simple` configuration (no language-specific stemming); full Search uses `plainto_tsquery` and AND
matching across its lexemes. Punctuation-only queries fall back to escaped literal title matching.
Quicksearch uses escaped, case-insensitive title substrings. Unicode and wildcard characters are
bound parameters, never SQL syntax. Empty input provides authorized bounded suggestions. Queries
are limited to 200 characters; Quicksearch to 12 results; full Search to 50 per request, default 25,
and offset 10000. No query is persisted by the service or browser application storage; full Search
navigation deliberately stores its state in browser URL/history as requested.

Authorization is incorporated into each candidate SELECT before scoring, ordering or limit/offset:
selected tenant only; active owning Projects and resources; explicit Project membership or existing
same-tenant resource shares; schema:read per candidate ontology for registered ontology resources.
Only direct user sessions with tenant:read can search. Project families also require project:read.
Job, delegated, service and tenant-share contexts are rejected. Search does not traverse incoming
invitations or other tenant memberships. No counts or facets are returned. Files hydrates only the
selected page and applies its existing shared-only owner-location suppression. Titles/descriptions
come from authorized current metadata; no cached names or ranking provenance are exposed.

A security snapshot precedes a tenant SHARE lock. Existing Project/governance mutations take tenant
FOR UPDATE in the same lock order, so authority and hydration remain coherent within the response.
Concurrent search readers can coexist. Search does not initialize, update or lock personalization;
it reads only bounded stable favorite/recent identities. This avoids the A/B private mutation lock
for ranking reads. Favorites add four points and enabled history adds two, after authorization.
Disabling history excludes recent boosts even if legacy recent values remain. No search, filter,
suggestion, focus, or page request records resource use.

Ranking is deterministic: exact title 100, title prefix 70, title substring 40, remaining full-text
match 10, plus bounded boosts. Ties sort by lowercased name, typed kind, ID and Project ID. There
are no counts and no cross-request snapshot token: offset pagination is stable for unchanged data
and preferences, while concurrent mutations can change boundaries. Identities distinguish app,
Project, folder and resource; folder identities include Project ID. Published application results
retain resource identity and occur once, including in Apps; drafts remain resource results and are
explicitly labeled as drafts. Publication availability is detected from existing immutable versions;
Run rechecks the latest publication and its dependencies and can still fail closed if dependencies
have changed. Built-ins whose required ontology context is absent can be found but require context
to launch, through the existing launcher.

Migration 0032 adds a partial GIN expression index only on active resource names/descriptions.
The measured 10,000-resource experiment justifies this index: selective description plan execution
fell from 13.460 ms to 0.465 ms. Existing tenant-prefix indexes handled title substring search locally;
`pg_trgm` and new Project/folder indexes were not justified by these measurements. The supplied
performance evidence includes actual ANALYZE/BUFFERS plans, five service latency samples per case,
common/rare/empty/literal cases, and baseline versus indexed results. This small warm local dataset
is not a production capacity claim; substring scans and common/empty queries still scale with the
selected tenant's candidate rows. Hydration and SQL construction are included in service timings.

The index is maintained transactionally by PostgreSQL on rename, description changes and archive.
Moves, publication and permission changes are read from canonical rows on the next request. There
is no projection backfill or recovery watermark. CREATE INDEX builds existing rows transactionally
and takes normal PostgreSQL index-build locks; schedule a reviewed maintenance window for an
approved deployment on large tables. Rollout must coordinate API readiness (0032) and schema.
Downgrade removes only the index. REINDEX or drop/recreate recovers index corruption without
reconstructing business data. No shared migration or deployment was executed.

Search opening delegates app/resources to Studio's allowlisted View/Edit/Run contract; Projects and
folders revalidate current membership/state and return the correct typed Files scope. No client
redirect URL is accepted. A prerequisite fix makes repeated confirmation of the same most recent
identity idempotent, since launch and mounted direct/runtime resolution can both confirm one open.
Only a changed recent ordering increments its revision. History remains bounded and respects its
existing disable setting.

Client results live only in memory, keyed by tenant/principal/session/policy, query and revalidation
generation. Query changes clear previous results immediately; cleanup ignores late success/error
responses. Focus drops results before fetching current authority. Scope changes unmount Search and
Quicksearch and invalidate launches. Failed opens drop/reload results. Existing navigation, session
refresh and logout boundaries remain in force; there is no instantaneous server push revocation.
Native modal dialog provides focus trapping; Escape restores focus to its trigger; combobox/listbox
selection supports arrow keys and Enter. Full Search state uses the established Studio native history
routing and survives reload/back/forward without requiring an ontology.

C2 object-instance/dataset-content enrichment and D Files creation remain outside this release.
