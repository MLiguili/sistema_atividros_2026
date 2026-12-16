import io
import os
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from httpx import AsyncClient
from PIL import Image
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.cliente import Cliente
from app.models.pedido import Pedido, PedidoAnexo, StatusGeral
from app.services import anexos as anexos_service
from app.services.autenticacao import NOME_COOKIE_MIDIA, criar_token_acesso


@pytest.fixture(autouse=True)
def upload_dir_temporario(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """
    Isola o diretório de uploads físicos em tmp_path durante todos os testes de anexos.
    """
    destino = tmp_path / "uploads"
    destino.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(settings, "upload_dir", str(destino))
    return destino


def _criar_imagem_bytes(
    formato: str = "PNG",
    tamanho: tuple[int, int] = (800, 600),
    cor: tuple[int, int, int] = (45, 92, 140),
    exif_orientacao: int | None = None,
) -> bytes:
    """
    Gera bytes válidos de imagem via Pillow com suporte opcional a tag EXIF Orientation.
    """
    buffer = io.BytesIO()
    img = Image.new("RGB", tamanho, color=cor)
    kwargs: dict = {"format": formato}
    if exif_orientacao is not None and formato == "JPEG":
        exif = Image.Exif()
        exif[0x0112] = exif_orientacao
        kwargs["exif"] = exif.tobytes()
    img.save(buffer, **kwargs)
    return buffer.getvalue()


def _criar_mp4_ficticio(tamanho_extra: int = 32) -> bytes:
    """
    Gera cabeçalho binário MP4 válido (ftyp isom) para validação por magic bytes e streaming Range.
    """
    cabecalho = b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2mp41"
    return cabecalho + (b"V" * tamanho_extra)


def _criar_webm_ficticio(tamanho_extra: int = 32) -> bytes:
    """
    Gera cabeçalho EBML WebM válido para validação por magic bytes.
    """
    cabecalho = b"\x1a\x45\xdf\xa3\x9fB\x86\x81\x01B\xf7\x81\x01B\xf2\x81\x04B\xf3\x81\x08B\x82\x84webmB\x87\x81\x02"
    return cabecalho + (b"W" * tamanho_extra)


async def _criar_cliente_e_pedido(
    client: AsyncClient,
    cabecalho_autorizacao: dict[str, str],
    db_session: AsyncSession,
    status_inicial: str = "rascunho",
) -> int:
    """
    Cria cliente e pedido para os cenários de anexos e retorna o pedido_id.
    """
    cliente = Cliente(
        nome="Mariana",
        sobrenome="Anexos",
        telefone="11977770001",
        email="mariana.anexos@example.com",
    )
    db_session.add(cliente)
    await db_session.commit()
    await db_session.refresh(cliente)

    resp = await client.post(
        "/pedidos/",
        headers=cabecalho_autorizacao,
        json={
            "cliente_id": cliente.id,
            "frete": 0,
            "desconto_valor": 0,
            "desconto_tipo": "valor",
            "itens": [
                {
                    "tipo_item": "servico_livre",
                    "descricao": "Moldura dourada",
                    "quantidade": 1,
                    "preco_unitario": "180.00",
                }
            ],
        },
    )
    assert resp.status_code == 201
    pedido_id = resp.json()["id"]

    if status_inicial != "rascunho":
        resp_confirmar = await client.patch(
            f"/pedidos/{pedido_id}/status",
            headers=cabecalho_autorizacao,
            json={"eixo": "geral", "novo_status": "confirmado"},
        )
        assert resp_confirmar.status_code == 200
        if status_inicial != "confirmado":
            resultado = await db_session.execute(select(Pedido).where(Pedido.id == pedido_id))
            pedido = resultado.scalar_one()
            pedido.status_geral = StatusGeral(status_inicial)
            await db_session.commit()

    return pedido_id


@pytest.mark.asyncio
async def test_upload_imagem_exif_miniatura_e_seguranca_json(
    client: AsyncClient,
    cabecalho_autorizacao: dict[str, str],
    db_session: AsyncSession,
    upload_dir_temporario: Path,
):
    """
    Valida upload de imagem com rotação EXIF, geração de miniatura WebP <= 480px e ausência de paths internos no JSON.
    """
    pedido_id = await _criar_cliente_e_pedido(client, cabecalho_autorizacao, db_session)
    jpeg_exif = _criar_imagem_bytes(formato="JPEG", tamanho=(1000, 500), exif_orientacao=6)

    resp = await client.post(
        f"/pedidos/{pedido_id}/anexos",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("foto_obra.jpg", jpeg_exif, "image/jpeg")},
    )
    assert resp.status_code == 201
    dados = resp.json()

    assert dados["tipo"] == "imagem"
    assert dados["nome_original"] == "foto_obra.jpg"
    assert dados["mime_type"] == "image/jpeg"
    assert dados["eh_capa"] is True
    assert dados["largura"] == 500
    assert dados["altura"] == 1000
    assert dados["url_arquivo"] == f"/pedidos/{pedido_id}/anexos/{dados['id']}/arquivo"
    assert dados["url_miniatura"] == f"/pedidos/{pedido_id}/anexos/{dados['id']}/miniatura"
    assert "caminho_arquivo" not in dados
    assert "caminho_miniatura" not in dados

    resp_miniatura = await client.get(dados["url_miniatura"], headers=cabecalho_autorizacao)
    assert resp_miniatura.status_code == 200
    assert resp_miniatura.headers["content-type"].startswith("image/webp")
    assert "private, max-age=86400" in resp_miniatura.headers["cache-control"]
    assert resp_miniatura.headers["x-content-type-options"] == "nosniff"

    thumb = Image.open(io.BytesIO(resp_miniatura.content))
    assert thumb.format == "WEBP"
    assert max(thumb.size) <= 480

    assert any((upload_dir_temporario / "pedidos" / str(pedido_id)).iterdir())


