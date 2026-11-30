# Studio light and dark themes — November 30, 2026

PHASE: user-approved top-of-page theme toggle and Files palette alignment.
COMMIT / REVISION: working tree based on `13b351fc2861c869f4e62237ec45fa46cfc447b5`; no commit made.
ENVIRONMENT: macOS ARM64, uv Python 3.12, Node 25.9, Chromium; production standalone Studio,
disposable PostgreSQL/OIDC browser fixtures. `fixtures/VALIDATION.md` was consulted.

## Functionality and decisions

A small light/dark switch sits in the top-right toolbar, including before sign-in. It is a native
keyboard-operable button with switch semantics and an announced checked state. Studio initially
follows the operating-system preference. Explicit choices override that preference and are saved
for one year in the public, same-site `foundry-theme` display cookie. The server validates that
cookie and renders the selected theme on the HTML element before hydration. Invalid values fall
back to the system preference. Cookie-blocked browsers still switch the current page.

Files now inherits Studio's existing CSS palette for its surface, text, breadcrumbs, table headers,
selection/hover, filters, inspector, controls and focus indicators. Its forced light color-scheme,
hardcoded light colors and local palette overrides were removed. Brand variants use the same root
theme. The toolbar remains visible on narrow layouts, and theme changes preserve Files selection.
No authentication state is stored in the preference, and localStorage remains unused.

Browser-scoped appearance belongs in a display cookie rather than operational PostgreSQL metadata.
This keeps an immediate, server-rendered choice without an API, extra service or schema change.
The choice applies across accounts/tenants in the same browser. There is no account-synced preference
or System-reset option in this two-mode toggle. Clearing the preference cookie restores system mode.

## Files created or modified

- `apps/studio/components/theme-toggle.tsx`: switch, system preference and public-cookie persistence.
- `apps/studio/app/layout.tsx`: server-side cookie allowlist, root theme and top toolbar.
- `apps/studio/app/style.css`: explicit/system palettes, theme-aware brand and Files styles, toolbar.
- `apps/studio/tests/theme-toggle.test.tsx`: four unit tests for preference, persistence and blocked cookies.
- `apps/studio/tests/e2e/theme.spec.ts`: authenticated Files theme/reload/keyboard/narrow-layout and
  unauthenticated invalid-cookie/system-mode tests.
- `PLANS.md`: scoped approval; this report and `evidence/studio-theme/*.png`: executed evidence.

Database migrations: **none**. API/contracts and the schema-0029 demo API build are unchanged.

## Executed checks

Commands ran from the repository root with `PATH=/opt/homebrew/bin:$PATH` and
`UV_CACHE_DIR=/tmp/csh-uv-cache` where applicable.

| Check | Result | Evidence |
| --- | --- | --- |
| Studio unit/regression tests | PASS | `npm --prefix apps/studio test`: 133 passed across 18 files |
| TypeScript | PASS | `npm --prefix apps/studio run typecheck` |
| Formatting | PASS | `npm --prefix apps/studio run format:check` |
| Production build | PASS | `npm --prefix apps/studio run build` |
| Browser theme + Files regression | PASS | Four cases via the disposable production-standalone/OIDC/PostgreSQL harness |
| Visual review | PASS | Light/dark Files screenshots at 1440 px and dark Files at 768 px; readable controls, details, focus and matching palettes |
| Keyboard and preference | PASS | Space/Enter toggle; saved choices survive reload and override opposite OS preference; no browser page errors |
| Server-rendered preference | PASS | Browser test verifies explicit root `data-theme` in the HTML response for both modes |
| Invalid/blocked preference storage | PASS | Invalid cookie uses system mode; blocked-cookie unit test keeps the current-page switch usable |
| Turtle parsing | PASS | `uv run --no-sync pytest services/api/tests/test_fixtures.py -q --tb=short` |
| CSV keys/FKs and RDF consistency | PASS | Same fixture suite: 12 passed, one expected failure |
| SHACL conformance | PASS | Normalized baseline and negative fixture cases in the fixture suite |
| Raw pySHACL compatibility | FAIL (expected) | Existing strict XFAIL for the known simple-literal/xsd:string mismatch; fixtures unchanged |
| OWL reasoning | NOT RUN | No semantic-engine changes in this appearance task |
| PostgreSQL integration | PASS | Real disposable database behind the browser navigation/create/move/share/conflict/archive scenarios |
| FastAPI object queries | NOT RUN | No object query changes; Files browsing exercised by browser regression |
| Actions and reconciliation | NOT RUN | No action/reconciliation changes |
| Polars ingestion | NOT RUN | No parser or ingestion changes |
| Authorization | PASS | Existing Studio security regression tests; browser sign-in/access flow; preference is display-only |
| Protégé import/export | NOT RUN | No ontology-authoring changes |
| Git whitespace | PASS | `git diff --check` |
| Running Studio container refresh | PASS | Only Studio recreated; API, PostgreSQL, MinIO, Keycloak and TLS ingress retained their existing container IDs |
| Live preference rendering | PASS | Live HTML includes the selected root theme for both light/dark cookies; Studio and API readiness HTTP 200 |
| Live anonymous browser smoke | PASS | One Playwright case verified the deployed toggle and reload persistence using a fresh anonymous browser context |

Browser command:

```sh
PATH=/opt/homebrew/bin:$PATH \
TEST_DATABASE_URL=postgresql+psycopg://log@127.0.0.1:55439/files_test \
UV_CACHE_DIR=/tmp/csh-uv-cache \
STUDIO_E2E_DURABLE=true STUDIO_E2E_PORT=3149 STUDIO_E2E_REPLICA_PORT=3150 \
STUDIO_E2E_API_PORT=8149 STUDIO_E2E_DIRECTORY=/tmp/csh-theme-e2e \
uv run --no-sync python scripts/test_studio.py tests/e2e/theme.spec.ts tests/e2e/files.spec.ts
```

The Files upload branch was not run in this theme-only browser invocation because its disposable
artifact backend was disabled. The prior Files release report records real storage acceptance.
No live data records were created or modified for these checks.

## Limitations and next scope

No unexpected validation failures. The existing raw-pySHACL expected failure remains unrelated to
the theme change. Visual review covers the Studio/Files surfaces touched here, not a manual audit
of every specialized editor or external embedded application. Preference is browser-specific;
privacy settings that block cookies limit persistence to the current page.

Recommended next work, only if separately approved: account-synced appearance preferences or a
System option. This scoped theme task does not advance another roadmap phase or production certification.


## Running Studio refresh

The existing user-authorized local Studio demo was rebuilt and refreshed with only the `studio`
Compose target. The schema-0029-compatible API build from the prior Files rollout was left running.
No API restart, live schema change, migration, or user/demo data mutation was performed.

```sh
docker compose --env-file .env -p csh-foundry \
  -f infrastructure/compose.yaml -f artifacts/files-demo/compose.override.json \
  --profile studio build studio

docker compose --env-file .env -p csh-foundry \
  -f infrastructure/compose.yaml -f artifacts/files-demo/compose.override.json \
  --profile studio up -d --no-deps --no-build studio
```

Studio container: `f8200a98e9a1`. Image:
`sha256:5cc3ef00459d4cf4aea933f83ced72472be5c0fee3efc3c7897f46833d6c4e39`.
The temporary PostgreSQL test cluster was stopped after browser validation.
