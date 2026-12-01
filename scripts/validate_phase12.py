"""Disposable PostgreSQL schemas and real MinIO; never migrate shared developer data.

Only the generated Compose project and its private volume are removed. Reuse cached digest
images when upstream registries are unavailable. --browser also runs Studio browser workflows.
"""

import argparse
import json
import os
import secrets
import socket
import subprocess
import tempfile
from pathlib import Path
from uuid import uuid4

from ontology_platform.config import get_settings

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("--browser", action="store_true")
parser.add_argument("--full", action="store_true")
parser.add_argument(
    "--test-file", action="append", default=[], help="Additional scoped storage acceptance tests"
)
parser.add_argument("--datasets", action="store_true", help="Include dataset storage regression")
parser.add_argument(
    "--browser-spec", action="append", help="Run selected Playwright specs with --browser"
)
args = parser.parse_args()
if args.browser_spec and not args.browser:
    parser.error("--browser-spec requires --browser")
project = "phase12-" + uuid4().hex[:12]
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
env = os.environ | {
    "POSTGRES_PASSWORD": secrets.token_urlsafe(
        24
    ),  # Compose interpolation only; no postgres service.
    "MINIO_ROOT_USER": "bootstrap-" + secrets.token_hex(8),
    "MINIO_ROOT_PASSWORD": "-" + secrets.token_urlsafe(32),
    "MINIO_APP_USER": "artifact-" + secrets.token_hex(8),
    "MINIO_APP_PASSWORD": "-" + secrets.token_urlsafe(32),
    "FOUNDRY_ARTIFACT_BACKEND": "s3",
    "FOUNDRY_ARTIFACT_ENDPOINT": f"http://127.0.0.1:{port}",
    "FOUNDRY_ARTIFACT_DEVELOPMENT_HTTP": "true",
}
env["FOUNDRY_ARTIFACT_ACCESS_KEY"] = env["MINIO_APP_USER"]
env["FOUNDRY_ARTIFACT_SECRET_KEY"] = env["MINIO_APP_PASSWORD"]
env["TEST_DATABASE_URL"] = (
    os.environ.get("TEST_DATABASE_URL") or get_settings().database_url.get_secret_value()
)
env["OPEN_ONTOLOGIES_BIN"] = str(root / ".external/open-ontologies")
with tempfile.TemporaryDirectory(prefix="foundry-phase12-") as directory:
    override = Path(directory) / "compose.json"
    override.write_text(json.dumps({"services": {"minio": {"ports": [f"127.0.0.1:{port}:9000"]}}}))
    compose = [
        "docker",
        "compose",
        "--env-file",
        "/dev/null",
        "-p",
        project,
        "-f",
        str(root / "infrastructure/compose.yaml"),
        "-f",
        str(override),
        "--profile",
        "minio",
    ]

    def run(*cmd: str) -> None:
        subprocess.run(list(cmd), cwd=root, env=env, check=True)

    try:
        disabled = subprocess.run(
            compose[:-2] + ["config", "--services"],
            cwd=root,
            env=env,
            capture_output=True,
            text=True,
            check=True,
        )
        assert disabled.stdout.splitlines() == ["postgres"]
        print("PASS disabled Compose profile requires no MinIO services", flush=True)
        run(*compose, "up", "-d", "--pull", "never", "--wait", "minio")
        run(*compose, "run", "--rm", "--no-deps", "minio-init")
        run(*compose, "run", "--rm", "--no-deps", "minio-init")
        # Sentinel verifies persistence and repeatable initialization, without shared buckets.
        import hashlib
        import io

        from ontology_platform.artifacts.config import StorageSettings
        from ontology_platform.artifacts.s3 import S3ArtifactStore
        from ontology_platform.artifacts.storage import ObjectKey

        settings = StorageSettings(
            _env_file=None,
            backend="s3",
            endpoint=env["FOUNDRY_ARTIFACT_ENDPOINT"],
            development_http=True,
            access_key=env["MINIO_APP_USER"],
            secret_key=env["MINIO_APP_PASSWORD"],
        )
        store = S3ArtifactStore(settings)
        key = ObjectKey(uuid4(), uuid4(), uuid4())
        checksum = hashlib.sha256(b"persistent").hexdigest()
        store.put(key, io.BytesIO(b"persistent"), 10, checksum)
        run(*compose, "restart", "minio")
        run(*compose, "up", "-d", "--pull", "never", "--wait", "minio")
        run(*compose, "run", "--rm", "--no-deps", "minio-init")
        store.verify(key, 10, checksum)
        print("PASS MinIO initialization repeated and bytes retained after restart", flush=True)
        if args.full:
            run("uv", "run", "python", "scripts/validate_phase11.py")
        else:
            run(
                "uv",
                "run",
                "pytest",
                "services/api/tests/test_artifacts.py",
                *(["services/api/tests/test_datasets.py"] if args.datasets else []),
                *args.test_file,
                "-ra",
                "--tb=short",
            )
        if args.browser:
            run(
                "uv",
                "run",
                "python",
                "scripts/test_studio.py",
                *(args.browser_spec or []),
            )
    finally:
        subprocess.run(
            compose + ["down", "--volumes", "--remove-orphans"], cwd=root, env=env, check=True
        )
