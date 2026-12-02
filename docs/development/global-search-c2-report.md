# Global search release C2 report

Date: 2026-12-01. Baseline revision: `7246ca0`. Scope: C2 only, as recorded in PLANS.md.
The initial working tree was clean. No deployment, shared migration, external resource mutation,
identity-provider administration or later release work was performed.

## Implemented functionality

- Full Search finds datasets by persisted column names, returns one dataset with its actual searched
  version UUID, at most five matching columns and an explicit additional-columns flag. Existing
  name/description matching and metadata-only datasets remain supported. Quicksearch stays title-oriented.
- The current schema is the highest reservation sequence whose artifact and logical dataset are both
  committed, with completion timestamps and a schema array. Pending/failed/incomplete uploads never
  displace eligible schemas; older reservations completing late do not replace newer eligible ones.
  New eligible schemas replace searchable columns; historical schemas remain immutable and openable.
- Active published object types are discoverable by canonical ID, display name and description without
  selecting an ontology. Schema access is checked independently of object-instance query authority.
  All preserves registered resource identities/aliases/history, reconciles active references and
  deduplicates matching references before pagination. Object types returns canonical identities.
- Dedicated Objects mode searches one explicitly selected ontology/type. It supports exact canonical
  identity (including significant whitespace) and only permitted scalar string `name` / lower-first-letter `<TypeId>Name` properties,
  maximum two. The existing QueryCompiler applies tenant, type, active schema, allowed-ID and SQL ABAC
  predicates. Hidden properties are absent from matching, labels, ordering and detail projection.
- The API explicitly reports one-type coverage, identity-only fallback and offset bounds. Maximum
  query length is 8192 characters, page size 25, offset 1000, matching SELECT timeout 2000ms. Empty
  queries do not enumerate instances. All and Quicksearch do not query object instances.
- Structured opening rechecks authority, active schema/type and object existence. Dataset links select
  the searched immutable version in Files; type links select Manager type/version; instance links
  select existing Explorer detail. JSON identities and encoded query parameters handle slash,
  Unicode and punctuation IDs. Operational identities are never put in the Project registry or
  resource personalization. Existing registered-resource Edit stays in Files.
- URL scope survives reload/history. Search/open response generations reject stale A→B→A responses;
  scope changes clear protected state. Dataset/Explorer focus and mount/reload revalidate detail.
  Manager validates incoming Search type/schema links. Direct Explorer schema hydration works without
  depending on the paginated ontology list or its separate permission.

## Migrations and compatibility

No C2 migration, index, extension or projection. The actual sole migration head remains
`0032_global_search`; release D added no migration. C1's index and all existing rows remain intact.
OpenAPI, Studio declarations and TypeScript SDK declarations were regenerated. Existing SDK methods
`client.studio.search`/`searchOpen` remain; contracts add identity/context, scope and dataset metadata
fields and optional SQL-projected `object_detail` using the existing QueryObject shape.
Metadata query bounds remain 200 characters, 50 results, offset 10000. App/resource identities and
personalization remain compatible; object IDs use string identity rather than UUID validation.

[ADR 0058](../decisions/0058-global-search-c2.md) records query/version/security/registry semantics,
transaction and activation behavior, indexing decisions and recovery. API changes are in
[Studio API](../api/studio.md). There is no backfill/outbox synchronization job: canonical governed
writes are visible to subsequent authorized reads. Existing PostgreSQL/storage recovery remains
sufficient; search has no separate state to rebuild.

## Commands and executed evidence

Evidence is in [evidence/global-search-c2](evidence/global-search-c2/). Counts are per command,
overlap, and are not additive unique-test totals. Historical C1/D logs were read as context and are
not counted as current execution. All database commands target only a generated disposable cluster
on loopback 55489 and unique migrated schemas. Each storage runner creates/removes its own Compose
project/volume and verifies real immutable MinIO bytes and repeatable initialization.

