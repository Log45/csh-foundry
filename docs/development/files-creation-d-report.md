# Files creation release D report

Date: 2026-12-01. Baseline revision: `5dcee3b`. Scope: release D only. Status: implemented and locally validated, subject to the explicitly reported fixture failure and limits below.
No deployment, shared-environment mutation or identity-provider administration was performed.
Existing C1 source was preserved in place; the initial Git status was clean in this checkout.
C2 and later resource lifecycle work remain excluded.

## Implemented functionality and creation matrix

| Kind | Files location | Governed creation | Result and prerequisites |
| --- | --- | --- | --- |
| Project | Root / Projects / aggregate | ProjectService | Enter the new Project; requires read, create and manage permissions |
| Folder | Writable Project/folder | ProjectService | Enter the nested folder; active destination, write membership and permission |
| Upload file | Root with explicit destination; writable Project/folder | ArtifactService | Create an artifact, upload immutable versions and download; storage required |
| Dataset | Writable Project/folder | DatasetService | Tabular dataset; CSV/JSON/NDJSON/Parquet uploads, validation, schema and preview; storage required |
| Pipeline | Writable Project/folder | PipelineService | Existing graph/definition editor; no execution on creation |
| Application | Writable Project/folder | ApplicationService | Existing visual editor; no publication or execution on creation |
| Mapping | Writable Project/folder | MappingService | Definition editor; publication requires an authorized exact active published ontology; execution requires validated input |
| Media set | Writable Project/folder | MediaService | Existing media editor; attachments require committed artifacts |
| Supported function | Writable Project/folder | FunctionService | Existing closed trusted implementation and typed-schema workflow; arbitrary code unavailable |
| Automation | Writable Project/folder | AutomationService | Existing inactive definition workflow; activation requires authorized published function, valid inputs and supported trigger |

The registry records stable kinds, descriptions, categories, locations, permission/context/destination
requirements, form dispatch, result types and opening behavior. It is separate from app registration
and resource opening. Project resource creation uses the same registry and panels; Home still links
to Files. Ontology creation stays in its governance-aware Manager and is not treated as folder ownership.

New has accessible menu semantics, keyboard navigation and a native modal dialog. Root uploads do
not inherit a prior Project or search/share result. Destination browsing is bounded and paginated,
including read-only-only pages, with direct-child folder traversal. Inputs and destination snapshots
survive correctable errors and focus refresh. Review destination supports recovery from changes.
The backend rechecks authority and active state within governed transactions, and optional folder
revision checks detect stale/moved selected folders. Shared read access does not authorize creation.

Creation reports checksum, reservation, transfer, finalization and validation progress. Existing
resource panels return actual resource identities. Completion clears listing filters and selects the
result by stable ID, resolving details outside the current page. Project/folder completion enters
the created location. Explicit editor opening uses the validated Studio Edit launch response and
preserves its current canonical owning Project/folder. Reveal alone does not record recent use;
explicit opens retain existing recent-history deduplication. Created canonical rows are immediately
searchable through C1 with live authorization; no second search index exists.

## Database and contracts

No database migration. The actual single head remains `0032_global_search`.

- Existing domain creation request `CreateArtifact` adds optional `expected_folder_revision`.
- Folder POST accepts additive `CreateFolderAtDestination` with the same optional revision.
- Existing artifact/dataset upload initiation adds optional `upload_id` UUID for reservation replay.
- OpenAPI and Studio/TypeScript SDK schema declarations were regenerated. Existing callers can omit
  all new fields. No new endpoint, service, database, storage backend or execution engine was added.

The folder revision is checked inside the same PostgreSQL mutation transaction as domain creation.
Existing governance locks serialize upload replay: identical tenant/resource/creator/request metadata
returns one existing version; conflicting metadata or dataset format fails with 409. This is scoped
version reservation idempotency, not general mutation idempotency. Concurrent replay is tested.

## Recovery behavior and limits

- Closing a form retains created server data. Active operations prevent closing/double submission;
  there is no automatic destructive cleanup or claim of a PostgreSQL/S3 transaction.
- Lost upload reservation responses retry the same UUID and metadata. Known reservations reuse the
  same immutable byte address; existing bytes are verified rather than overwritten. Finalization
  and dataset validation use existing idempotent/status contracts.
- After closing/reloading, load version history and select the original matching file to resume a
  pending version, or retry finalization if bytes are already present. Existing authorized server
  cleanup/archive APIs remain available; D adds no automatic cleanup flow.
- Ambiguous resource-creation responses block automatic replay and instruct the user to refresh and
  inspect the destination. Resource creation itself has no new general idempotency key or durable
  browser recovery store. A lost response can require manual identification of the created draft.
- Upload UUID retention is in memory; durable recovery after reload uses existing version history.
  Authorized cleanup can remove pending metadata, so reservation IDs must not be reused afterward.
