"""Merge dose alerts and health connect migration heads

Revision ID: 401f680bb377
Revises: d9a2c4e6f818, 781ecb980f17
Create Date: 2026-12-11 20:01:54.182225

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = '401f680bb377'
down_revision = ('d9a2c4e6f818', '781ecb980f17')
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