```sh
export TEST_DATABASE_URL=postgresql+psycopg://log@127.0.0.1:55489/postgres
export PATH=/opt/homebrew/bin:$PATH
export UV_CACHE_DIR=/tmp/csh-c2-uv
.venv/bin/alembic heads
.venv/bin/pytest services/api/tests/test_files_creation.py services/api/tests/test_projects.py services/api/tests/test_files.py services/api/tests/test_global_search.py services/api/tests/test_global_search_c2.py services/api/tests/test_studio_shell.py services/api/tests/test_studio.py services/api/tests/test_applications.py services/api/tests/test_media_functions_automations.py services/api/tests/test_pipeline_graphs.py services/api/tests/test_security_platform.py services/api/tests/test_directory_shares.py services/api/tests/test_phase1.py services/api/tests/test_fixtures.py services/api/tests/test_actions.py services/api/tests/test_query_ast.py services/api/tests/test_queries.py services/api/tests/test_ingestion.py services/api/tests/test_ingestion_postgres.py services/api/tests/test_security_workflows.py -q
# Real storage, C2 lifecycle and existing application/domain regressions:
.venv/bin/python scripts/validate_phase12.py --datasets --test-file services/api/tests/test_global_search_c2.py --test-file services/api/tests/test_files_creation.py --test-file services/api/tests/test_media_functions_automations.py --test-file services/api/tests/test_pipeline_graphs.py --test-file services/api/tests/test_applications.py
# Performance experiment with real dataset lifecycle and synthetic multi-type object population:
SEARCH_C2_PERFORMANCE_EVIDENCE=docs/development/evidence/global-search-c2/performance.json .venv/bin/python scripts/validate_phase12.py --datasets --test-file services/api/tests/test_global_search_c2.py --test-file services/api/tests/test_search_c2_performance.py
SEARCH_PERFORMANCE_EVIDENCE=docs/development/evidence/global-search-c2/c1-performance.json .venv/bin/pytest services/api/tests/test_search_performance.py -q -s
npm test --prefix apps/studio
npm test
npm run typecheck --prefix apps/studio
npm run typecheck
npm run build --prefix apps/studio
npm run build
npm run format:check --prefix apps/studio
npm run format:check
npm run check:generated
npm run test:consumer
.venv/bin/ruff check services/api/src services/api/tests/test_global_search_c2.py services/api/tests/test_search_c2_performance.py
.venv/bin/ruff format --check services/api/src services/api/tests/test_global_search_c2.py services/api/tests/test_search_c2_performance.py
.venv/bin/mypy
.venv/bin/python scripts/export_openapi.py --output /tmp/csh-c2-openapi.json
cmp /tmp/csh-c2-openapi.json apps/studio/lib/openapi.json
npm run generate:api --prefix apps/studio
npm run generate
.venv/bin/pyshacl -s fixtures/manufacturing-shapes.ttl -df turtle -sf turtle fixtures/manufacturing-data.ttl
# Full optimized-browser regression (local OIDC/API fixture, disposable data/storage):
STUDIO_E2E_PORT=3069 STUDIO_E2E_API_PORT=8069 STUDIO_E2E_REPLICA_PORT=3070 STUDIO_E2E_DURABLE=true STUDIO_E2E_DIRECTORY=/tmp/csh-c2-browser .venv/bin/python scripts/validate_phase12.py --datasets --test-file services/api/tests/test_global_search_c2.py --test-file services/api/tests/test_files_creation.py --browser --browser-spec search-c2.spec.ts --browser-spec search.spec.ts --browser-spec files-creation.spec.ts --browser-spec files.spec.ts --browser-spec studio-shell.spec.ts --browser-spec theme.spec.ts --browser-spec application-security.spec.ts
# Final focused closure after explicit Manager reload validation/reference deduplication:
STUDIO_E2E_PORT=3069 STUDIO_E2E_API_PORT=8069 STUDIO_E2E_REPLICA_PORT=3070 STUDIO_E2E_DURABLE=true STUDIO_E2E_DIRECTORY=/tmp/csh-c2-browser .venv/bin/python scripts/validate_phase12.py --test-file services/api/tests/test_global_search.py --test-file services/api/tests/test_global_search_c2.py --browser --browser-spec search-c2.spec.ts --browser-spec search.spec.ts
git diff --check
```

Environment: Python 3.12, PostgreSQL 18.3, Node 25.9 and Next.js 16.4.3; cached real MinIO image.
The API/browser runner uses a generated local TLS OIDC fixture and standalone optimized Studio
replicas on 3069/3070 with API 8069. Runners removed their generated storage volumes,
containers and database schemas; the disposable PostgreSQL cluster was stopped after validation. Private test keys stay in `/tmp`, outside committed evidence.

## Required validation matrix

