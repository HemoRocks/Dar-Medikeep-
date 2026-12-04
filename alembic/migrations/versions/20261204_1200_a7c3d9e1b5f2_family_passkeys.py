"""FAMILY: passkeys table

Passkeys (WebAuthn credentials) let a family member sign in with the phone's
or laptop's screen lock instead of a password. See app/family/passkeys.py.

Revision ID: a7c3d9e1b5f2
Revises: f4a1c0de7a01
Create Date: 2026-12-04 12:00:00
"""

import sqlalchemy as sa
from alembic import op

revision = "a7c3d9e1b5f2"
down_revision = "f4a1c0de7a01"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "family_passkeys",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("credential_id", sa.LargeBinary(), nullable=False),
        sa.Column("public_key", sa.LargeBinary(), nullable=False),
        sa.Column("sign_count", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("transports", sa.String(length=200), nullable=True),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("last_used_at", sa.DateTime(), nullable=True),
        sa.UniqueConstraint("credential_id", name="uq_family_passkeys_credential_id"),
    )
    op.create_index("ix_family_passkeys_user_id", "family_passkeys", ["user_id"])


def downgrade():
    op.drop_index("ix_family_passkeys_user_id", table_name="family_passkeys")
    op.drop_table("family_passkeys")
