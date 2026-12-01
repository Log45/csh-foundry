# Studio A/B completion report

Phase: shared Studio shell, app library, Home, navigation personalization and Settings (A/B).
Date: 2026-12-01. Baseline revision: `a82a073`; changes are uncommitted in this checkout.
Status: implemented and locally validated within the scoped authorization. No shared deployment,
shared database migration, identity-provider change or production certification was performed.
Next recommended scope: separately approved global search C1. Stop after A/B.

## Functionality and decisions

- Server-owned typed registration for 17 existing built-in capabilities, with permission/context
  requirements, categories, descriptions and launch targets. Resource-oriented apps reuse filtered
  Files; custom application resources are separately listed and use existing builder/publications.
- Home is the initial landing unless an allowlisted saved preference applies. Explicit deep links
  take precedence. Home shows authorized recent resources, favorite resources/apps, and shortcuts
  into existing governed creation flows.
- Compact sidebar provides Home, Files, Applications, unavailable Search, recent apps (default four),
  favorite apps/resources, collapsible sections and User settings. Pin/unpin and named keyboard
  reorder controls persist across sessions/browsers. Ordering is visible within each favorite section.
- PostgreSQL stores tenant/user-private preferences, up to 100 favorites and 50 distinct recent
  identities. Server transactions serialize with governance/revocation; revision checks prevent
  stale preferences/reorder overwrites. Clear and disable-history controls are supported.
- IDs survive resource rename/move. Current titles and authorized paths are resolved at read time;
  inaccessible/archived entries are omitted. A Files direct resolver handles IDs outside the listing
  page. View/Edit preserve existing editors; Run resolves existing immutable custom publications.
- Client scope includes tenant, principal, CSRF and policy revision. Late reads/launches cannot
  cross it. Session refresh clears revoked ontology metadata. Focus, reload, refresh and failed
  launches revalidate. Successful explicit opens are recorded; preference reads and prefetches are not.
- Theme cookie behavior remains available before sign-in; explicit authenticated themes persist
  per tenant. Choices made while preferences load are queued so saved state cannot overwrite them.
- No selected ontology is needed for Home, Files, Applications or Settings. Ontology tools require
  their declared context and schema activation where appropriate. Heavy ontology workspaces load
  dynamically. Existing Files parameters and published runtime URLs remain supported.

[ADR 0055](../decisions/0055-studio-shell-personalization.md) defines scope, transactions, identity,
privacy, theme compatibility, launch modes and migration implications. See the
[architecture](../architecture/studio-shell.md) and [public API](../api/studio.md).

## Migration and compatibility

Verified initial migration head: `0030_directory_shares`. Additive
`0031_studio_personalization` adds only one table; operational resource/ontology schemas are unchanged.
The final migration test downgrades only this new table, verifies existing resource identity/data,
upgrades from 0030 and verifies preservation and default preferences. Tests also run existing
migration/schema-drift checks. New API readiness expects 0031; coordinate code/schema rollout at
an explicitly approved target. Downgrading 0031 deletes private personalization, not business data.
Existing upgrade-to-head test assertions now use `SCHEMA_REVISION` instead of a stale literal.

Generated OpenAPI retains every baseline path and schema unchanged, adding six paths and ten
schemas. TypeScript and React SDK contracts/hooks are regenerated from the actual API.

## Validation environment and results

macOS; Python 3.12 virtual environment; Node 26.13.0 (explicit installed runtime); Next.js 16.4.3;
PostgreSQL 18 in a new `/tmp/csh-studio-ab-pg` cluster on loopback port 55487, with per-test disposable
schemas. Browser tests use the optimized standalone build, two local Studio replicas, a local test
OIDC provider and the disposable database. No shared services are used. Storage is not needed for
these navigation/application-definition checks. The test runner tears down its processes/schemas;
the local PostgreSQL cluster is stopped after validation.

Evidence is in [evidence/studio-shell](evidence/studio-shell/). Counts below are per command and
must not be added as unique totals: the final focused Studio run repeats six tests in the broader
regression selection.

