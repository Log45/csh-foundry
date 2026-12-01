"""Reproducible local C1 query-plan experiment on disposable PostgreSQL only."""

import json
import os
from pathlib import Path
from statistics import median
from time import perf_counter
from uuid import uuid4

import pytest
from ontology_platform.db.models import Project, ProjectMember, Resource
from ontology_platform.projects.service import ProjectService
from ontology_platform.studio.search import SearchQuery, search
from ontology_platform.studio.service import StudioService
from sqlalchemy import event, insert, text
from test_phase1 import database, world  # noqa: F401
from test_projects import project

pytestmark = pytest.mark.integration


def test_representative_search_plans(world):  # noqa: F811
    w = world
    svc = StudioService(w.sessions, w.registry.authorizer)
    p = project(ProjectService(w.sessions, w.registry.authorizer), w.actor)
    hidden = uuid4()
    with w.sessions.begin() as s:
        s.execute(
            insert(Project),
            [
                {
                    "tenant_id": w.actor.tenant_id,
                    "id": hidden,
                    "name": "Private",
                    "created_by": "other",
                    "updated_by": "other",
                }
            ],
        )
        s.execute(
            insert(ProjectMember),
            [
                {
                    "tenant_id": w.actor.tenant_id,
                    "project_id": hidden,
                    "principal_id": "other",
                    "role": "owner",
                }
            ],
        )
        s.execute(
            insert(Resource),
            [
                {
                    "tenant_id": w.actor.tenant_id,
                    "id": uuid4(),
                    "project_id": p.id if i % 2 else hidden,
                    "name": f"Motor {i:05}",
                    "description": "rare turbine" if i % 100 == 1 else "ordinary equipment",
                    "resource_type": "APPLICATION",
                    "created_by": w.actor.principal_id,
                    "updated_by": w.actor.principal_id,
                }
                for i in range(10000)
            ],
        )
        s.execute(text("ANALYZE platform_resources"))
    with w.engine.begin() as c:
        c.execute(text("DROP INDEX ix_resource_search"))
    evidence = {"resources": 10000, "visible_resources": 5000, "projects": 2, "runs": {}}
    statements = []

    def capture(conn, cursor, statement, parameters, context, executemany):
        if "UNION ALL" in statement and "ORDER BY" in statement:
            statements.append((statement, parameters))

    event.listen(w.engine, "before_cursor_execute", capture)
    try:
        for indexed in (False, True):
            if indexed:
                with w.engine.begin() as c:
                    c.execute(
                        text(
                            "CREATE INDEX ix_resource_search ON platform_resources USING gin "
                            "(to_tsvector('simple'::regconfig, name || ' ' || description)) "
                            "WHERE state = 'ACTIVE'"
                        )
                    )
                    c.execute(text("ANALYZE platform_resources"))
            for case, query in {
                "title": SearchQuery(q="Motor 099", mode="quick", limit=12),
                "description": SearchQuery(q="turbine"),
                "common": SearchQuery(q="Motor"),
                "empty": SearchQuery(),
                "punctuation": SearchQuery(q="%_", mode="quick", limit=12),
            }.items():
                times = []
                for _ in range(5):
                    start = perf_counter()
                    result = search(svc, w.actor, query)
                    times.append(round((perf_counter() - start) * 1000, 3))
                sql, params = statements[-1]
                with w.engine.connect() as c:
                    plan = c.exec_driver_sql(
                        "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + sql, params
                    ).scalar()
                evidence["runs"][f"{'indexed' if indexed else 'baseline'}_{case}"] = {
                    "median_ms": median(times),
                    "max_ms": max(times),
                    "samples_ms": times,
                    "returned": len(result.results),
                    "plan": plan,
                }
    finally:
        event.remove(w.engine, "before_cursor_execute", capture)
    destination = os.environ.get("SEARCH_PERFORMANCE_EVIDENCE")
    if destination:
        Path(destination).write_text(json.dumps(evidence, indent=2) + "\n")
    print(
        json.dumps(
            {
                k: {x: v[x] for x in ("median_ms", "max_ms", "returned")}
                for k, v in evidence["runs"].items()
            },
            indent=2,
        )
    )
