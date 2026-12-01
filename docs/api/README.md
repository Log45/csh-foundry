# API reference and persistence workflow

Run `uv run uvicorn ontology_platform.main:create_app --factory --host 127.0.0.1`.
OpenAPI: `/api/v1/openapi.json`; interactive documentation: `/docs`.
Public `/health/live` returns `{"status":"ok"}`; `/health/ready` returns
`{"status":"ready"}` after PostgreSQL connectivity and revision `0030_directory_shares` checks.

All domain endpoints below are under `/api/v1` and require authenticated platform context.
OIDC mode verifies access tokens and authorized tenant selection; the trusted local profile
uses the explicitly configured server principal. Missing authentication returns 401;
unauthorized or unprovisioned context is denied. A tenant header never grants access.
Reads and writes use governed services, current memberships, RBAC and restrictive ABAC.
Explicit shares provide only their documented resource scope. See [security](security.md)
and [personal workspaces and sharing](tenant-sharing.md).

## API areas

| Area | Reference |
| --- | --- |
| Identity, policies and service workers | [Security](security.md) |
| Personal tenants, invitations and directory recipients | [Tenant sharing](tenant-sharing.md) |
| Ontology registry, versions, objects and links | Persistence workflow below |
| Queries, traversal, aggregation and Object Sets | [Queries](queries.md) |
| Actions, history, audit and outbox | [Actions](actions.md) |
| Registered sources and ingestion | [Ingestion](ingestion.md) |
| Semantic compilation, exports and jobs | [Semantics](semantic.md) |
| OWL import/export | [Interchange](interchange.md) |
| Branches and ontology-specific SDK generation | [Branches and SDKs](branching-sdk.md) |
| Projects, folders and resource governance | [Projects](projects.md) |
| Immutable binary content | [Artifacts](artifacts.md) |
| Versioned tabular sources and previews | [Datasets](datasets.md) |
| Polars definitions, visual graphs and DAG runs | [Pipelines](pipelines.md) |
| Dataset-to-ontology materialization | [Mappings](mappings.md) |
| Published declarative applications | [Applications](applications.md) |
| Media Sets, trusted functions and triggers | [Media, functions and automations](media-functions-automations.md) |
| Lineage, impact, freshness and operational events | [Lineage contracts](../development/lineage-observability.md), [execution observability](../development/execution-observability.md) |

## Registry, objects and links

| Method / path | Behavior |
|---|---|
| POST /tenant | Provision the configured tenant; body `{"name":"Local manufacturing"}`; 201 |
| GET /tenant | Read the configured provisioned tenant |
| POST /ontologies | Canonical `OntologyDefinition`; creates ontology and first draft; 201 |
| GET /ontologies | Tenant-scoped deterministic ID ordering; `limit` 1–100 and nonnegative `offset` |
| GET /ontologies/{ontology} | Namespace and active-version pointer |
| POST /ontologies/{ontology}/versions | Create another canonical draft; 201 |
| PUT /ontologies/{ontology}/versions/{version} | Replace a draft; published versions return 409; PUT can create a missing draft |
| GET /ontologies/{ontology}/versions | Version history; bounded `limit`/`offset`, lexical version order |
| GET /ontologies/{ontology}/versions/{version} | Canonical snapshot/hash, state, publication actor/time |
| POST /ontologies/{ontology}/versions/{version}/validate | Validate canonical snapshot and compare with active schema; additive/breaking plus reasons |
| POST /ontologies/{ontology}/versions/{version}/publish | Body `{}` or `{"plan_id":"UUID"}`; freezes metadata without activation |
| POST /ontologies/{ontology}/versions/{version}/activate | Explicit transactional activation; body `{}` or approved `plan_id` |
| POST /ontologies/{ontology}/versions/{version}/migration-plans | Create target-hash/base-bound data migration plan; 201 |
| POST /ontologies/{ontology}/migration-plans/{plan}/approve | Explicit local approval; immutable approval data |
| GET /ontologies/{ontology}/object-types | Active canonical object definitions |
| POST /ontologies/{ontology}/objects/{type} | Body `{"object_id":"FAC-001","properties":{...}}`; 201 |
| GET /ontologies/{ontology}/objects/{type}/{object} | Fetch one schema-aware object |
| PATCH /ontologies/{ontology}/objects/{type}/{object} | Body `{"expected_version":1,"properties":{"location":"New"}}`; property merge; 200 |
| DELETE /ontologies/{ontology}/objects/{type}/{object}?expected_version=2 | Delete at current revision; 204; existing edges return 409 |
| POST /ontologies/{ontology}/links | Typed forward-edge identity; 201; endpoint existence and cardinality checked |
| DELETE /ontologies/{ontology}/links | Same edge identity body; 204 |
| GET /ontologies/{ontology}/objects/{type}/{object}/links/{link} | Bounded direct neighbors; forward ID or inverse alias; `direction=forward|inverse`, `limit`/`offset` |