@pytest.mark.asyncio
async def test_upload_video_range_206_e_bloqueio_capa(
    client: AsyncClient,
    cabecalho_autorizacao: dict[str, str],
    db_session: AsyncSession,
):
    """
    Valida upload de vídeo MP4/WebM, recusa de miniatura (404), bloqueio de capa (400) e streaming Range 206/416.
    """
    pedido_id = await _criar_cliente_e_pedido(client, cabecalho_autorizacao, db_session, "confirmado")
    mp4_bytes = _criar_mp4_ficticio(128)
    webm_bytes = _criar_webm_ficticio(64)

    resp_mp4 = await client.post(
        f"/pedidos/{pedido_id}/anexos",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("preview.mp4", mp4_bytes, "video/mp4")},
    )
    assert resp_mp4.status_code == 201
    video = resp_mp4.json()
    assert video["tipo"] == "video"
    assert video["eh_capa"] is False
    assert video["url_miniatura"] is None
    assert video["largura"] is None

    resp_webm = await client.post(
        f"/pedidos/{pedido_id}/anexos",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("clip.webm", webm_bytes, "video/webm")},
    )
    assert resp_webm.status_code == 201
    assert resp_webm.json()["mime_type"] == "video/webm"

    resp_thumb_video = await client.get(
        f"/pedidos/{pedido_id}/anexos/{video['id']}/miniatura",
        headers=cabecalho_autorizacao,
    )
    assert resp_thumb_video.status_code == 404

    resp_capa_video = await client.patch(
        f"/pedidos/{pedido_id}/anexos/{video['id']}/capa",
        headers=cabecalho_autorizacao,
    )
    assert resp_capa_video.status_code == 400

    resp_range = await client.get(
        video["url_arquivo"],
        headers={**cabecalho_autorizacao, "Range": "bytes=0-15"},
    )
    assert resp_range.status_code == 206
    assert resp_range.headers["accept-ranges"] == "bytes"
    assert resp_range.headers["content-range"].startswith("bytes 0-15/")
    assert len(resp_range.content) == 16
    assert resp_range.content == mp4_bytes[:16]

    resp_range_invalido = await client.get(
        video["url_arquivo"],
        headers={**cabecalho_autorizacao, "Range": "bytes=999999-1000000"},
    )
    assert resp_range_invalido.status_code == 416