| Check | Result | Current evidence |
| --- | --- | --- |
| Backend/domain/security regressions | PASS | `backend.log`: 352 passed, 23 skipped, one strict expected fixture failure |
| C2 real storage + performance | PASS | `storage-performance-final.log`: 60 passed, no skips |
| Existing domain storage regressions | PASS | `domain-storage-retry.log`: 144 passed, no skips |
| C1/C2 final search integration | PASS | `closure.log`: 31 passed, no skips (includes real storage); `search-final.log`: final metadata/identity checks, 15 passed, two storage skips |
| Studio component tests | PASS | `studio-tests.log`: 174 passed |
| TypeScript/React SDK tests | PASS | `sdk-tests.log`: 64 passed |
| SDK types/build | PASS | `sdk-types.log`, `sdk-build.log` |
| Studio types/optimized build | PASS | `studio-types.log`, `studio-build.log` |
| Full browser acceptance/regressions | PASS | `storage-browser-final.log`: 64 storage tests and 14 browser tests passed |
| Final focused browser closure | PASS | `closure.log`: four browser tests passed after 31 real-storage/backend checks |
| Narrow light/dark visual QA | PASS | Inspected `object-narrow-dark.png`, `dataset-narrow-light.png`; 390px, no horizontal overflow |
| Python lint/format/types | PASS | `python-lint.log`, `python-format.log`, `python-types.log` |
| Studio/SDK formatting | PASS | `studio-format.log`, `sdk-format.log` |
| Generated-contract checks | PASS | `generated.log`, actual OpenAPI export comparison and regeneration |
| Packed SDK consumer | PASS | `consumer.log`: imports, declarations, peer resolution and negative public types |
| PostgreSQL persistence/query/rollback | PASS | `backend.log`, `closure.log`; real isolated migrated PostgreSQL schemas |
| Actions/reconciliation | PASS | Existing action and security workflow tests in `backend.log` |
| Polars ingestion/materialization | PASS | `backend.log` and C2 canonical manufacturing ingestion test, 63 fixture objects |
| Authorization/tenant/row/property restrictions | PASS | Real platform ABAC/revocation tests, SQL grant tests, resource-share revocation and browser application-security regressions |
| Dataset evolution/late validation/failed and pending versions | PASS | C2 tests in real-storage `closure.log` |
| Type discovery/inactive publication/identity collisions | PASS | C2 canonical type, display/description, duplicate references and schema-only authorization tests in `closure.log` |
| Bounded scope/pagination | PASS | C2 paging tests; `performance.json`: offset-1000 lookahead with no next offset |
| C1 resource query plans | PASS | `c1-performance.log`, full plans in `c1-performance.json`; capacity caveats below |
| Turtle parsing | PASS | Canonical fixture tests in `backend.log` |
| CSV identities/FKs and RDF consistency | PASS | Canonical fixture tests in `backend.log` |
| Normalized SHACL and negative mutations | PASS | Existing fixture tests in `backend.log` |
| Raw SHACL conformance | FAIL | `raw-shacl.log`: 45 existing simple-literal/xsd:string enum mismatches; preserved strict xfail in backend suite |
| OWL reasoning/Open Ontologies | NOT RUN | No semantic adapter/engine change, no new compatibility claim |
| Protégé import/export | NOT RUN | No ontology interchange or authoring-model change |
| Cross-type instance enumeration/fuzzy/content search | NOT SUPPORTED | Explicitly excluded or deliberately narrowed C2 behavior |
| Production capacity/deployment/shared rollout | NOT RUN | Not authorized; local samples do not establish production capacity |

Storage-dependent skips in the broad run are not called successful executions; the separate real
storage runs exercise the scoped domain cases. Intermediate failures were corrected: draft fixture
activation, explicit recipient membership, single-family SQL capture, fixture method/status naming,
and a test Project name interfering with C1's “datasets” query. The expanded domain storage
run first selected an old Node runtime, then a subsequent run encountered transient MinIO
RequestTimeTooSkewed errors. A fresh disposable-container rerun with Node 25 passed all 144 checks;
Docker/host clocks were inspected read-only, without changing shared daemon or clock settings.
An automatic permission-review timeout was resolved by retrying the local PostgreSQL test command. Early sandboxed PostgreSQL setup/read
attempts failed before rerunning with local-only execution permission. Evidence retains intermediate
logs; final rows above refer only to executed corrected runs. Raw SHACL remains an actual known FAIL.

## Performance evidence and limits

`performance.json` includes EXPLAIN ANALYZE/BUFFERS trees and five service latency samples per case.
The 40 datasets have 120 versions (one eligible, one pending, one failed each), 20 columns, 1000 rows,
and 2,007,024 validated source bytes. They were generated through real upload/finalization/parser
publication into disposable storage. The object load contains 18,000 synthetic rows across Factory,
Machine and Employee, 6000 each; Factory ABAC allows 3000 rows via location and hides location itself.
Labels mix common motor and sparse turbine names. Synthetic rows are a measurement fixture, not a
claim that this load test itself exercises governed materialization; canonical ingestion is separately
tested through the actual manufacturing path.

