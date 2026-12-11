"""Merge health connect and refill migration heads

Revision ID: 781ecb980f17
Revises: d2a8f4c6e1b7, d9a4f1c2e7b6
Create Date: 2026-12-11 20:00:39.199500

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = '781ecb980f17'
down_revision = ('d2a8f4c6e1b7', 'd9a4f1c2e7b6')
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
