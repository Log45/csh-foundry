"""Live resource full-text search; no extension, projection, or data rewrite."""

from alembic import op

revision = "0032_global_search"
down_revision = "0031_studio_personalization"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "CREATE INDEX ix_resource_search ON platform_resources USING gin "
        "(to_tsvector('simple'::regconfig, name || ' ' || description)) WHERE state = 'ACTIVE'"
    )


def downgrade() -> None:
    op.drop_index("ix_resource_search", table_name="platform_resources")
