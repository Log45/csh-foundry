# Files local demo rebuild — November 30, 2026

The user authorized rebuilding the running Studio to demonstrate Files. Studio was rebuilt from
the current working tree and is serving at `http://127.0.0.1:3000/?workspace=files`.
The new listing also needs the additive Files API endpoint.

## Schema compatibility and runtime source

The live local PostgreSQL database is at `0029_personal_tenants`. The full current API source expects
`0030_directory_shares`, an existing forward-only directory-sharing migration unrelated to Files.
The first full-current API restart exposed this mismatch through readiness HTTP 503. The database
was not migrated. A schema-compatible API was restored, then the Files-only adapter was activated
on that base after validation.

The demo API image uses API source from commit
`9ef6ebdfc17884f845680a33971ede5b492403c2` (the last source before migration 0030), with the current
Files `projects/browse.py`, `projects/contracts.py`, and `projects/routes.py` overlaid. Project
services are identical between that base and the implementation base, and their data tables are
unchanged by migration 0030. The copied Files files were SHA-256 compared with the live container
and match the working tree. This is an explicit local demo compatibility build, not a deployment
of all current post-0029 API changes. Directory-sharing features requiring 0030 remain undeployed.
Canonical repository source and its migration expectations are unchanged.

The compatible build uses the current API image's locked Python runtime/dependencies, replaces the
API source tree with the recorded schema-0029 source, and retains its original non-root user and
startup command. No schema version check was bypassed, no application permissions were changed,
and no migrations or user/demo records were applied to the live database.

## Running images and checks

| Check | Result | Evidence |
| --- | --- | --- |
| Studio image | PASS | `csh-foundry-studio:latest`, image `46a1c0c86991cdd97d8c79682a03cae4885d04b95e5449696b4ca609aeb5143d`, container `92c265b3b326` |
| API image | PASS | `csh-foundry-api:files-schema29-demo`, image `49afaf9e7a243d1f12c8138cd90f4c2a27e7ed571339a3c163a6df4d39d48ac7`, container `cb94982c2fc9` |
| Studio production image build | PASS | Docker build completed, including TypeScript and optimized Next build |
| Files and Projects against schema 0029 | PASS | 15 integration tests using the compatible source and disposable schema-0029 databases |
| API readiness | PASS | `http://127.0.0.1:8000/health/ready` HTTP 200 |
| Studio readiness | PASS | `http://127.0.0.1:3000/health/ready` HTTP 200 |
| Live Files contract | PASS | Running OpenAPI includes `GET /api/v1/files/browse` |
| Live Studio bundle/page | PASS | Compiled JavaScript contains Files browser; Files page served successfully |
| Files adapter source identity | PASS | All three Files API files match the working tree hashes |
| Live schema / API expectation | PASS | Both are `0029_personal_tenants` |
| Existing dependency containers | PASS | PostgreSQL, MinIO, Keycloak and TLS ingress retained their original IDs and remain running |
| Live schema migration | NOT RUN | Not required by the Files-only compatible build |
| Authenticated live user browse | NOT RUN | No user credentials/session were accessed; authenticated acceptance remains covered by the implementation's isolated browser tests |

## Local artifacts and repeat commands

The ignored directory `artifacts/files-demo/schema29-context/` retains the exact compatible source
and Dockerfile. `artifacts/files-demo/compose.override.json` selects that image and build context.
Use this override to keep future local demo rebuilds compatible with the unchanged database:

```sh
docker compose --env-file .env -p csh-foundry \
  -f infrastructure/compose.yaml \
  -f artifacts/files-demo/compose.override.json \
  --profile studio build api studio

docker compose --env-file .env -p csh-foundry \
  -f infrastructure/compose.yaml \
  -f artifacts/files-demo/compose.override.json \
  --profile studio up -d --no-deps --no-build api studio
```

The compatibility Dockerfile uses `csh-foundry-api:development` for the already-built locked
runtime, so retain that local image while rebuilding this demo. A full-current API rollout must
address migration 0030 separately; running the base Compose file without this override selects
that full-current image and would again require schema 0030.

The compatible test command set `PYTHONPATH` to the retained source and used a temporary pytest
plugin to constrain the existing disposable schema fixture to migration 0029:

```sh
PYTHONPATH=/tmp:/tmp/csh-api-schema29-rollback/services/api/src:$PWD/services/api/tests \
TEST_DATABASE_URL=postgresql+psycopg://log@127.0.0.1:55439/files_test \
UV_CACHE_DIR=/tmp/csh-uv-cache \
uv run --no-sync pytest -p csh_schema29_plugin \
  services/api/tests/test_files.py services/api/tests/test_projects.py -q --tb=short
```

A private custom-format backup was also created at
`artifacts/backups/files-demo-pre-0030.dump` (33,285,775 bytes; archive index verified).
SHA-256: `fa0879b25a7b2bd9f2d982e15ff038ef045c04036ebcf1a044d5d804e5cdfe8a`.
It was restored into a temporary isolated database and migration 0029 → 0030 was rehearsed there;
existing shares were preserved. That rehearsal database was removed and the temporary PostgreSQL
cluster stopped. This rehearsal did not authorize or apply a live migration.
