"""FAMILY: health metrics table (sleep, steps, exercise and more)

Health Connect data that has no column in Vitals. See
app/family/metric_models.py.

Revision ID: b8e4f2a6c913
Revises: a7c3d9e1b5f2
Create Date: 2026-12-04 19:00:00
"""

import sqlalchemy as sa
from alembic import op

revision = "b8e4f2a6c913"
down_revision = "a7c3d9e1b5f2"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "family_health_metrics",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "patient_id",
            sa.Integer(),
            sa.ForeignKey("patients.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(length=40), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("start_time", sa.DateTime(), nullable=False),
        sa.Column("end_time", sa.DateTime(), nullable=True),
        sa.Column("value", sa.Float(), nullable=False),
        sa.Column("unit", sa.String(length=20), nullable=False),
        sa.Column("details", sa.JSON(), nullable=True),
        sa.Column("source", sa.String(length=40), nullable=False),
        sa.Column("device", sa.String(length=200), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint(
            "patient_id", "kind", "start_time", name="uq_family_health_metrics_reading"
        ),
    )
    op.create_index(
        "ix_family_health_metrics_patient_kind_day",
        "family_health_metrics",
        ["patient_id", "kind", "day"],
    )
    op.create_index(
        "ix_family_health_metrics_patient_id", "family_health_metrics", ["patient_id"]
    )


def downgrade():
    op.drop_index("ix_family_health_metrics_patient_id", table_name="family_health_metrics")
    op.drop_index(
        "ix_family_health_metrics_patient_kind_day", table_name="family_health_metrics"
    )
    op.drop_table("family_health_metrics")
