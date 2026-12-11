"""FAMILY: Health Connect record ids already imported

Lets the phone app's uploads be skipped by record id, edits replace the row
they made, and deletions on the phone reach Dar. See
app/family/metric_models.py.

Revision ID: d2a8f4c6e1b7
Revises: 67b3cb515f3b
Create Date: 2026-12-11 16:00:00
"""

import sqlalchemy as sa
from alembic import op

revision = "d2a8f4c6e1b7"
down_revision = "67b3cb515f3b"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "family_health_connect_records",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "patient_id",
            sa.Integer(),
            sa.ForeignKey("patients.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("record_id", sa.String(length=64), nullable=False),
        sa.Column("kind", sa.String(length=40), nullable=False),
        sa.Column("recorded", sa.DateTime(), nullable=False),
        sa.Column("version", sa.String(length=40), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint(
            "patient_id", "record_id", name="uq_family_health_connect_records_record"
        ),
    )
    op.create_index(
        "ix_family_health_connect_records_patient_id",
        "family_health_connect_records",
        ["patient_id"],
    )


def downgrade():
    op.drop_index(
        "ix_family_health_connect_records_patient_id",
        table_name="family_health_connect_records",
    )
    op.drop_table("family_health_connect_records")