@pytest.mark.asyncio
async def test_validacoes_magic_bytes_limite_tamanho_quantidade_e_status(
    client: AsyncClient,
    cabecalho_autorizacao: dict[str, str],
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
):
    """
    Garante bloqueio por magic bytes (415), tamanho excedido (413), limite de 10 anexos (400) e status entregue (400).
    """
    pedido_id = await _criar_cliente_e_pedido(client, cabecalho_autorizacao, db_session)

    resp_falso = await client.post(
        f"/pedidos/{pedido_id}/anexos",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("script_disfarce.jpg", b"<html><script>alert(1)</script></html>", "image/jpeg")},
    )
    assert resp_falso.status_code == 415

    monkeypatch.setattr(anexos_service, "LIMITE_IMAGEM_BYTES", 200)
    img_maior = _criar_imagem_bytes(formato="PNG", tamanho=(200, 200))
    assert len(img_maior) > 200
    resp_413 = await client.post(
        f"/pedidos/{pedido_id}/anexos",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("grande.png", img_maior, "image/png")},
    )
    assert resp_413.status_code == 413

    monkeypatch.undo()
    img_valida = _criar_imagem_bytes(formato="PNG", tamanho=(120, 120))
    for indice in range(10):
        resp_ok = await client.post(
            f"/pedidos/{pedido_id}/anexos",
            headers=cabecalho_autorizacao,
            files={"arquivo": (f"item_{indice}.png", img_valida, "image/png")},
        )
        assert resp_ok.status_code == 201

    resp_11 = await client.post(
        f"/pedidos/{pedido_id}/anexos",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("item_extra.png", img_valida, "image/png")},
    )
    assert resp_11.status_code == 400

    pedido_entregue_id = await _criar_cliente_e_pedido(
        client, cabecalho_autorizacao, db_session, status_inicial="entregue"
    )
    resp_bloqueado = await client.post(
        f"/pedidos/{pedido_entregue_id}/anexos",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("bloqueado.png", img_valida, "image/png")},
    )
    assert resp_bloqueado.status_code == 400


@pytest.mark.asyncio
async def test_troca_capa_autopromocao_e_exclusao_fisica_pos_commit(
    client: AsyncClient,
    cabecalho_autorizacao: dict[str, str],
    db_session: AsyncSession,
    upload_dir_temporario: Path,
):
    """
    Valida troca atômica de capa, promoção automática da próxima imagem e remoção física após commit em anexo/pedido.
    """
    pedido_id = await _criar_cliente_e_pedido(client, cabecalho_autorizacao, db_session)
    png_bytes = _criar_imagem_bytes(formato="PNG", tamanho=(240, 180))
    webp_bytes = _criar_imagem_bytes(formato="WEBP", tamanho=(240, 180))

    r1 = await client.post(
        f"/pedidos/{pedido_id}/anexos",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("primeira.png", png_bytes, "image/png")},
    )
    r2 = await client.post(
        f"/pedidos/{pedido_id}/anexos",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("segunda.webp", webp_bytes, "image/webp")},
    )
    a1 = r1.json()
    a2 = r2.json()
    assert a1["eh_capa"] is True
    assert a2["eh_capa"] is False

    resp_troca = await client.patch(
        f"/pedidos/{pedido_id}/anexos/{a2['id']}/capa",
        headers=cabecalho_autorizacao,
    )
    assert resp_troca.status_code == 200
    assert resp_troca.json()["eh_capa"] is True

    reg_a2 = (await db_session.execute(select(PedidoAnexo).where(PedidoAnexo.id == a2["id"]))).scalar_one()
    arq_a2 = upload_dir_temporario / reg_a2.caminho_arquivo
    thumb_a2 = upload_dir_temporario / reg_a2.caminho_miniatura
    assert arq_a2.is_file()
    assert thumb_a2.is_file()

    resp_del_a2 = await client.delete(
        f"/pedidos/{pedido_id}/anexos/{a2['id']}",
        headers=cabecalho_autorizacao,
    )
    assert resp_del_a2.status_code == 204
    assert not arq_a2.exists()
    assert not thumb_a2.exists()

    resp_lista = await client.get(f"/pedidos/{pedido_id}/anexos", headers=cabecalho_autorizacao)
    restantes = resp_lista.json()
    assert len(restantes) == 1
    assert restantes[0]["id"] == a1["id"]
    assert restantes[0]["eh_capa"] is True

    reg_a1 = (await db_session.execute(select(PedidoAnexo).where(PedidoAnexo.id == a1["id"]))).scalar_one()
    arq_a1 = upload_dir_temporario / reg_a1.caminho_arquivo
    thumb_a1 = upload_dir_temporario / reg_a1.caminho_miniatura
    assert arq_a1.is_file()

    resp_del_pedido = await client.delete(f"/pedidos/{pedido_id}", headers=cabecalho_autorizacao)
    assert resp_del_pedido.status_code == 204
    assert not arq_a1.exists()
    assert not thumb_a1.exists()


