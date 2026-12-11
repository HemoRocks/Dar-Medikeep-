"""Add refill tracking columns to medications

Revision ID: d9a4f1c2e7b6
Revises: 67b3cb515f3b
Create Date: 2026-12-11 16:00:00.000000

Stores units on hand at the last count, the count date, optional explicit daily
use, and the refill alert switch and threshold, so the scheduler can warn when a
medication is about to run out.
"""

from alembic import op
import sqlalchemy as sa


revision = "d9a4f1c2e7b6"
down_revision = "67b3cb515f3b"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("medications", sa.Column("supply_on_hand", sa.Float(), nullable=True))
    op.add_column("medications", sa.Column("supply_counted_on", sa.Date(), nullable=True))
    op.add_column("medications", sa.Column("doses_per_day", sa.Float(), nullable=True))
    op.add_column(
        "medications",
        sa.Column(
            "refill_reminder_enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.add_column(
        "medications",
        sa.Column("refill_alert_days", sa.Integer(), nullable=True, server_default="7"),
    )


def downgrade() -> None:
    op.drop_column("medications", "refill_alert_days")
    op.drop_column("medications", "refill_reminder_enabled")
    op.drop_column("medications", "doses_per_day")
    op.drop_column("medications", "supply_counted_on")
    op.drop_column("medications", "supply_on_hand")
