"""Merge family and upstream migration heads

Revision ID: 67b3cb515f3b
Revises: 7c0121f80c2f, 16d3c7fd61b7, c5d1e7a3f924
Create Date: 2026-12-06 11:13:44.720938

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = '67b3cb515f3b'
down_revision = ('7c0121f80c2f', '16d3c7fd61b7', 'c5d1e7a3f924')
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
