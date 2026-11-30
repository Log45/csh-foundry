# Files navigation release — implementation and validation

PHASE: user-approved Compass inspired Files navigation release, November 30, 2026.
COMMIT / REVISION: working tree based on `13b351fc2861c869f4e62237ec45fa46cfc447b5`; no commit made. Implementation validation did not deploy services.
The subsequent user-authorized [local demo rebuild](files-local-demo-rebuild.md) records the running
schema-0029 compatibility build and its separate checks.
ENVIRONMENT: macOS ARM64; uv-managed Python 3.12.0; Node 25.9.0; PostgreSQL 18.3;
Chromium; disposable MinIO and signed local OIDC provider. `fixtures/VALIDATION.md` was consulted.

## Implemented functionality

Files sits beside Projects and uses existing session and tenant permissions without requiring an
ontology selection. It provides All files, Projects, root/nested browsing, descendant name search,
Project/type filters, allowlisted sorting, combined paging, breadcrumbs, single selection, details,
ID/link copy, and explicit editor opening. URL parameters and history subscriptions restore the
scope, filter, page, selection and editor. Stale reads are ignored, session identity remounts clear
old state, and invalid locations/selections display unavailable states.

The additive Projects-module browse API filters authorization before SQL union pagination, includes
only real metadata, deduplicates resource grants, and conceals inaccessible owner path labels.
It uses existing membership, active-state, schema permission and sharing policies. Bounded job and
delegated execution identities cannot use this interactive catalog to widen their grants.

Existing resource editors, creation/upload forms, Project access and sharing flows are reused.
Rename, same-Project move and archive use existing revision checks and governed mutations. Move
has a lazy destination picker. Stale revisions require reload and review; backend folder cycles,
invalid destinations and nonempty-folder archive checks retain their existing behavior. Shared
rows use owning-Project authority. Incoming tenant shares and Project resource references remain
separate views. Listing does not mount editors.

## Files created or modified

- `PLANS.md`: records this scoped approval without completing another roadmap phase.
- `services/api/src/ontology_platform/projects/browse.py`, `contracts.py`, `routes.py`: read adapter,
  typed request/response and endpoint; existing mutations unchanged.
- `apps/studio/features/files/{browser,asset-actions,resource-opener}.tsx` and `{data,navigation}.ts`:
  Files UI, typed adapter, URL state, metadata, existing editor dispatch and governed actions.
- `apps/studio/components/workspace.tsx`, `features/projects.tsx`, `app/style.css`, `lib/server.ts`:
  permission-gated navigation, direct Project management lookup, shared creation/editor helpers,
  isolated responsive styles and BFF query allowlist.
- `apps/studio/lib/{openapi.json,api-schema.ts}`, `packages/typescript-sdk/src/schema.ts`:
  regenerated contracts.
- `services/api/tests/test_files.py`, `apps/studio/tests/{files,projects,workspace-consistency}.test.tsx`,
  `apps/studio/tests/e2e/files.spec.ts`: API, state/security, resource dispatch and browser coverage.
- `scripts/test_studio.py`, `scripts/validate_phase12.py`: standalone public assets and optional
  dataset/specific-browser-spec validation; existing default test behavior remains.
- `docs/decisions/0054-files-navigation.md`, `docs/architecture/files-navigation.md`, this report
  and manufacturing browser screenshots: design and executed evidence.

Database migrations: **none**. Migration head remains `0030_directory_shares`. Tests migrated and
removed randomly named schemas in a newly created local test cluster; no shared database was used.

## Executed commands

Commands ran from the repository root. Use `PATH=/opt/homebrew/bin:$PATH` for the installed modern
Node and `UV_CACHE_DIR=/tmp/csh-uv-cache` for uv in this sandbox. Python commands used `uv run --no-sync`
with the existing locked environment. PostgreSQL tests set
`TEST_DATABASE_URL=postgresql+psycopg://log@127.0.0.1:55439/files_test`, an isolated temporary database.

| Command (after environment prefixes above) | Result |
| --- | --- |
| `uv run --no-sync pytest services/api/tests/test_files.py services/api/tests/test_projects.py services/api/tests/test_security_platform.py services/api/tests/test_fixtures.py -q --tb=short` | PASS: 45 passed, one documented expected raw-pySHACL failure |
| `uv run --no-sync pytest services/api/tests/test_files.py -q --tb=short` after final worker/delegation guard | PASS: three passed |
| `uv run --no-sync pytest services/api/tests/test_actions.py services/api/tests/test_ingestion.py services/api/tests/test_semantic.py services/api/tests/test_ontology_import.py -q --tb=short` | PASS: 145 passed; `OPEN_ONTOLOGIES_BIN` set to the pinned local executable |
| `uv run --no-sync pytest services/api/tests/test_queries.py -q --tb=short` | PASS: 44 passed |
| `uv run --no-sync pytest services/api/tests/test_phase22.py::test_sharing_lifecycle_and_abac -q --tb=short` | PASS: one passed |
| `uv run --no-sync python scripts/validate_phase12.py --datasets --browser --browser-spec tests/e2e/files.spec.ts` | PASS: 51 artifact/dataset tests and both Playwright cases, including real dataset upload |
| `npm --prefix apps/studio run typecheck` | PASS |
| `npm --prefix apps/studio test` | PASS: 129 tests across 17 files |
| `npm --prefix apps/studio run format:check` and Prettier on new Files `.ts` files | PASS |
| `npm --prefix apps/studio run build` | PASS: optimized standalone production build |
| `uv run --no-sync python scripts/export_openapi.py`; `npm --prefix apps/studio run generate:api`; `npm run generate`; `npm run check:generated` | PASS: contracts regenerated; no generated drift |
| `uv run --no-sync ruff check` on Projects, Files tests and changed validation scripts; `uv run --no-sync mypy services/api/src/ontology_platform/projects`; `git diff --check` | PASS |

