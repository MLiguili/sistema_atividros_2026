import io
from decimal import Decimal
from pathlib import Path

import pytest
from httpx import AsyncClient
from PIL import Image
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.cliente import Cliente
from app.models.estoque import Moldura
from app.services import anexos as anexos_service
from app.services.autenticacao import NOME_COOKIE_MIDIA


@pytest.fixture(autouse=True)
def upload_dir_temporario(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """
    Isola UPLOAD_DIR em tmp_path para validar armazenamento e remoção física de fotos de molduras.
    """
    destino = tmp_path / "uploads_molduras"
    destino.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(settings, "upload_dir", str(destino))
    return destino


def _criar_imagem_bytes(
    formato: str = "PNG",
    tamanho: tuple[int, int] = (720, 480),
    exif_orientacao: int | None = None,
) -> bytes:
    """
    Gera imagem válida em memória com suporte opcional a rotação EXIF.
    """
    buf = io.BytesIO()
    img = Image.new("RGB", tamanho, color=(200, 138, 54))
    kwargs: dict = {"format": formato}
    if exif_orientacao is not None and formato == "JPEG":
        exif = Image.Exif()
        exif[0x0112] = exif_orientacao
        kwargs["exif"] = exif.tobytes()
    img.save(buf, **kwargs)
    return buf.getvalue()


@pytest.mark.asyncio
async def test_upload_substituicao_remocao_e_entrega_foto_moldura(
    client: AsyncClient,
    cabecalho_autorizacao: dict[str, str],
    db_session: AsyncSession,
    upload_dir_temporario: Path,
):
    """
    Valida ciclo completo da foto oficial da moldura: upload EXIF, substituição com limpeza pós-commit,
    cookie 'atividros_midia', exclusão da foto e remoção física ao excluir moldura (#45 / ADR-014).
    """
    resp_criar = await client.post(
        "/estoque/molduras",
        headers=cabecalho_autorizacao,
        json={
            "codigo": "MLD-FOTO-01",
            "cor": "Dourada",
            "marca": "Moldurarte",
            "tamanho_barra": "2.75",
            "largura_barra": "3.00",
            "preco_custo": "25.00",
            "preco_venda": "70.00",
            "quantidade": 8,
            "estoque_minimo": 2,
        },
    )
    assert resp_criar.status_code == 201
    moldura_id = resp_criar.json()["id"]
    assert resp_criar.json()["possui_foto"] is False
    assert resp_criar.json()["url_foto"] is None
    assert resp_criar.json()["url_miniatura"] is None

    jpeg_exif = _criar_imagem_bytes(formato="JPEG", tamanho=(900, 600), exif_orientacao=6)
    resp_up = await client.post(
        f"/estoque/molduras/{moldura_id}/foto",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("dourada.jpg", jpeg_exif, "image/jpeg")},
    )
    assert resp_up.status_code == 200
    dados_up = resp_up.json()
    assert dados_up["possui_foto"] is True
    assert dados_up["url_foto"] == f"/estoque/molduras/{moldura_id}/foto"
    assert dados_up["url_miniatura"] == f"/estoque/molduras/{moldura_id}/miniatura"
    assert "caminho_foto" not in dados_up
    assert "caminho_miniatura" not in dados_up

    reg = (await db_session.execute(select(Moldura).where(Moldura.id == moldura_id))).scalar_one()
    foto_antiga = upload_dir_temporario / reg.caminho_foto
    thumb_antiga = upload_dir_temporario / reg.caminho_miniatura
    assert foto_antiga.is_file()
    assert thumb_antiga.is_file()

    # Entrega protegida por cookie de mídia (sem Bearer)
    resp_sem_auth = await client.get(dados_up["url_miniatura"])
    assert resp_sem_auth.status_code == 401

    resp_login = await client.post(
        "/autenticacao/entrar",
        data={"username": "admin_teste", "password": "senha123"},
    )
    cookie_midia = resp_login.cookies.get(NOME_COOKIE_MIDIA)
    assert cookie_midia

    client.cookies.set(NOME_COOKIE_MIDIA, cookie_midia)
    resp_mini = await client.get(dados_up["url_miniatura"])
    assert resp_mini.status_code == 200
    assert resp_mini.headers["content-type"].startswith("image/webp")
    assert "private, max-age=86400" in resp_mini.headers["cache-control"]
    assert resp_mini.headers["x-content-type-options"] == "nosniff"
    thumb_img = Image.open(io.BytesIO(resp_mini.content))
    assert max(thumb_img.size) <= 480

    resp_foto = await client.get(dados_up["url_foto"])
    assert resp_foto.status_code == 200
    assert resp_foto.headers["content-type"].startswith("image/jpeg")
    client.cookies.clear()

    # Substituição remove arquivos antigos pós-commit
    png_nova = _criar_imagem_bytes(formato="PNG", tamanho=(500, 500))
    resp_sub = await client.post(
        f"/estoque/molduras/{moldura_id}/foto",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("nova.png", png_nova, "image/png")},
    )
    assert resp_sub.status_code == 200
    assert not foto_antiga.exists()
    assert not thumb_antiga.exists()

    await db_session.refresh(reg)
    foto_atual = upload_dir_temporario / reg.caminho_foto
    thumb_atual = upload_dir_temporario / reg.caminho_miniatura
    assert foto_atual.is_file()
    assert thumb_atual.is_file()

    # Remoção explícita via DELETE /foto
    resp_del_foto = await client.delete(
        f"/estoque/molduras/{moldura_id}/foto",
        headers=cabecalho_autorizacao,
    )
    assert resp_del_foto.status_code == 200
    assert resp_del_foto.json()["possui_foto"] is False
    assert not foto_atual.exists()
    assert not thumb_atual.exists()

    # Reenvia foto e valida limpeza física ao excluir moldura
    await client.post(
        f"/estoque/molduras/{moldura_id}/foto",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("final.png", png_nova, "image/png")},
    )
    await db_session.refresh(reg)
    foto_final = upload_dir_temporario / reg.caminho_foto
    assert foto_final.is_file()

    resp_del_moldura = await client.delete(f"/estoque/molduras/{moldura_id}", headers=cabecalho_autorizacao)
    assert resp_del_moldura.status_code == 204
    assert not foto_final.exists()