Single-object GET/PATCH/DELETE also accept `/objects/{type}?object_id=...` so opaque IDs
containing slashes/Unicode/reserved characters are transportable without changing identity.
Navigation has the equivalent `/objects/{type}/links/{link}?object_id=...` alias. These are
single-object lookups, not a filtering/query language. Unknown fields (including tenant overrides)
are rejected. Request property values remain strict JSON values; decimal/date/timestamp/UUID values
use the Phase 0 canonical string representations. The object primary-key value must match `object_id`.

## Manufacturing quick start

After configuring a local principal and provisioning its tenant as described in README:

```bash
curl --fail -H 'Content-Type: application/json' \
  --data-binary @ontologies/examples/manufacturing.json \
  http://127.0.0.1:8000/api/v1/ontologies
curl --fail -H 'Content-Type: application/json' -d '{}' \
  http://127.0.0.1:8000/api/v1/ontologies/manufacturing/versions/1.0.0/publish
curl --fail -H 'Content-Type: application/json' -d '{}' \
  http://127.0.0.1:8000/api/v1/ontologies/manufacturing/versions/1.0.0/activate
curl --fail -H 'Content-Type: application/json' \
  -d '{"object_id":"FAC-001","properties":{"factoryId":"FAC-001","factoryName":"North Assembly","location":"Rochester, NY"}}' \
  http://127.0.0.1:8000/api/v1/ontologies/manufacturing/objects/Factory
```

The supplied proposal has tenant UUID `00000000-0000-0000-0000-000000000001`.
For another configured tenant, copy the proposal and set its tenant ID; do not edit fixtures.

A forward-edge request is:

```json
{"link_type_id":"locatedInFactory","source_object_type_id":"Machine",
 "source_object_id":"MCH-001","target_object_type_id":"Factory","target_object_id":"FAC-001"}
```

After both endpoints exist, create this edge once. Navigate it from a factory with
`/objects/Factory/FAC-001/links/containsMachine`, or with `locatedInFactory?direction=inverse`.

## Migration workflow

Optional property/type/link additions are additive. Removals, primary-key/type/constraint
changes and existing link/action changes conservatively require a migration plan. Even constraint
relaxations are currently classified as breaking. Ontology identity/namespace changes are rejected.
A plan body is:

```json
{"updates":[{"object_type_id":"Factory","object_id":"FAC-001","expected_version":1,
             "properties":{"factoryId":"FAC-001","factoryName":"North Assembly",
                           "location":"Rochester, NY","newRequiredCode":"NORTH"}}]}
```

Plans use full replacement properties, not executable expressions. Create a plan for the target,
explicitly approve it, and pass its ID to publication and activation. Empty approved plans permit
structural breaking changes only if all current data validates unchanged. Approval is bound to
current active version and target content hash; editing a draft or changing active version invalidates
that binding. Each migrated row also checks its expected revision. Approval and execution are
separate requests; the trusted local administrator can approve their own plan in Phase 1.