| Case | Service median / maximum (ms) | SQL execution (ms) | Result |
| --- | --- | --- | --- |
| Selective dataset column | 20.684 / 40.211 | 1.863 | 4 datasets |
| Common dataset column | 57.946 / 294.241 | 1.269 | 25, next page available |
| Selective permitted object label | 4.864 / 7.566 | 1.707 | 25, next page available |
| Common permitted object label | 5.559 / 5.852 | 2.444 | 25, next page available |
| Exact authorized object identity | 5.274 / 5.539 | 1.771 | 1 object |
| Object offset 1000 | 6.686 / 9.182 | 3.070 | 25, more=true, next_offset=null |

Object plans use the existing `ix_objects_query_order` with a bitmap scan and scoped filtering/sort.
Dataset plans use canonical resource/Project/version reads, correlated schema expansion and existing
indexes or small-table sequential scans. There is no evidence here requiring a new column projection
or a JSON property index. Keep the existing C1 resource GIN index. The separate 10,000-resource,
5000-visible-resource C1 experiment is recorded with before/after plans in `c1-performance.json`.
The final indexed C1 sample had service medians of 35.037ms (Quicksearch title), 50.193ms
(selective description), 131.795ms (common term), 79.052ms (empty) and 34.362ms (punctuation).
Selective description SQL executed in 0.815ms; the common-term SQL took 32.929ms. This demonstrates
retained selective index utility and a higher cost for broad ranking/hydration, not constant latency.
Service samples can include cold compilation, shared local CPU/disk contention and hydration; SQL
plan times are not end-to-end SLOs. Re-measure representative target populations before changing
limits/indexes. These local runs do not certify production capacity or make cross-type completeness
claims.

## Known limitations and next scope

- Objects deliberately searches one type. Users must supply ontology/type IDs or enter through an
  authorized Object types result. No counts, unauthorized facets or cross-type preview is returned.
- Name eligibility is a conservative existing convention. Types using other properties are
  identity-only; no ontology authoring/configuration subsystem was added.
- Pagination has no long-lived snapshot: concurrent data/policy changes can move boundaries. Offset
  exhaustion explicitly offers Explorer, whose existing query/cursor semantics remain authoritative.
- The matching SELECT has a two-second SQL timeout; metadata/authorization and existing lock budgets
  are additional service work, not a strict two-second wall-clock HTTP deadline.
- Instance detail permits at most 32 visible properties; wider schemas require explicit Explorer
  projection. Queries are bounded to 8192 characters and the existing BFF URL transport bound applies.
- Full metadata matching retains C1 lexeme semantics alongside literal column/type matching. No row
  content, binary extraction, fuzzy/vector/semantic/LLM search, history store or new resource family.
- Revocation is checked at request, focus/reload and open boundaries; there is no server push erasure
  protocol for already-rendered authorized metadata.
- The raw fixture SHACL enum mismatch remains unchanged; semantic reasoning, Protégé and production
  certification are not claimed.

Recommended next scope: separately authorize a target-scale benchmark and product decision about
additional label conventions or safely bounded cross-type search. Resource lifecycle and additional
application families remain outside this release. Stop after C2.

## Files created or modified

- `PLANS.md`
- `apps/studio/components/workspace.tsx`
- `apps/studio/features/datasets.tsx`
- `apps/studio/features/explorer.tsx`
- `apps/studio/features/manager.tsx`
- `apps/studio/features/studio/search.tsx`
- `apps/studio/lib/api-schema.ts`
- `apps/studio/lib/openapi.json`
- `apps/studio/lib/server.ts`
- `apps/studio/tests/e2e/search-c2.spec.ts`
- `apps/studio/tests/search.test.tsx`
- `apps/studio/tests/security.test.ts`
- `docs/api/studio.md`
- `docs/architecture/studio-shell.md`
- `docs/decisions/0058-global-search-c2.md`
- `docs/development/global-search-c2-report.md`
- `packages/typescript-sdk/src/schema.ts`
- `services/api/src/ontology_platform/studio/dataset_search.py`
- `services/api/src/ontology_platform/studio/discovery.py`
- `services/api/src/ontology_platform/studio/search.py`
- `services/api/tests/test_global_search_c2.py`
- `services/api/tests/test_search_c2_performance.py`

Executed logs, query plans and inspected screenshots are additionally recorded under
`docs/development/evidence/global-search-c2/`.
