"""FAMILY: dose log and missed-dose caregiver alerts

See app/family/dose_models.py.

Revision ID: d9a2c4e6f818
Revises: 67b3cb515f3b
Create Date: 2026-12-11 16:00:00
"""

import sqlalchemy as sa
from alembic import op

revision = "d9a2c4e6f818"
down_revision = "67b3cb515f3b"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "family_dose_logs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "medication_id",
            sa.Integer(),
            sa.ForeignKey("medications.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "patient_id",
            sa.Integer(),
            sa.ForeignKey("patients.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("scheduled_date", sa.Date(), nullable=False),
        sa.Column("scheduled_time", sa.String(length=5), nullable=False),
        sa.Column("status", sa.String(length=10), nullable=False),
        sa.Column(
            "recorded_by_user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("recorded_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint(
            "medication_id",
            "scheduled_date",
            "scheduled_time",
            name="uq_family_dose_logs_slot",
        ),
    )
    op.create_index(
        "ix_family_dose_logs_patient_id", "family_dose_logs", ["patient_id"]
    )
    op.create_table(
        "family_caregiver_alerts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "patient_id",
            sa.Integer(),
            sa.ForeignKey("patients.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("grace_minutes", sa.Integer(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint(
            "patient_id", "user_id", name="uq_family_caregiver_alerts"
        ),
    )
    op.create_index(
        "ix_family_caregiver_alerts_patient_id",
        "family_caregiver_alerts",
        ["patient_id"],
    )


def downgrade():
    op.drop_index(
        "ix_family_caregiver_alerts_patient_id", table_name="family_caregiver_alerts"
    )
    op.drop_table("family_caregiver_alerts")
    op.drop_index("ix_family_dose_logs_patient_id", table_name="family_dose_logs")
    op.drop_table("family_dose_logs")
