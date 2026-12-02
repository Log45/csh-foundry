"""Full Search reads immutable validated schemas; it never reads artifact bytes."""

from typing import Any
from uuid import UUID

from sqlalchemy import exists, func, select
from sqlalchemy.orm import Session
from sqlalchemy.sql import ColumnElement, Select

from ontology_platform.db.models import ArtifactVersion, DatasetVersion, Resource
from ontology_platform.projects.browse import escape
from ontology_platform.security.interfaces import Principal


def eligible_versions(p: Principal) -> Select[tuple[DatasetVersion]]:
    return (
        select(DatasetVersion)
        .join(
            ArtifactVersion,
            (
                (ArtifactVersion.tenant_id == DatasetVersion.tenant_id)
                & (ArtifactVersion.artifact_id == DatasetVersion.artifact_id)
                & (ArtifactVersion.id == DatasetVersion.id)
            ),
        )
        .where(
            DatasetVersion.tenant_id == p.tenant_id,
            DatasetVersion.state == "COMMITTED",
            DatasetVersion.finalized_at.is_not(None),
            ArtifactVersion.state == "COMMITTED",
            ArtifactVersion.committed_at.is_not(None),
            func.jsonb_typeof(DatasetVersion.result["schema"]) == "array",
        )
    )


def current_schema(p: Principal) -> Select[tuple[DatasetVersion]]:
    return (
        eligible_versions(p)
        .where(DatasetVersion.artifact_id == Resource.id)
        .order_by(ArtifactVersion.sequence.desc(), DatasetVersion.id)
        .limit(1)
        .correlate(Resource)
    )


def column_match(p: Principal, term: str) -> ColumnElement[bool]:
    schema = current_schema(p).with_only_columns(DatasetVersion.result["schema"]).scalar_subquery()
    columns = func.jsonb_array_elements(schema).table_valued("value").alias("search_columns")
    return (Resource.resource_type == "DATASET") & exists(
        select(1)
        .select_from(columns)
        .where(columns.c.value.op("->>")("name").ilike("%" + escape(term) + "%", escape="\\"))
    )


def dataset_matches(
    s: Session, p: Principal, keys: list[UUID], term: str
) -> dict[str, dict[str, Any]]:
    if not keys:
        return {}
    # Only page identities already authorized by the resource candidate SQL are hydrated.
    current = current_schema(p).with_only_columns(DatasetVersion.id).scalar_subquery()
    columns = func.jsonb_array_elements(DatasetVersion.result["schema"]).table_valued("value")
    name = columns.c.value.op("->>")("name")
    matches = (
        select(func.jsonb_agg(name))
        .select_from(columns)
        .where(name.ilike("%" + escape(term) + "%", escape="\\"))
        .correlate(DatasetVersion)
        .scalar_subquery()
    )
    rows = s.execute(
        select(DatasetVersion.artifact_id, DatasetVersion.id, matches).where(
            DatasetVersion.tenant_id == p.tenant_id,
            DatasetVersion.artifact_id.in_(keys),
            DatasetVersion.id.in_(select(current).where(Resource.id.in_(keys))),
        )
    )
    result = {}
    for key, version, names in rows:
        names = (names or []) if term else []
        result[str(key)] = {
            "dataset_version_id": version,
            "matched_columns": names[:5],
            "columns_truncated": len(names) > 5,
        }
    return result