@pytest.mark.asyncio
async def test_validacoes_foto_moldura_415_e_413(
    client: AsyncClient,
    cabecalho_autorizacao: dict[str, str],
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
):
    """
    Garante rejeição de vídeo/arquivo inválido (415) e imagem acima de 10 MB (413) em foto de moldura.
    """
    moldura = Moldura(
        codigo="MLD-VAL-01",
        quantidade=5,
        preco_venda=Decimal("50.00"),
        preco_custo=Decimal("20.00"),
        cor="Preta",
        tamanho_barra=Decimal("2.75"),
        largura_barra=Decimal("3.00"),
    )
    db_session.add(moldura)
    await db_session.commit()
    await db_session.refresh(moldura)

    mp4_bytes = b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2mp41" + b"A" * 64
    resp_415 = await client.post(
        f"/estoque/molduras/{moldura.id}/foto",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("video.mp4", mp4_bytes, "video/mp4")},
    )
    assert resp_415.status_code == 415

    monkeypatch.setattr(anexos_service, "LIMITE_IMAGEM_BYTES", 150)
    png_grande = _criar_imagem_bytes(formato="PNG", tamanho=(200, 200))
    resp_413 = await client.post(
        f"/estoque/molduras/{moldura.id}/foto",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("grande.png", png_grande, "image/png")},
    )
    assert resp_413.status_code == 413