| Check | Result | Executed evidence |
| --- | --- | --- |
| Studio PostgreSQL acceptance | PASS | `test_studio_shell.py`: 9 passed; persistence, bounds, revocation, two authorized tenants, concurrency, existing publication Run, additive migration preservation |
| Backend regression | PASS | `test_studio_shell.py test_studio.py test_files.py test_projects.py test_applications.py test_security_platform.py test_directory_shares.py test_phase1.py test_fixtures.py`: 113 passed, one strict expected failure |
| FastAPI object queries/persistence | PASS | Governed HTTP, rollback, concurrent persistence and Files/resource queries in backend selection |
| Actions and reconciliation | PASS | Operational selection: `test_actions.py test_query_ast.py test_ingestion.py test_ingestion_postgres.py test_security_workflows.py`: 139 passed |
| Polars ingestion | PASS | Same operational selection; canonical ingestion tests executed against disposable PostgreSQL |
| Authorization | PASS | Backend security/revocation/isolation tests and browser application-security/revocation/logout scenarios |
| Turtle parsing | PASS | `test_fixtures.py::test_turtle_parse` in backend regression |
| CSV identity/FK and RDF consistency | PASS | `test_fixtures.py::test_csv_rdf_consistency` in backend regression |
| SHACL normalized baseline and negatives | PASS | Existing RDF 1.1 normalized shapes and nine isolated negative mutations in `test_fixtures.py` |
| Raw pySHACL fixture conformance | FAIL | Existing strict xfail: 45 simple-literal/xsd:string `sh:in` mismatches; canonical fixtures unchanged. Expected failure is not raw conformance success. |
| Studio unit/component tests | PASS | 142 passed across 19 files; includes session/policy metadata clearing and launch/read races |
| SDK tests | PASS | 64 passed across three files |
| SDK build and typecheck | PASS | Root `npm run build` and `npm run typecheck` |
| Studio typecheck and production build | PASS | Optimized `npm run build --prefix apps/studio`, including TypeScript checking; standalone build used by browser suite |
| Browser acceptance | PASS | 8 passed: Studio shell (3), Files (2), theme (2), application security (1); routing/history, independent-browser persistence, keyboard reorder, narrow/dark layout, move/rename/archive, revocation, tenant switching, logout |
| Python lint/format/types | PASS | Ruff check, Ruff format check (350 files), mypy (177 source files) |
| Frontend/SDK formatting | PASS | Root and Studio `npm run format:check` |
| Generated contracts | PASS | Actual API export comparison, Studio generated schema comparison, `npm run check:generated`, and baseline path/schema shape comparison |
| Packed SDK consumer | PASS | `npm run test:consumer`: ESM imports, declarations, peer resolution and negative public types in an isolated consumer |
| Diff whitespace | PASS | `git diff --check` |
| OWL reasoning / Open Ontologies adapter | NOT RUN | No adapter or ontology integration changes; this shell validation does not certify the semantic engine |
| Protégé import/export | NOT RUN | No interchange or ontology authoring integration changes in A/B |
| Full storage/scale/directory browser profiles and owner-runtime matrix | NOT RUN | Unrelated profiles were not executed; their navigation helpers/head assertions were updated for the shared catalog/current migration |
| Deployment / production certification | NOT RUN | Explicitly outside authorization |

Reproduce the backend suites with `TEST_DATABASE_URL` set explicitly to a disposable database and
`.venv/bin/pytest` followed by the selections in the table. Browser reproduction uses
`scripts/test_studio.py studio-shell.spec.ts files.spec.ts theme.spec.ts application-security.spec.ts`
with disposable `TEST_DATABASE_URL`, unique local ports and `STUDIO_E2E_DURABLE=true`; select Node
>=22 and a writable `UV_CACHE_DIR`. Build SDKs and Studio first. Do not point this procedure at shared
services. The first local sandbox attempts could not create PostgreSQL shared memory/connect to
loopback; approved disposable execution supplied those capabilities. The initial default Node was
16, so all reported Node checks used the installed 26.13.0 runtime.

