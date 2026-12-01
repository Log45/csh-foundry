"""Actor-private tenant-scoped Studio preferences and stable navigation identities."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0031_studio_personalization"
down_revision = "0030_directory_shares"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "studio_personalization",
        sa.Column("tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id"), primary_key=True),
        sa.Column("principal_id", sa.Text(), primary_key=True),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("preferences", JSONB(), nullable=False),
        sa.Column("favorites", JSONB(), nullable=False),
        sa.Column("recent", JSONB(), nullable=False),
        sa.CheckConstraint("revision >= 0", name="ck_studio_revision"),
        sa.CheckConstraint("jsonb_array_length(favorites) <= 100", name="ck_studio_favorites"),
        sa.CheckConstraint("jsonb_array_length(recent) <= 50", name="ck_studio_recent"),
    )


def downgrade() -> None:
    op.drop_table("studio_personalization")