- Selected-folder revisions are checked, not a recursive snapshot of every ancestor. Stable folder
  IDs remain authoritative across ancestor moves within the Project. No cross-Project move behavior
  or permission broadening was introduced.
- Destination browsing uses existing 50-row pages and offset ceiling 10000. It does not promise
  unbounded inventory traversal or offer inaccessible destination IDs.

## Commands and executed evidence

Evidence is under [evidence/files-creation-d](evidence/files-creation-d/). Counts below are per command;
focused tests overlap broader suites and are not unique-test totals. Historical reports are not
counted as execution. Node commands use `/opt/homebrew/bin` first in PATH.

```sh
# This URL points only to the disposable cluster, never a shared database.
export TEST_DATABASE_URL=postgresql+psycopg://log@127.0.0.1:55487/postgres
# Full command includes D, Projects, Files, C1, shell, Studio, applications,
# media/functions/automations, pipeline graphs, security/shares, fixtures,
# persistence, actions, query AST, ingestion and security workflow test modules.
.venv/bin/pytest services/api/tests/test_files_creation.py services/api/tests/test_projects.py services/api/tests/test_files.py services/api/tests/test_global_search.py services/api/tests/test_studio_shell.py services/api/tests/test_studio.py services/api/tests/test_applications.py services/api/tests/test_media_functions_automations.py services/api/tests/test_pipeline_graphs.py services/api/tests/test_security_platform.py services/api/tests/test_directory_shares.py services/api/tests/test_phase1.py services/api/tests/test_fixtures.py services/api/tests/test_actions.py services/api/tests/test_query_ast.py services/api/tests/test_ingestion.py services/api/tests/test_ingestion_postgres.py services/api/tests/test_security_workflows.py -q
npm test --prefix apps/studio
npm test
npm run build
npm run typecheck
npm run check:generated
npm run typecheck --prefix apps/studio
npm run build --prefix apps/studio
npm run format:check --prefix apps/studio
npm run format:check
npm run test:consumer
.venv/bin/ruff check services/api/src services/api/tests/test_files_creation.py scripts/validate_phase12.py
.venv/bin/ruff format --check services/api/src services/api/tests/test_files_creation.py scripts/validate_phase12.py
.venv/bin/mypy
.venv/bin/python scripts/export_openapi.py --output /tmp/csh-d-openapi.json
cmp /tmp/csh-d-openapi.json apps/studio/lib/openapi.json
npm run generate:api --prefix apps/studio
npm run generate
.venv/bin/alembic heads
git diff --check
# With explicit disposable URL, UV cache, local ports and STUDIO_E2E_DURABLE=true:
.venv/bin/python scripts/validate_phase12.py --datasets --test-file services/api/tests/test_files_creation.py --test-file services/api/tests/test_media_functions_automations.py --test-file services/api/tests/test_pipeline_graphs.py --test-file services/api/tests/test_applications.py --browser --browser-spec files-creation.spec.ts --browser-spec files.spec.ts --browser-spec search.spec.ts --browser-spec studio-shell.spec.ts --browser-spec theme.spec.ts --browser-spec application-security.spec.ts
```

Environment: Python 3.12, PostgreSQL 18.3, Node 25.9, Next.js 16.4.3, actual disposable
S3-compatible MinIO source image. PostgreSQL uses loopback 55487 and unique migrated test schemas.
The storage runner creates/removes only its generated Compose project and private volume. Browser
acceptance uses a local TLS OIDC fixture, real API and optimized Studio replicas on 8067/3067/3068;
the runner tears down processes and its schema. The disposable PostgreSQL cluster is stopped after checks. Dependency caches are disposable `/tmp` paths.
No shared services or identity-provider configuration were touched.

## Required validation matrix