@pytest.mark.asyncio
async def test_hidratacao_em_lote_molduras_resumo_em_paginado_e_detalhe_pedido(
    client: AsyncClient,
    cabecalho_autorizacao: dict[str, str],
    db_session: AsyncSession,
):
    """
    Garante url_foto/url_miniatura em GET /pedidos/{id}, molduras_resumo deduplicado em GET /pedidos/paginado
    e teto <= 4 queries SQL (limit > 0) e 1 query (limit == 0) (#45 + #37).
    """
    cliente = Cliente(nome="Renato", sobrenome="Molduras", telefone="11944440001")
    m1 = Moldura(
        codigo="MLD-A",
        quantidade=10,
        preco_venda=Decimal("60.00"),
        preco_custo=Decimal("20.00"),
        cor="Dourada",
        tamanho_barra=Decimal("2.75"),
        largura_barra=Decimal("3.00"),
    )
    m2 = Moldura(
        codigo="MLD-B",
        quantidade=10,
        preco_venda=Decimal("40.00"),
        preco_custo=Decimal("15.00"),
        cor="Preta",
        tamanho_barra=Decimal("2.75"),
        largura_barra=Decimal("2.00"),
    )
    db_session.add_all([cliente, m1, m2])
    await db_session.commit()
    for obj in (cliente, m1, m2):
        await db_session.refresh(obj)

    png_bytes = _criar_imagem_bytes(formato="PNG", tamanho=(200, 200))
    resp_foto = await client.post(
        f"/estoque/molduras/{m1.id}/foto",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("m1.png", png_bytes, "image/png")},
    )
    assert resp_foto.status_code == 200

    resp_ped = await client.post(
        "/pedidos/",
        headers=cabecalho_autorizacao,
        json={
            "cliente_id": cliente.id,
            "itens": [
                {
                    "tipo_item": "quadro_sob_medida",
                    "quantidade": 1,
                    "obra_largura": "40.00",
                    "obra_altura": "50.00",
                    "molduras": [
                        {"moldura_id": m1.id, "ordem": 0},
                        {"moldura_id": m2.id, "ordem": 1},
                    ],
                },
                {
                    "tipo_item": "quadro_sob_medida",
                    "quantidade": 1,
                    "obra_largura": "30.00",
                    "obra_altura": "30.00",
                    "molduras": [{"moldura_id": m1.id, "ordem": 0}],
                },
            ],
        },
    )
    assert resp_ped.status_code == 201
    pedido_id = resp_ped.json()["id"]

    # Detalhe completo traz url_foto e url_miniatura para moldura com foto e None para moldura sem foto
    resp_det = await client.get(f"/pedidos/{pedido_id}", headers=cabecalho_autorizacao)
    assert resp_det.status_code == 200
    mold_item0 = resp_det.json()["itens"][0]["molduras"]
    assert mold_item0[0]["url_foto"] == f"/estoque/molduras/{m1.id}/foto"
    assert mold_item0[0]["url_miniatura"] == f"/estoque/molduras/{m1.id}/miniatura"
    assert mold_item0[1]["url_foto"] is None
    assert mold_item0[1]["url_miniatura"] is None

    bind = db_session.get_bind()
    engine_sincrono = getattr(bind, "sync_engine", bind)
    queries: list[str] = []

    def registrar_query(conn, cursor, statement, parameters, context, executemany):
        if "FROM usuarios" not in statement:
            queries.append(statement)

    event.listen(engine_sincrono, "before_cursor_execute", registrar_query)
    try:
        resp_pag = await client.get(
            "/pedidos/paginado",
            headers=cabecalho_autorizacao,
            params={"limit": 20, "offset": 0},
        )
        assert resp_pag.status_code == 200
        assert len(queries) <= 4

        alvo = next(p for p in resp_pag.json()["itens"] if p["id"] == pedido_id)
        assert alvo["molduras_resumo"] == [
            {
                "moldura_id": m1.id,
                "codigo": "MLD-A",
                "url_miniatura": f"/estoque/molduras/{m1.id}/miniatura",
            },
            {
                "moldura_id": m2.id,
                "codigo": "MLD-B",
                "url_miniatura": None,
            },
        ]

        queries.clear()
        resp_zero = await client.get(
            "/pedidos/paginado",
            headers=cabecalho_autorizacao,
            params={"limit": 0, "offset": 0},
        )
        assert resp_zero.status_code == 200
        assert len(queries) == 1
    finally:
        event.remove(engine_sincrono, "before_cursor_execute", registrar_query)
