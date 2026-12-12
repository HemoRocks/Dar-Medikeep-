"""merge blood donation vitals head with family

Revision ID: 0b480f4d1d90
Revises: e3a7c5b21d84, 9c4a5368471e
Create Date: 2026-12-12 11:04:52.238717

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = '0b480f4d1d90'
down_revision = ('e3a7c5b21d84', '9c4a5368471e')
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
