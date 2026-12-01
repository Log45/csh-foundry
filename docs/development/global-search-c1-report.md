# Global search C1 completion report

Release: C1 only. Date: 2026-12-01. Baseline revision: `716a8ba`.
Status: implemented, with executed local validation below. Existing A/B source was inspected and
preserved in place. No deployment, shared database mutation or identity-provider change occurred.
C2 and D were not implemented.

## Functionality implemented

- Sidebar Search and global Cmd+J/Ctrl+J open a native modal Quicksearch. Debounced title matching,
  twelve-result bound, combobox/listbox arrow and Enter selection, Escape dismissal, trigger focus
  restoration, loading/empty/unavailable/error/retry states and full-results navigation are supported.
- Full Search works without an ontology and keeps query, result/resource type, Project/folder,
  creator, updated-after time and offset in `search_*` URL state. Reload, deep links and browser
  history restore it. Names/descriptions use PostgreSQL simple full-text lexemes. Supported actual
  creator/time/location metadata is filterable; result location and metadata come from Files.
- Available server-owned built-ins, authorized published custom applications, active Projects,
  folders and every currently registered governed resource family are covered. Search is independent
  of the Applications preview and current Files page. Published apps retain one resource identity
  and appear in Apps; drafts remain resource results and are labeled as drafts. There are no
  object instances, dataset columns/content, binary extraction, tags, access requests or query store.
- Authorization occurs in SQL candidates before ranking, pagination and returned metadata. Existing
  same-tenant resource shares and schema permissions apply; shared-only owner locations are
  suppressed. Other memberships/invitations are not traversed. Worker, delegated, service and
  tenant-share contexts are rejected. No result counts or facets are returned.
- Exact/prefix/substring/full-text relevance, bounded favorite/enabled-recent boosts and stable typed
  tie-breakers provide deterministic pages on unchanged data/preferences. Reads never record use,
  initialize personalization or take its mutation lock. Search readers take tenant SHARE rather
  than FOR UPDATE, preserving existing revocation serialization and allowing concurrent readers.
- View/Edit/Run reuse Studio's validated launch service; published Run resolves the latest immutable
  publication and checks dependencies. Project/folder opens recheck current authority/ancestry and
  open the correct Files location. No arbitrary redirect target is accepted.
- Client results are memory-only and scoped to tenant/principal/session/policy and a monotonically
  advancing request generation. Query changes, A→B→A transitions, close/reopen and focus invalidate
  prior results. Late responses and launches cannot cross scope changes. Failed opens revalidate.
  Existing tenant switching returns to Home and clears the previous search surface; Search in the
  new tenant performs a new scoped request. Logout unmounts all protected results.