Activation validates **all** current objects, unique properties, endpoints and link cardinalities.
It increments object revisions and validation schema versions, records actor/time, and switches the
active pointer only if the entire transaction succeeds. Failure leaves the previous pointer, rows,
revisions and link versions untouched. Older published snapshots remain inspectable.

Errors use `{"error":{"code":"...","message":"..."}}`. In particular: `invalid_properties`
(422), `identity_mismatch` (422), `revision_conflict` (409), `cardinality_conflict` (409),
`unique_conflict` (409), `migration_required` / `invalid_plan` (409), and `activation_too_large` (409).
No database details or credentials are exposed. Phase 1 activation is capped at 1,000 objects and
5,000 links; larger jobs are deferred. Authorization applies throughout; query, action and ingestion endpoints are documented separately above.

Phase 2 query/traversal/aggregation endpoints and internal Object Sets are documented in [queries.md](queries.md).

## Governed actions

Phase 3 adds active-schema action preview/execute/history/audit endpoints. See
[the action API](actions.md) for strict definition references, idempotency, authorization,
transactional outbox delivery and edit reconciliation contracts.

## Governed ingestion

Phase 4 adds immutable source/mapping publication, durable run submission/history/diagnostics and
cooperative cancellation. See [ingestion](ingestion.md) for registered connector security, staging,
worker claims, source/edit policies and bounded atomicity. Existing routes remain available.


Phase 5 adds principal-private semantic artifacts, compiled RDF/OWL/SHACL, governed exports,
fenced jobs and separately approved derived facts. See [semantic API](semantic.md) and ADRs 0024–0026.
Migrations `0010_semantic` and `0011_semantic_history` add four semantic tables and bounded
claim/error history; downgrade removes semantic history while preserving operational objects.


Phase 6 adds [governed ontology file interchange](interchange.md).
Explicit mappings reuse canonical definitions and registry drafts. PostgreSQL remains authoritative;
Protégé/WebProtégé are optional. Original semantic axioms remain archived separately from operational
definitions. See ADR 0027 for bounds, preservation and publication/activation boundaries.


Phase 7 adds [production identity and authorization](../api/security.md), tenant memberships,
RBAC, restrictive ABAC, policy versioning/revocation, administration and delegated service workers.
See ADR 0028 and the Phase 7 report. Earlier phase identity descriptions document the original
local-development workflow; OIDC mode now supplies verified platform principal context.

## Phase 8 editor concurrency

`PUT /api/v1/ontologies/{ontology_id}/versions/{version}?expected_hash=SHA256` optionally requires
that the current draft matches the supplied lowercase 64-character canonical hash. The comparison
runs under the existing ontology write lock before replacement. A stale editor receives HTTP 412
`draft_changed` and must reload/reconcile its local changes. Omitting the parameter preserves the
previous API contract. Published versions remain immutable. Studio sends this parameter on saves.

Phase 9 adds [governed branches, three-way merges and published-schema SDK generation](branching-sdk.md).
Publication and activation remain separate; SDK generation uses immutable published versions.

Project/folder/resource governance routes and current lifecycle/permission contracts are documented
in [projects.md](projects.md). Current source readiness requires migration `0030_directory_shares`.
Production OIDC and verified tenant selection are described in [security.md](security.md);
the local-identity descriptions above describe the original development profile.

- [Generic artifacts and immutable versions](artifacts.md) — Phase 12 Project-governed storage.

Phase 13 adds independent, Project-governed datasets with immutable source versions, full-content
CSV/JSON/NDJSON/Parquet validation, schema history and bounded previews. See the
[dataset API and validation contract](datasets.md). Studio supports dataset creation, upload,
validation errors, source download, version history, schema and preview in Project folders.
Production remains blocked under PLANS.md §23B. Pipeline execution is documented in [pipelines.md](pipelines.md).

- [Media Sets, Functions and Automations](media-functions-automations.md): immutable media snapshots,
  typed trusted logic, shared durable execution and governed manual/scheduled/action-event triggers.

[Studio personalization and launching](studio.md) documents the authenticated A/B contracts.