| Check | Result | Evidence |
| --- | --- | --- |
| D domain destination/search tests and storage acceptance | PASS | `storage-browser.log`: 136 passed, no skips; real MinIO bytes, concurrent replay, revocation, all domain families, pipeline graph/application regressions |
| Backend/operational regressions | PASS | `backend.log`: 302 passed, 20 skipped, one strict expected fixture failure; storage-dependent cases validated separately |
| Studio components | PASS | `studio-tests.log`: 170 passed, including 21 added creation/navigation/refresh tests |
| SDK tests | PASS | `sdk-tests.log`: 64 passed |
| SDK build/types | PASS | `sdk-build.log`, `sdk-types.log` |
| Studio types and optimized build | PASS | `studio-types.log`, `studio-build.log` |
| Browser acceptance and regressions | PASS | `storage-browser.log`: 12 passed; creation (2), Files (2), Search (2), shell (3), themes (2), application security (1) |
| Visual QA: narrow/light/dark/focus | PASS | Inspected 390px light Mapping and dark folder dialogs; wrapped content, visible keyboard focus and no horizontal overflow |
| Python lint/format/types | PASS | `python-lint.log`, `python-format.log`, `python-types.log` |
| Frontend/SDK format | PASS | `studio-format.log`, `sdk-format.log` |
| Generated contracts | PASS | `generated.log`; actual OpenAPI export comparison and schema regeneration |
| Packed SDK consumer | PASS | `consumer.log`: packed ESM imports, declarations, peer resolution, negative public types |
| Alembic/preservation | PASS | Sole head 0032; C1 preservation/downgrade/upgrade and historical migration tests executed in backend selection |
| FastAPI object queries/persistence | PASS | Backend selection includes actual HTTP queries, SQL persistence and rollback |
| Actions/reconciliation | PASS | Actions and security workflow modules executed in `backend.log` |
| Polars ingestion | PASS | Ingestion and PostgreSQL ingestion modules executed in `backend.log` |
| Authorization/tenant isolation/revocation | PASS | Backend security and D authority tests; browser read-only/revocation scenario separately recorded |
| Turtle parsing | PASS | Canonical fixture tests executed in backend selection |
| CSV identities/FKs and RDF consistency | PASS | Canonical fixture tests executed in backend selection |
| Normalized SHACL and negative fixture mutations | PASS | Existing normalized fixture/negative tests executed |
| Raw SHACL conformance | FAIL | Existing strict xfail: raw simple-literal/xsd:string `sh:in` mismatch; fixtures unchanged |
| OWL reasoning/Open Ontologies | NOT RUN | No semantic engine or adapter change; no new compatibility claim |
| Protégé import/export | NOT RUN | No ontology authoring/interchange changes |
| New documents/arbitrary code/new resource families | NOT SUPPORTED | Explicit exclusions; no document model or arbitrary execution added |
| Production capacity/deployment/shared rollout | NOT RUN | Not authorized; local acceptance is not production certification |

Intermediate failures were corrected before final checks: request-only folder fields initially leaked
into a broad text edit and caused an indentation error; new tests initially used an incorrect security
fixture tuple/pagination signature and missing DOM matchers; a browser assertion selected two status
announcements; a browser startup overlapped a rebuild; the creation scenario found that aggregate
launcher URLs lost the destination after closing an editor. The destination fix uses the validated
launch response's current resource location. The sandboxed packed-consumer attempt could not fetch
its pinned React dependency; the bounded-network disposable-cache rerun passed without peer overrides.
`browser-intermediate.log` preserves earlier browser evidence and the corrected destination failure.

## Architectural decisions and next scope

ADR 0057 records registry separation, canonical identity, transaction boundaries, folder revision
checks and exactly scoped upload replay. PostgreSQL remains authoritative; existing object storage
holds bytes. Domain services retain authorization, audit, lineage, version, draft, publication and
execution behavior. No Rust, extra service/database, ontology ownership transfer or execution subsystem.

Recommended next scope: choose a separately authorized C2 search enrichment or resource lifecycle
initiative based on user priority. D adds no Tags, Trash, templates, bulk operations, ownership transfer
or cross-Project moves. Stop after D.

## Files created or modified

- `PLANS.md`
- `apps/studio/app/style.css`
- `apps/studio/components/ui.tsx`
- `apps/studio/features/applications.tsx`
- `apps/studio/features/artifacts.tsx`
- `apps/studio/features/datasets.tsx`
- `apps/studio/features/files/browser.tsx`
- `apps/studio/features/files/creation-forms.tsx`
- `apps/studio/features/files/creation-registry.ts`
- `apps/studio/features/files/creation-task.ts`
- `apps/studio/features/files/creation.tsx`
- `apps/studio/features/files/destination.tsx`
- `apps/studio/features/files/navigation.ts`
- `apps/studio/features/files/upload-reservation.ts`
- `apps/studio/features/governed-processing.tsx`
- `apps/studio/features/mappings.tsx`
- `apps/studio/features/pipelines.tsx`
- `apps/studio/features/projects.tsx`
- `apps/studio/lib/api-schema.ts`
- `apps/studio/lib/openapi.json`
- `apps/studio/tests/creation.test.tsx`
- `apps/studio/tests/e2e/files-creation.spec.ts`
- `apps/studio/tests/e2e/files.spec.ts`
- `apps/studio/tests/files.test.tsx`
- `docs/api/studio.md`
- `docs/architecture/studio-shell.md`
- `docs/decisions/0057-files-creation.md`
- `docs/development/files-creation-d-report.md`
- `packages/typescript-sdk/src/schema.ts`
- `scripts/validate_phase12.py`
- `services/api/src/ontology_platform/applications/service.py`
- `services/api/src/ontology_platform/artifacts/contracts.py`
- `services/api/src/ontology_platform/artifacts/service.py`
- `services/api/src/ontology_platform/datasets/service.py`
- `services/api/src/ontology_platform/projects/contracts.py`
- `services/api/src/ontology_platform/projects/routes.py`
- `services/api/src/ontology_platform/projects/service.py`
- `services/api/tests/test_files_creation.py`

Executed logs and inspected screenshots are additionally recorded under `docs/development/evidence/files-creation-d/`.
