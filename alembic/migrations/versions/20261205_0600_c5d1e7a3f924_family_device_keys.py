"""FAMILY: fingerprint sign-in keys for the Android app

Each row is the public half of a key kept in one phone's secure hardware.
See app/family/device_keys.py.

Revision ID: c5d1e7a3f924
Revises: b8e4f2a6c913
Create Date: 2026-12-05 06:00:00
"""

import sqlalchemy as sa
from alembic import op

revision = "c5d1e7a3f924"
down_revision = "b8e4f2a6c913"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "family_device_keys",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("key_id", sa.String(64), nullable=False),
        sa.Column("public_key", sa.LargeBinary(), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("last_used_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_family_device_keys_user_id", "family_device_keys", ["user_id"])
    op.create_index(
        "ix_family_device_keys_key_id", "family_device_keys", ["key_id"], unique=True
    )


def downgrade():
    op.drop_index("ix_family_device_keys_key_id", table_name="family_device_keys")
    op.drop_index("ix_family_device_keys_user_id", table_name="family_device_keys")
    op.drop_table("family_device_keys")