Intermediate failures were corrected and rerun: the initial role fixture assumed mutable roles;
roles are immutable and tests now grant an existing separate role. A browser heading selector was
ambiguous. Persistent themes required explicit test setup, then exposed a real reload-time theme
race; the queued choice fix passed the final browser run. Tenant switching now hides the old
workspace immediately while resolving the next session, and session refresh clears metadata when
permissions change. A narrow-layout screenshot exposed a
legacy pagination selector hiding single-favorite unpin controls; it now targets only direct sidebar
pagination rows. Isolated SDK packaging initially hit sandbox cache/network restrictions; the final
run used a disposable npm cache and bounded dependency fetching, and passed.

## Known limitations

- Search remains visibly deferred to C1. No new resource lifecycle, app installation, code hosting,
  new app families, global user profile or identity-provider administration is implemented.
- Metadata revocation is rechecked at navigation, focus, refresh/reload and launch boundaries;
  there is no server push to erase already displayed content at the instant a separate actor revokes.
- All authenticated personalization, including theme, is tenant-scoped. The public browser theme
  cookie is a pre-authentication fallback; a saved tenant theme applies after authenticated loading.
- Applications shows a bounded preview of 12 custom resources and links to paginated Files. A custom
  draft's Run action reports unavailable until a valid authorized publication exists. Run does not
  create an alternate pipeline/function/automation execution API.
- Tenant governance locking deliberately favors correct revocation/transaction ordering over
  high-concurrency preference throughput; no capacity or production certification is claimed.
- Raw pySHACL compatibility remains the documented preexisting expected failure. Normalized
  SHACL passing does not certify raw fixture conformance or OWL reasoning.

## Files created or modified

The following source/documentation files comprise this change. Evidence files are listed separately
under `docs/development/evidence/studio-shell/` and contain the executed outputs.
- `PLANS.md`
- `README.md`
- `apps/studio/app/style.css`
- `apps/studio/components/theme-toggle.tsx`
- `apps/studio/components/workspace.tsx`
- `apps/studio/features/application-runtime.tsx`
- `apps/studio/features/files/browser.tsx`
- `apps/studio/features/files/resource-opener.tsx`
- `apps/studio/features/studio/state.tsx`
- `apps/studio/features/studio/views.tsx`
- `apps/studio/lib/api-schema.ts`
- `apps/studio/lib/openapi.json`
- `apps/studio/tests/e2e/directory-sharing.spec.ts`
- `apps/studio/tests/e2e/governed-processing.spec.ts`
- `apps/studio/tests/e2e/login.ts`
- `apps/studio/tests/e2e/maximum.spec.ts`
- `apps/studio/tests/e2e/personal-tenant.spec.ts`
- `apps/studio/tests/e2e/pipeline-dag.spec.ts`
- `apps/studio/tests/e2e/studio-shell.spec.ts`
- `apps/studio/tests/e2e/theme.spec.ts`
- `apps/studio/tests/e2e/workflow.spec.ts`
- `apps/studio/tests/e2e/zz-applications.spec.ts`
- `apps/studio/tests/files.test.tsx`
- `apps/studio/tests/studio.test.tsx`
- `apps/studio/tests/workspace-consistency.test.tsx`
- `docs/api/README.md`
- `docs/api/studio.md`
- `docs/architecture/studio-shell.md`
- `docs/decisions/0055-studio-shell-personalization.md`
- `docs/development/studio-shell-report.md`
- `packages/react-sdk/src/hooks.ts`
- `packages/typescript-sdk/README.md`
- `packages/typescript-sdk/src/endpoints.ts`
- `packages/typescript-sdk/src/schema.ts`
- `scripts/generate_platform_sdk.py`
- `services/api/migrations/versions/0031_studio_personalization.py`
- `services/api/src/ontology_platform/db/governance.py`
- `services/api/src/ontology_platform/db/models.py`
- `services/api/src/ontology_platform/main.py`
- `services/api/src/ontology_platform/studio/__init__.py`
- `services/api/src/ontology_platform/studio/catalog.py`
- `services/api/src/ontology_platform/studio/contracts.py`
- `services/api/src/ontology_platform/studio/routes.py`
- `services/api/src/ontology_platform/studio/service.py`
- `services/api/tests/test_applications.py`
- `services/api/tests/test_mappings.py`
- `services/api/tests/test_media_functions_automations.py`
- `services/api/tests/test_owner_runtime_postgres.py`
- `services/api/tests/test_pipeline_graphs.py`
- `services/api/tests/test_studio_shell.py`
