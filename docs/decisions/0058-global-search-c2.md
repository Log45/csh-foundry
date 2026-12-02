# ADR 0058: Canonical metadata discovery and narrowed operational search

Date: 2026-12-01. Status: accepted within the user's C2 authorization.

PostgreSQL remains authoritative. Search reads canonical immutable dataset metadata and operational
definitions; it does not parse dataset bytes, invoke semantic reasoning, maintain a projection or
add another datastore/service. No publication or materialization semantics change.

## Dataset versions

Full Search selects the highest artifact sequence among versions with both physical artifact and
logical dataset state COMMITTED, both completion timestamps present, and a persisted schema array.
This is reservation sequence, not validation completion order. A newer PENDING, FAILED, uncommitted
or incomplete version cannot hide the last eligible schema. A late validation of an older reservation
cannot displace a newer eligible reservation. A successfully validated empty schema is eligible and
replaces the old schema. Dataset schemas are immutable; replacement affects subsequent searches,
never historical version metadata. Names/descriptions remain searchable without eligible versions.

The column predicate is an escaped ILIKE against persisted column names from that one schema, via a
correlated EXISTS; several matches produce one dataset candidate. Hydration uses the same PostgreSQL
matching semantics and returns at most five actual names, a more-columns flag, and the version UUID.
Preview/cell data is never consulted. Resource visibility and active Project/resource predicates
precede ranking and paging; only authorized selected IDs enter the batched schema hydration query.
Tenant governance locks serialize archive/share revocation and version publication with the read.
Quicksearch remains title-oriented and does not read dataset schemas.

Dataset links carry `dataset_version`. Opening validates resource access and that exact eligible
immutable version, even if a newer eligible version has since replaced it. Files resolves the resource
again and the existing dataset panel independently requests that exact version outside paginated
history. Reload and focus revalidate it. Failed, missing or revoked versions do not display stale schema.

## Object types and registry references

Canonical `object_type_definitions` joined to each ontology's active published version is the discovery
source. Existing active-version foreign keys enforce publication. `schema:read` is checked per ontology
before type matching/paging; no ontology selection, Project membership or object query permission is
needed for the canonical Object types category. Active ontology SHARE locks serialize activation.
Stable IDs, display names and optional descriptions are searched; drafts/inactive schemas are excluded.
No inaccessible counts or facets are provided.

All preserves C1's authorized registered resource identities, aliases, favorites and history. Active
registered type references can also match canonical type metadata. Their ontology/type/schema tuple
reconciles them with canonical discovery: canonical entries represented by an accessible active
reference are suppressed in All; matching references to one type are deduplicated before
pagination, preferring score then stable resource UUID. Resources remains the existing registry-only category. The dedicated Object types category always
returns one canonical identity per ontology/type. An inactive registry version is excluded from
search; inaccessible references cannot suppress a canonical result. Explicit Project/creator/location
filters retain their registry meaning and do not invent Project ownership for operational types.
Registered-type View opens and canonical-type opens resolve Manager with explicit stable type and version.
Registered-resource Edit retains C1's existing Files editing contract.

## Operational search and security

Objects is a dedicated mode; All and Quicksearch do not query instances. A request requires one
ontology ID and one object-type ID. Missing narrowing returns an explanatory empty page without
scanning types or objects. There is no cross-type fan-out or cross-type first-page merging. The UI
provides a Search objects action on canonical types and a continuation into existing Explorer.

The implementation reuses QueryCompiler.grant, prop, authorized and SQL text expressions. This
retains tenant/type/active-schema scope, current query permission, allowed IDs, SQL ABAC predicates,
and policy complexity limits. Schema access alone cannot read objects. The same transaction holds the
security snapshot, tenant SHARE and ontology SHARE locks. Deleted objects are physically absent;
objects belonging to another schema cannot match. No broad rows or JSON property bags are fetched
for application/browser filtering.

Identity matching is exact and case-sensitive on canonical `objects.object_id`. Label matching is
escaped case-insensitive literal substring matching on at most two scalar string properties whose
stable IDs are exactly `name` or lower-first-letter `<TypeId>Name`, matching the existing factoryName,
machineName and employeeName convention. Schema property order is deterministic label precedence.
Descriptions, status, location, arbitrary JSON and other properties are not searched. Eligible fields
are intersected with query-visible properties before constructing any predicate or label expression.
Hidden names cannot affect matching, labels, ranking or explanations. Without a permitted conventional
field the response explicitly says identity-only. Missing/empty labels fall back to canonical identity.
Labels are bounded to 300 displayed characters. Exact identity ranks first; other matches sort by
canonical object ID with C collation. No object favorites or history subsystem is introduced.

## Limits and contracts

Objects: one type, query at most 8192 characters (empty means no scan/results), at most two name
predicates plus identity, no user-defined AST/traversals, at most 25 results plus one SQL lookahead,
offset at most 1000. Existing policy bounds are depth 8, 64 predicates, 128 nodes and 1000 allowed IDs.
The match SELECT has a 2000ms PostgreSQL statement timeout. Authorization/metadata and lock acquisition
are additional service work subject to existing database/lock settings; this is not a hard wall-clock
request deadline. Only one narrowed type is covered, explicitly stated on every successful page.
`has_more=true,next_offset=null` at the ceiling means use Explorer to continue. Offset pagination is
stable for unchanged rows and policies, not a cross-request snapshot. Other types are never implied
searched. The limits reflect a modest local measured sample, not Foundry limits or a production SLO.

Metadata queries preserve C1's 200-character, 50-result, offset-10000 bounds. Structured identities
add ontology/type/schema context and dataset version UUID without changing app/resource UUID rules.
Object IDs remain strings, with no UUID or path-segment assumption. Operational opening takes a JSON
body, produces only allowlisted Manager/Explorer query-parameter targets using URL encoding, and
rechecks current schema, type existence and authorization. Activation changes return 409; missing or
revoked rows fail closed. Object open returns the existing QueryObject shape, projected in SQL from
only permitted properties, maximum 32; wider schemas require an explicit Explorer projection. Hidden
primary-key properties are not required for identity lookup. The frontend resolves these links again
on mount/reload/focus and discards stale responses. Tenant/principal/session/policy keys remount the
operational experience. Search response and open response generations protect A→B→A transitions.

## Indexing, synchronization and recovery

No C2 migration, new index or projection. Existing primary/composite indexes and C1 resource GIN are
retained. Representative EXPLAIN ANALYZE/BUFFERS evidence and service samples are recorded in the C2
report. Canonical reads avoid synchronization/outbox/backfill obligations: activation, governed
materialization, object changes/deletion, resource archive and permission revocation are reflected
transactionally on the next authorized request. Recovery consists of restoring canonical PostgreSQL
and existing immutable dataset storage using existing procedures. No search rebuild step is needed.