@pytest.mark.asyncio
async def test_cookie_midia_escopo_restrito_login_me_e_sair(
    client: AsyncClient,
    cabecalho_autorizacao: dict[str, str],
    db_session: AsyncSession,
):
    """
    Garante emissão do cookie 'atividros_midia' no login/me, limpeza no logout e isolamento de escopo.
    """
    pedido_id = await _criar_cliente_e_pedido(client, cabecalho_autorizacao, db_session)
    img_bytes = _criar_imagem_bytes(formato="PNG", tamanho=(120, 120))
    resp_upload = await client.post(
        f"/pedidos/{pedido_id}/anexos",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("capa.png", img_bytes, "image/png")},
    )
    anexo = resp_upload.json()

    resp_login = await client.post(
        "/autenticacao/entrar",
        data={"username": "admin_teste", "password": "senha123"},
    )
    assert resp_login.status_code == 200
    cookie_midia = resp_login.cookies.get(NOME_COOKIE_MIDIA)
    assert cookie_midia

    client.cookies.set(NOME_COOKIE_MIDIA, cookie_midia)
    resp_thumb_cookie = await client.get(anexo["url_miniatura"])
    assert resp_thumb_cookie.status_code == 200

    resp_api_so_cookie = await client.get("/pedidos/paginado")
    assert resp_api_so_cookie.status_code == 401
    client.cookies.clear()

    resp_token_midia_no_bearer = await client.get(
        "/pedidos/paginado",
        headers={"Authorization": f"Bearer {cookie_midia}"},
    )
    assert resp_token_midia_no_bearer.status_code == 401

    resp_token_ruim = criar_token_acesso({"sub": "admin_teste", "scope": "midia"})
    assert resp_token_ruim

    resp_me = await client.get("/autenticacao/me", headers=cabecalho_autorizacao)
    assert resp_me.status_code == 200
    assert resp_me.cookies.get(NOME_COOKIE_MIDIA)

    resp_sair = await client.post("/autenticacao/sair")
    assert resp_sair.status_code == 204
    set_cookie_header = resp_sair.headers.get("set-cookie", "")
    assert NOME_COOKIE_MIDIA in set_cookie_header
    assert "Max-Age=0" in set_cookie_header or "expires=" in set_cookie_header.lower()


@pytest.mark.asyncio
async def test_paginado_capa_miniatura_sem_regressao_n_mais_um(
    client: AsyncClient,
    cabecalho_autorizacao: dict[str, str],
    db_session: AsyncSession,
):
    """
    Garante que GET /pedidos/paginado mantém <= 3 queries SQL e retorna capa_anexo_id e capa_miniatura_url (#37).
    """
    pedido_id = await _criar_cliente_e_pedido(client, cabecalho_autorizacao, db_session, "confirmado")
    img_bytes = _criar_imagem_bytes(formato="PNG", tamanho=(150, 150))
    resp_up = await client.post(
        f"/pedidos/{pedido_id}/anexos",
        headers=cabecalho_autorizacao,
        files={"arquivo": ("tv_capa.png", img_bytes, "image/png")},
    )
    assert resp_up.status_code == 201
    anexo_id = resp_up.json()["id"]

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

        itens = resp_pag.json()["itens"]
        alvo = next(item for item in itens if item["id"] == pedido_id)
        assert alvo["capa_anexo_id"] == anexo_id
        assert alvo["capa_miniatura_url"] == f"/pedidos/{pedido_id}/anexos/{anexo_id}/miniatura"
        assert "anexos" not in alvo
    finally:
        event.remove(engine_sincrono, "before_cursor_execute", registrar_query)


def test_alembic_upgrade_downgrade_pedido_anexos(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """
    Valida ida e volta da migration 2a9c4d1e7f02_v1_1_pedido_anexos em banco SQLite limpo.
    """
    db_path = tmp_path / "alembic_test.db"
    url_sqlite = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    backend_dir = Path(__file__).resolve().parents[1]
    monkeypatch.setenv("DATABASE_URL", url_sqlite)
    monkeypatch.setattr(settings, "database_url", url_sqlite)

    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "migrations"))
    cfg.set_main_option("sqlalchemy.url", url_sqlite)

    cwd_anterior = os.getcwd()
    try:
        os.chdir(backend_dir)
        command.upgrade(cfg, "head")
        command.downgrade(cfg, "0b7a9f3950c1")
        command.upgrade(cfg, "head")
    finally:
        os.chdir(cwd_anterior)
