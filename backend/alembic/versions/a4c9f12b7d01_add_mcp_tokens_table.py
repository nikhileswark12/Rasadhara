"""add_mcp_tokens_table

Revision ID: a4c9f12b7d01
Revises: 1281e3e26414
Create Date: 2026-12-21 19:05:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "a4c9f12b7d01"
down_revision: Union[str, None] = "1281e3e26414"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "mcp_tokens",
        sa.Column("provider", sa.String(length=64), nullable=False),
        sa.Column("token_json", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("provider"),
    )


def downgrade() -> None:
    op.drop_table("mcp_tokens")
