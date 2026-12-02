"""Local C2 measurement; synthetic populations are not a production capacity claim."""

import json
import os
from pathlib import Path
from statistics import median
from time import perf_counter

import pytest
from ontology_platform.db.models import Object
from ontology_platform.security.query import QueryGrant
from ontology_platform.studio.search import SearchQuery, search
from ontology_platform.studio.service import StudioService
from sqlalchemy import event, insert, text
from test_artifacts import store  # noqa: F401
from test_datasets import commit, dataset, initiate, make_service
from test_phase1 import active, database, world  # noqa: F401

pytestmark = pytest.mark.integration


def test_canonical_schema_and_authorized_object_plans(world, store):  # noqa: F811
    w = world
    active(w)
    ds = make_service(w, store)
    total_bytes = 0
    for i in range(40):
        item = dataset(ds, w.actor)
        names = [f"column{j}" for j in range(19)] + [
            "rareSensor" if i % 10 == 0 else "ordinarySensor"
        ]
        data = (
            ",".join(names) + "\n" + (",".join(str(j) for j in range(20)) + "\n") * 1000
        ).encode()
        total_bytes += len(data)
        commit(ds, w.actor, item.id, data)
        initiate(ds, w.actor, item.id, b"pendingSensor\n1\n")
        commit(ds, w.actor, item.id, b"bad,bad\n1,2\n")
    with w.sessions.begin() as s:
        for kind, primary, label in (
            ("Factory", "factoryId", "factoryName"),
            ("Machine", "machineId", "machineName"),
            ("Employee", "employeeId", "employeeName"),
        ):
            rows = []
            for i in range(6000):
                props = {
                    primary: f"ID-{i:05}",
                    label: f"{'rare turbine' if i % 99 == 0 else 'ordinary motor'} {i}",
                }
                props.update(
                    {"location": "North" if i % 2 else "South"}
                    if kind == "Factory"
                    else {"operationalStatus": "RUNNING", "temperatureCelsius": "20.0"}
                    if kind == "Machine"
                    else {"department": "Ops"}
                )
                rows.append(
                    {
                        "tenant_id": w.actor.tenant_id,
                        "ontology_id": w.definition.id,
                        "schema_version": w.definition.version,
                        "object_type_id": kind,
                        "object_id": f"ID-{i:05}",
                        "properties": props,
                    }
                )
            s.execute(insert(Object), rows)
        for table in ("objects", "platform_resources", "dataset_versions", "artifact_versions"):
            s.execute(text(f"ANALYZE {table}"))

    class Restricted:
        def require(self, principal, operation, resource):
            w.registry.authorizer.require(principal, operation, resource)

        def query_grant(self, principal, ontology_id, object_type):
            return QueryGrant(
                revision="measure-1",
                visible_properties=("factoryId", "factoryName"),
                filter={"property": "location", "operator": "eq", "value": "North"},
            )

    all_svc = StudioService(w.sessions, w.registry.authorizer)
    restricted = StudioService(w.sessions, Restricted())
    captured = []

    def capture(conn, cursor, statement, parameters, context, executemany):
        if ("reference_rank" in statement and "ORDER BY" in statement) or (
            "SELECT objects.object_id" in statement and "ILIKE" in statement
        ):
            captured.append((statement, parameters))

    evidence = {
        "datasets": 40,
        "versions": 120,
        "columns_per_schema": 20,
        "rows_per_dataset": 1000,
        "committed_dataset_source_bytes": total_bytes,
        "objects": 18000,
        "types": 3,
        "object_rows_visible_in_narrowed_type": 3000,
        "population": (
            "Real dataset upload/validation lifecycle; synthetic SQL object load "
            "using canonical active types. Canonical materialization is tested separately."
        ),
        "runs": {},
    }
    event.listen(w.engine, "before_cursor_execute", capture)
    try:
        for name, svc, request in (
            ("dataset_selective", all_svc, SearchQuery(q="rareSensor", resource_type="DATASET")),
            ("dataset_common", all_svc, SearchQuery(q="column", resource_type="DATASET")),
            (
                "object_selective_restricted",
                restricted,
                SearchQuery(
                    kind="object",
                    ontology_id=w.definition.id,
                    object_type_id="Factory",
                    q="turbine",
                ),
            ),
            (
                "object_common_restricted",
                restricted,
                SearchQuery(
                    kind="object", ontology_id=w.definition.id, object_type_id="Factory", q="motor"
                ),
            ),
            (
                "object_identity_restricted",
                restricted,
                SearchQuery(
                    kind="object",
                    ontology_id=w.definition.id,
                    object_type_id="Factory",
                    q="ID-00001",
                ),
            ),
            (
                "object_offset_ceiling",
                restricted,
                SearchQuery(
                    kind="object",
                    ontology_id=w.definition.id,
                    object_type_id="Factory",
                    q="motor",
                    offset=1000,
                ),
            ),
        ):
            samples = []
            for _ in range(5):
                start = perf_counter()
                result = search(svc, w.actor, request)
                samples.append(round(1000 * (perf_counter() - start), 3))
            sql, parameters = captured[-1]
            with w.engine.connect() as c:
                plan = c.exec_driver_sql(
                    "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + sql, parameters
                ).scalar()
            evidence["runs"][name] = {
                "median_ms": median(samples),
                "max_ms": max(samples),
                "samples_ms": samples,
                "returned": len(result.results),
                "has_more": result.has_more,
                "next_offset": result.next_offset,
                "plan": plan,
            }
    finally:
        event.remove(w.engine, "before_cursor_execute", capture)
    destination = os.environ.get("SEARCH_C2_PERFORMANCE_EVIDENCE")
    if destination:
        Path(destination).write_text(json.dumps(evidence, indent=2) + "\n")
    print(
        json.dumps(
            {
                name: {key: run[key] for key in ("median_ms", "max_ms", "returned")}
                for name, run in evidence["runs"].items()
            },
            indent=2,
        )
    )
