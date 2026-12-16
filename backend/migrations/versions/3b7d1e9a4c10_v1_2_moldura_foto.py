"""v1_2_moldura_foto

Revision ID: 3b7d1e9a4c10
Revises: 2a9c4d1e7f02
Create Date: 2026-12-16 01:10:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "3b7d1e9a4c10"
down_revision: str | Sequence[str] | None = "2a9c4d1e7f02"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Adiciona colunas caminho_foto e caminho_miniatura na tabela molduras com constraints únicas."""
    with op.batch_alter_table("molduras", schema=None) as batch_op:
        batch_op.add_column(sa.Column("caminho_foto", sa.String(length=500), nullable=True))
        batch_op.add_column(sa.Column("caminho_miniatura", sa.String(length=500), nullable=True))
        batch_op.create_unique_constraint("uq_molduras_caminho_foto", ["caminho_foto"])
        batch_op.create_unique_constraint("uq_molduras_caminho_miniatura", ["caminho_miniatura"])


def downgrade() -> None:
    """Remove colunas e constraints de foto oficial da tabela molduras."""
    with op.batch_alter_table("molduras", schema=None) as batch_op:
        batch_op.drop_constraint("uq_molduras_caminho_miniatura", type_="unique")
        batch_op.drop_constraint("uq_molduras_caminho_foto", type_="unique")
        batch_op.drop_column("caminho_miniatura")
        batch_op.drop_column("caminho_foto")