The combined browser/storage command also set `STUDIO_E2E_DURABLE=true`,
`STUDIO_E2E_PORT=3149`, `STUDIO_E2E_REPLICA_PORT=3150`, `STUDIO_E2E_API_PORT=8149`, and
`STUDIO_E2E_DIRECTORY=/tmp/csh-files-final-e2e`. It creates only a uniquely named disposable
MinIO Compose project/volume and temporary PostgreSQL schemas; its teardown removes those services.
The PostgreSQL cluster was initialized in `/tmp/csh-files-pg` with an explicit UTF-8 test database.

## Required validation matrix

| Check | Result | Evidence |
| --- | --- | --- |
| Turtle parsing | PASS | All three canonical Turtle fixtures parsed in `test_fixtures.py` |
| CSV identity/FK and RDF consistency | PASS | CSV counts, unique IDs, references and 63 typed RDF identities/relationships checked |
| SHACL conformance | PASS | RDF 1.1-normalized pySHACL baseline/negative tests and pinned Open Ontologies baseline/negative validation |
| Raw pySHACL fixture compatibility | FAIL (expected) | Existing expected simple-literal/xsd:string `sh:in` mismatch; one strict XFAIL, canonical fixtures unchanged |
| OWL reasoning | PASS | Pinned `owl-rl-ext` inferred exactly MCH-005, MCH-011 and MCH-017 as CriticalMachine |
| CriticalMachine with base `owl-rl` | NOT SUPPORTED | Tested profile returns no CriticalMachine inference; preserved existing limitation |
| PostgreSQL integration | PASS | Real PostgreSQL Files/Projects/security/query/action/ingestion/import suites; scoped storage regression |
| FastAPI object queries | PASS | 44 query tests; Files route validation and cross-Project lookup exercised separately |
| Actions and reconciliation | PASS | Existing action suite, optimistic conflicts, rollback, idempotency, delivery and edit reconciliation |
| Polars ingestion | PASS | Canonical ingestion suite and dataset content-validation tests |
| Authorization | PASS | Owner/reader policies, membership, cross-tenant rejection, schema filtering before paging, share-only redaction/revocation and incoming-share ABAC lifecycle; delegated/job contexts rejected |
| Protégé interchange supported API subset | PASS | Ontology import/export round trips, unsupported construct diagnostics, isolated drafts and rollback tested |
| Protégé desktop / WebProtégé UI | NOT RUN | Optional interactive authoring applications were not launched; this release changes no authoring adapter |
| Files browser | PASS | Both final Playwright cases: navigation/history/reload/details/responsiveness plus create/upload/share/move/stale-revision/archive |
| Visual and reflow | PASS | Manufacturing landing, nested folder, search, details, 1440/1024/768 px and 200% CSS zoom screenshots reviewed; inherited rail styles corrected; no document overflow at zoom |
| Keyboard | PASS | Enter opens Project/folders, Space selects a row, keyboard name search, native select type-ahead plus Tab applies resource filter; visible focus captured |
| Production deployment / certification | NOT RUN | Outside approval; existing production BLOCKED status remains |

Open Ontologies executable SHA-256:
`493f6db51550112528d19f3ca88caf133b46c2a9054a195a98bc588b57ba07b6` (pinned v2.1.0).
Browser screenshots are retained under `evidence/files-navigation/` beside this report.

## Failures, limitations and decisions

Final unexpected failures: none. The known raw-pySHACL compatibility failure remains the documented
expected XFAIL. Resolved setup/test failures included the default
old Node path, a SQL_ASCII temporary database, a Next dev startup interruption, a test locator inside
the existing collapsed dataset panel, and platform-specific native-select arrow behavior. The final
keyboard test uses native type-ahead and Tab. No canonical fixture or application policy was changed
to bypass a validation failure.

Paging is bounded to the established offset range; refine search/filters at the explicit browse
limit. Offset pages are deterministic on a stable dataset, not a cross-request snapshot under
concurrent writes. A copied selection link resolves within its stored listing scope; if the item
moves off that page, it displays unavailable and can be found through search. Folders display no
invented timestamps. Project filters accept stable IDs. There is no production-scale performance,
manual screen-reader, optional desktop authoring, or shared-environment rollout claim.

Architectural decisions are recorded in ADR 0054: PostgreSQL identity and existing governed writes,
SQL authorization/filter/order before combined paging, no new migration/service, and independent
incoming-share/reference meanings. No favorites, personal storage, tags, Trash, bulk writes,
cross-Project ownership moves or unrelated roadmap phase was implemented.

Recommended next scope: separately approve favorites/pins and persistent view preferences. Stop
after this Files release; production readiness and deployment remain separately governed work.