The [interaction reference](https://www.palantir.com/docs/foundry/compass/quicksearch/) was read before
finalizing behavior. [ADR 0056](../decisions/0056-global-search.md) records CSH architecture and
indexing; [API contracts](../api/studio.md) describe actual generated endpoints and fields.

## Migration, rollout and prerequisites

Verified original head: `0031_studio_personalization`. Final head: `0032_global_search`.
Migration 0032 adds one partial GIN expression index on active canonical resource names/descriptions.
No extension, projection, worker, operational schema rewrite or extra datastore is required.
Existing rows are indexed by PostgreSQL during CREATE INDEX; rename/description/archive maintenance
is transactional, and move/publication/permission changes are read live. Recovery is ordinary
REINDEX/drop-and-recreate; no projection backfill or watermark exists. Downgrade drops only the
index, and disposable downgrade/upgrade testing preserves existing resource identity/data.

API readiness expects 0032. Deployment requires separate authorization and coordinated migration/code
rollout. Normal transactional CREATE INDEX can block writes while building; assess a maintenance
window for a large approved target. No shared migration was applied by this task.

Necessary prerequisite fixes:

- Launcher and mounted resolver can both confirm the same explicit open. Consecutive confirmation
  is now idempotent in existing bounded recent history, avoiding an extra revision/event while
  preserving normal history ordering and disabled-history behavior.
- The BFF query-key allowlist now permits C1 parameters only on the generated Search route. This
  does not broaden other paths or allow arbitrary parameters/redirects.
- PostgreSQL reflection normalizes casts/parentheses in expression indexes. Model metadata matches
  that actual normalized expression; the existing Alembic drift check remains enabled and passes.

## Environment and commands

macOS, Python 3.12.0 virtual environment, Node 25.9.0, Next.js 16.4.3 and PostgreSQL 18.3.
Tests use the existing stopped disposable cluster at `/tmp/csh-studio-ab-pg`, started locally on
loopback port 55487. Backend tests create/drop unique migrated schemas. Browser acceptance uses
an isolated local OIDC fixture, API and two optimized Studio replicas on ports 8057/3057/3058.
The browser runner tears down its processes/schema. No shared services or binary storage are used.
The disposable PostgreSQL cluster is stopped after checks.

Evidence files are under [evidence/global-search-c1](evidence/global-search-c1/). Counts are per
command, not unique totals; focused C1 tests repeat tests in the broader backend selection.

Commands executed (from repository root):

```sh
# TEST_DATABASE_URL points only to the disposable cluster above.
.venv/bin/pytest services/api/tests/test_global_search.py -q
.venv/bin/pytest services/api/tests/test_global_search.py services/api/tests/test_studio_shell.py services/api/tests/test_studio.py services/api/tests/test_files.py services/api/tests/test_projects.py services/api/tests/test_applications.py services/api/tests/test_security_platform.py services/api/tests/test_directory_shares.py services/api/tests/test_phase1.py services/api/tests/test_fixtures.py -q
.venv/bin/pytest services/api/tests/test_actions.py services/api/tests/test_query_ast.py services/api/tests/test_ingestion.py services/api/tests/test_ingestion_postgres.py services/api/tests/test_security_workflows.py -q
SEARCH_PERFORMANCE_EVIDENCE=docs/development/evidence/global-search-c1/performance.json .venv/bin/pytest services/api/tests/test_search_performance.py -q -s
npm test --prefix apps/studio
npm test
npm run build
npm run typecheck
npm run build --prefix apps/studio
npm run typecheck --prefix apps/studio
npm run format:check
npm run format:check --prefix apps/studio
npm run check:generated
npm run test:consumer
.venv/bin/python scripts/export_openapi.py --output /tmp/csh-c1-openapi.json
cmp /tmp/csh-c1-openapi.json apps/studio/lib/openapi.json
npm run generate:api --prefix apps/studio
.venv/bin/ruff check services/api/src services/api/tests/test_global_search.py services/api/tests/test_search_performance.py services/api/migrations/versions/0032_global_search.py
.venv/bin/ruff format --check services/api/src services/api/tests/test_global_search.py services/api/tests/test_search_performance.py services/api/migrations/versions/0032_global_search.py
.venv/bin/mypy
.venv/bin/alembic heads
git diff --check
# With STUDIO_E2E_DURABLE=true, the explicit disposable URL and local port/directory settings:
.venv/bin/python scripts/test_studio.py search.spec.ts studio-shell.spec.ts files.spec.ts theme.spec.ts application-security.spec.ts
```

Node/npm commands use `/opt/homebrew/bin` first in PATH. Consumer validation uses a disposable
`npm_config_cache=/tmp/csh-c1-npm-cache` and bounded dependency fetching. Browser dependencies use
`UV_CACHE_DIR=/tmp/csh-c1-uv-cache`. Sandbox-denied loopback/shared-memory attempts were rerun with
approved disposable execution. No existing npm cache ownership or shared configuration was changed.
Historical A/B logs are not counted as C1 execution.

## Required validation matrix

| Check | Result | Executed evidence |
| --- | --- | --- |
| C1 PostgreSQL acceptance | PASS | `c1-final.log`: 9 passed; matching/ranking, 71-result pagination, typed identity collisions, schema permission filtering, shares/owner-path suppression, two authorized tenants, revocation, lifecycle, publication, migration and history |
| Backend regressions | PASS | `backend.log`: 125 passed, one strict expected failure |
| PostgreSQL plans/performance | PASS | `performance.log`, `performance.json`: one test, 10,000 synthetic resources, baseline/indexed ANALYZE/BUFFERS plans and five latency samples per case |
| FastAPI object queries and persistence | PASS | `backend.log`, `operational.log`: actual HTTP queries, persistence, rollback, authorization and SQL integration |
| Actions and reconciliation | PASS | `operational.log`: 139 passed across actions, query AST, ingestion and security workflow selection |
| Polars ingestion | PASS | Canonical and PostgreSQL ingestion tests in `operational.log` |
| Authorization/isolation | PASS | Backend tests plus search-specific browser revocation/tenant switch/logout and existing application security scenarios |
| Turtle parsing | PASS | `test_fixtures.py` executed in backend selection |
| CSV identities/FKs and RDF consistency | PASS | `test_fixtures.py` executed in backend selection |
| Normalized SHACL baseline and negative mutations | PASS | Existing RDF 1.1 normalization and isolated negative fixture tests executed |
| Raw pySHACL fixture conformance | FAIL | Existing strict xfail: simple-literal/xsd:string `sh:in` mismatches. Fixtures unchanged; expected failure is not raw conformance success. |
| Studio unit/components | PASS | `studio-tests.log`: 149 tests, including request races, reopen/A→B→A, focus, scope/policy changes, URL restoration, keyboard/focus and BFF allowlist |
| SDK tests | PASS | `sdk-tests.log`: 64 tests |
| SDK build and types | PASS | `sdk-build.log`, `sdk-types.log` |
| Studio types and optimized production build | PASS | `studio-types.log`, `studio-build.log`; build used by browser runner |
| Browser acceptance | PASS | `browser.log`: 10 passed; Search (2), shell (3), Files (2), themes (2), application security (1) |
| Visual QA | PASS | Inspected narrow dark Search and light modal screenshots; visible focus, wrapping and both palettes; browser checks no horizontal overflow |
| Python lint/format/types | PASS | `python-lint.log`, `python-types.log`: Ruff and mypy, 178 source files |
| Frontend/SDK format | PASS | `studio-format.log`, `sdk-format.log` |
| Generated contracts | PASS | `generated.log`, actual OpenAPI export comparison, Studio schema regeneration and baseline path/schema comparison: two paths and four schemas added; every baseline path/schema unchanged |
| Packed SDK consumer | PASS | `consumer.log`: isolated ESM imports, declarations, peer resolution and negative public types |
| Alembic head/drift/preservation | PASS | One head 0032; existing migration drift regression and new additive downgrade/upgrade preservation test |
| Diff whitespace | PASS | `git diff --check` |
| OWL reasoning/Open Ontologies adapter | NOT RUN | No reasoning/adapter change; C1 does not certify semantic engine support |
| Protégé import/export | NOT RUN | No ontology interchange/authoring integration changes |
| Other browser scale/storage/directory profiles and production capacity | NOT RUN | Outside this metadata search acceptance; no capacity certification is claimed |
| Object-instance/content/semantic search | NOT SUPPORTED | Explicit C2/later exclusions |
| Deployment/shared rollout | NOT RUN | Not authorized |

Intermediate failures were corrected and rerun: initial test setup incorrectly used a local-only
identity as another user; a full-text test wrongly excluded a built-in matching its description;
the BFF initially rejected new query keys; index expression reflection caused real drift; a test
asserted Search remained mounted after tenant switching despite the existing Home reset. An initial
browser attempt preceded completion of a type-correct standalone build and timed out. These are not
reported as final passes until their corrected checks were executed. The raw SHACL failure remains
explicitly separate from passing normalized fixture checks.

## Performance evidence and limits

| Case | Baseline median/max service ms | Indexed median/max service ms | Baseline/indexed SQL execution ms |
| --- | --- | --- | --- |
| title | 29.832 / 73.847 | 22.889 / 23.376 | 2.482 / 2.409 |
| description | 45.742 / 57.502 | 34.626 / 45.135 | 13.460 / 0.465 |
| common | 52.848 / 56.016 | 39.350 / 126.865 | 16.442 / 5.979 |
| empty | 26.777 / 36.239 | 26.165 / 26.986 | 5.497 / 5.405 |
| punctuation | 12.662 / 13.805 | 12.081 / 12.745 | 2.054 / 1.913 |

The benchmark seeds two active Projects and 10,000 synthetic APPLICATION registry rows, half
visible through membership. It does not create 10,000 runnable applications/publications. It uses
one tenant/user, short descriptions, no ontology schema families and no heavy share graph. Five
service samples include SQL construction, authorization and page hydration. Plans separately report
SQL execution time; they do not include all service work. The experiment uses default planner
choices (no forced index settings). Selective full-text search uses the new GIN bitmap index with
existing tenant-prefix indexes; Quicksearch uses existing tenant-prefix B-tree scans and residual
literal title matching. Empty/common queries still scan and rank matching tenant rows.

Measurements are local development observations, not production throughput, concurrency, p95/p99
or capacity claims. Maximum sample is reported instead of calling five samples a percentile.
`pg_trgm`, separate Project/folder search indexes and projections are not justified by these data.
Repeat with an approved target's representative distribution before setting production SLOs.

## Architectural decisions and known limitations

PostgreSQL is authoritative; search is a module in the existing API, independent of RDF/OWL.
Authorization, transactional governance, existing Files paths and immutable application launch
remain authoritative. The index is rebuildable directly from canonical rows. No Rust, additional
service/database or persistent query-history infrastructure was added.

- Full Search matches whole lexemes using `simple`; it does not provide fuzzy matching, stemming,
  accent folding, binary/column extraction or semantic relevance. Quicksearch provides title
  substrings. Displayed description text is current resource metadata, without fabricated snippets.
- Creator and Project/folder scope inputs accept stable IDs, with Search-within actions on location
  results; no new directory picker or facet-count endpoint is introduced.
- Built-ins requiring an ontology can be found without one; existing launch context requirements
  still apply. Published applications can become unrunnable when dependencies change; Run rechecks
  and fails closed rather than promising launch from the presence of a publication alone.
- Offset pagination is deterministic on unchanged data/preferences. Concurrent rename/publication,
  authority changes or personalization can change page boundaries. No long-lived snapshot cursor
  or result counts are supplied; offset is capped at 10000.
- Revocation is rechecked at focus, reload/refresh, navigation and open. No server-push protocol can
  erase an already displayed result at the exact instant a separate actor revokes it.
- Normal CREATE INDEX rollout locks and nonconstant costs for broad/substrings remain operational
  considerations. Only disposable local validation was performed.

Recommended next scope: separately authorize C2 search enrichment if object-instance/column discovery
is the priority. C1's direct-open and live-metadata design is ready for that extension; D Files
creation remains a separate alternative. Neither scope was implemented. Stop after C1.

## Files created or modified

- `PLANS.md`
- `README.md`
- `apps/studio/app/style.css`
- `apps/studio/components/workspace.tsx`
- `apps/studio/features/studio/search.tsx`
- `apps/studio/features/studio/views.tsx`
- `apps/studio/lib/api-schema.ts`
- `apps/studio/lib/openapi.json`
- `apps/studio/lib/server.ts`
- `apps/studio/tests/e2e/search.spec.ts`
- `apps/studio/tests/e2e/studio-shell.spec.ts`
- `apps/studio/tests/search.test.tsx`
- `apps/studio/tests/security.test.ts`
- `apps/studio/tests/studio.test.tsx`
- `docs/api/studio.md`
- `docs/architecture/studio-shell.md`
- `docs/decisions/0056-global-search.md`
- `docs/development/global-search-c1-report.md`
- `packages/react-sdk/src/hooks.ts`
- `packages/typescript-sdk/src/endpoints.ts`
- `packages/typescript-sdk/src/schema.ts`
- `scripts/generate_platform_sdk.py`
- `services/api/migrations/versions/0032_global_search.py`
- `services/api/src/ontology_platform/db/governance.py`
- `services/api/src/ontology_platform/db/models.py`
- `services/api/src/ontology_platform/studio/routes.py`
- `services/api/src/ontology_platform/studio/search.py`
- `services/api/src/ontology_platform/studio/service.py`
- `services/api/tests/test_global_search.py`
- `services/api/tests/test_search_performance.py`

Executed logs, plans and inspected screenshots are additionally recorded under
`docs/development/evidence/global-search-c1/`.
