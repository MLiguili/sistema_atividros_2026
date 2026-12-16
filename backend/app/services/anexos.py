import asyncio
import logging
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException, UploadFile, status
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.pedido import Pedido, PedidoAnexo, StatusGeral, TipoAnexo

logger = logging.getLogger(__name__)

LIMITE_ANEXOS_POR_PEDIDO = 10
LIMITE_IMAGEM_BYTES = 10 * 1024 * 1024
LIMITE_VIDEO_BYTES = 30 * 1024 * 1024
CHUNK_LEITURA_BYTES = 64 * 1024
DIMENSAO_MINIATURA_PX = 480
MAX_PIXELS_IMAGEM = 40_000_000
STATUS_PERMITIDOS_EDICAO_ANEXO = {StatusGeral.rascunho, StatusGeral.confirmado}

_BRANDS_MP4 = {
    b"isom",
    b"iso2",
    b"iso5",
    b"iso6",
    b"mp41",
    b"mp42",
    b"avc1",
    b"M4V ",
    b"dash",
}

_MIME_POR_EXTENSAO = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


@dataclass(frozen=True)
class ImagemProcessada:
    """
    Resultado do processamento seguro de uma imagem com miniatura WebP gerada em disco.
    """

    caminho_arquivo: str
    caminho_miniatura: str
    mime_type: str
    tamanho_bytes: int
    largura: int
    altura: int


def inferir_mime_por_extensao(caminho_relativo: str) -> str:
    """
    Infere o MIME type seguro de imagem a partir da extensão persistida no disco.
    """
    ext = Path(caminho_relativo).suffix.lower()
    return _MIME_POR_EXTENSAO.get(ext, "application/octet-stream")


def detectar_tipo_e_extensao(cabecalho: bytes) -> tuple[TipoAnexo, str, str]:
    """
    Identifica tipo, extensão e MIME real de uma mídia a partir de seus magic bytes.
    Lança HTTP 415 quando a assinatura binária não corresponde aos formatos permitidos.
    """
    if cabecalho.startswith(b"\xff\xd8\xff"):
        return TipoAnexo.imagem, ".jpg", "image/jpeg"

    if cabecalho.startswith(b"\x89PNG\r\n\x1a\n"):
        return TipoAnexo.imagem, ".png", "image/png"

    if len(cabecalho) >= 12 and cabecalho[:4] == b"RIFF" and cabecalho[8:12] == b"WEBP":
        return TipoAnexo.imagem, ".webp", "image/webp"

    if len(cabecalho) >= 12 and cabecalho[4:8] == b"ftyp":
        brand = cabecalho[8:12]
        if brand in _BRANDS_MP4:
            return TipoAnexo.video, ".mp4", "video/mp4"
        if brand == b"qt  ":
            return TipoAnexo.video, ".mov", "video/quicktime"

    if cabecalho.startswith(b"\x1a\x45\xdf\xa3") and b"webm" in cabecalho[:512].lower():
        return TipoAnexo.video, ".webm", "video/webm"

    raise HTTPException(
        status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
        detail="Formato de arquivo não suportado. Envie JPG, PNG, WebP, MP4, MOV ou WebM.",
    )


def resolver_caminho_upload(caminho_relativo: str) -> Path:
    """
    Resolve um caminho relativo dentro de UPLOAD_DIR validando prevenção contra path traversal.
    """
    raiz = Path(settings.upload_dir).resolve()
    destino = (raiz / caminho_relativo).resolve()
    if not destino.is_relative_to(raiz):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Caminho de anexo inválido")
    return destino


def remover_arquivos_fisicos(caminhos: Iterable[str | None]) -> None:
    """
    Remove arquivos físicos e diretórios vazios no disco sem interromper o fluxo se algum já não existir.
    """
    for caminho_relativo in caminhos:
        if not caminho_relativo:
            continue
        try:
            alvo = resolver_caminho_upload(caminho_relativo)
            alvo.unlink(missing_ok=True)
        except Exception as exc:
            logger.warning("Não foi possível remover arquivo físico %s: %s", caminho_relativo, exc)


def _gerar_miniatura_sincrona(caminho_origem: Path, caminho_miniatura: Path) -> tuple[int, int]:
    """
    Abre imagem via Pillow aplicando rotação EXIF, captura dimensões reais e salva miniatura WebP <= 480px.
    """
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS_IMAGEM
    with Image.open(caminho_origem) as img_bruta:
        img = ImageOps.exif_transpose(img_bruta)
        largura, altura = img.size

        if img.mode in ("P", "LA"):
            img = img.convert("RGBA")
        elif img.mode not in ("RGB", "RGBA"):
            img = img.convert("RGB")

        img.thumbnail((DIMENSAO_MINIATURA_PX, DIMENSAO_MINIATURA_PX), Image.Resampling.LANCZOS)
        caminho_miniatura.parent.mkdir(parents=True, exist_ok=True)
        img.save(caminho_miniatura, format="WEBP", quality=80, method=4)
        return int(largura), int(altura)


async def _gravar_upload_em_disco(
    arquivo: UploadFile,
    primeiro_chunk: bytes,
    rel_arquivo: str,
    limite_bytes: int,
    tipo_rotulo: str,
) -> int:
    """
    Grava upload em streaming no diretório de destino respeitando o limite máximo de bytes.
    """
    caminho_abs = resolver_caminho_upload(rel_arquivo)
    caminho_abs.parent.mkdir(parents=True, exist_ok=True)
    tamanho_total = 0

    with caminho_abs.open("wb") as destino:
        chunk = primeiro_chunk
        while chunk:
            tamanho_total += len(chunk)
            if tamanho_total > limite_bytes:
                limite_mb = limite_bytes // (1024 * 1024)
                raise HTTPException(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    detail=f"Arquivo excede o limite de {limite_mb} MB para {tipo_rotulo}.",
                )
            destino.write(chunk)
            chunk = await arquivo.read(CHUNK_LEITURA_BYTES)

    return tamanho_total


async def processar_upload_imagem_com_miniatura(
    arquivo: UploadFile,
    subdiretorio_rel: str,
) -> ImagemProcessada:
    """
    Valida upload exclusivo de imagem por magic bytes/teto 10 MB, salva original e gera miniatura WebP <= 480px.
    """
    primeiro_chunk = await arquivo.read(CHUNK_LEITURA_BYTES)
    if not primeiro_chunk:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Arquivo vazio não pode ser enviado.",
        )

    tipo, extensao, mime_type = detectar_tipo_e_extensao(primeiro_chunk)
    if tipo != TipoAnexo.imagem:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Formato de imagem não suportado. Envie JPG, PNG ou WebP.",
        )

    prefixo = subdiretorio_rel.strip("/")
    rel_arquivo = f"{prefixo}/{uuid4().hex}{extensao}"
    rel_miniatura = f"{prefixo}/thumbs/{uuid4().hex}.webp"
    caminho_abs = resolver_caminho_upload(rel_arquivo)
    caminho_miniatura_abs = resolver_caminho_upload(rel_miniatura)

    try:
        tamanho_total = await _gravar_upload_em_disco(
            arquivo,
            primeiro_chunk,
            rel_arquivo,
            LIMITE_IMAGEM_BYTES,
            "imagem",
        )
        try:
            largura, altura = await asyncio.to_thread(
                _gerar_miniatura_sincrona, caminho_abs, caminho_miniatura_abs
            )
        except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Imagem inválida ou corrompida.",
            ) from exc

        return ImagemProcessada(
            caminho_arquivo=rel_arquivo,
            caminho_miniatura=rel_miniatura,
            mime_type=mime_type,
            tamanho_bytes=tamanho_total,
            largura=largura,
            altura=altura,
        )
    except Exception:
        remover_arquivos_fisicos([rel_arquivo, rel_miniatura])
        raise


async def _obter_pedido_para_anexo(pedido_id: int, db: AsyncSession, exigir_editavel: bool) -> Pedido:
    """
    Busca pedido por ID (404) e, quando exigido, valida se está em status editável para anexos.
    """
    resultado = await db.execute(select(Pedido).where(Pedido.id == pedido_id))
    pedido = resultado.scalar_one_or_none()
    if not pedido:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pedido não encontrado")

    if exigir_editavel and pedido.status_geral not in STATUS_PERMITIDOS_EDICAO_ANEXO:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Anexos só podem ser alterados em pedidos nos status rascunho ou confirmado.",
        )
    return pedido


async def listar_anexos_pedido(pedido_id: int, db: AsyncSession) -> list[PedidoAnexo]:
    """
    Lista os anexos de mídia de um pedido ordenados cronologicamente.
    """
    await _obter_pedido_para_anexo(pedido_id, db, exigir_editavel=False)
    resultado = await db.execute(
        select(PedidoAnexo)
        .where(PedidoAnexo.pedido_id == pedido_id)
        .order_by(PedidoAnexo.criado_em.asc(), PedidoAnexo.id.asc())
    )
    return list(resultado.scalars().all())


async def criar_anexo_pedido(pedido_id: int, arquivo: UploadFile, db: AsyncSession) -> PedidoAnexo:
    """
    Recebe upload multipart em streaming, valida assinatura e limites, gera miniatura WebP e persiste metadados.
    """
    await _obter_pedido_para_anexo(pedido_id, db, exigir_editavel=True)

    contagem = (
        await db.execute(select(func.count(PedidoAnexo.id)).where(PedidoAnexo.pedido_id == pedido_id))
    ).scalar_one()
    if contagem >= LIMITE_ANEXOS_POR_PEDIDO:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Limite máximo de {LIMITE_ANEXOS_POR_PEDIDO} anexos por pedido atingido.",
        )

    primeiro_chunk = await arquivo.read(CHUNK_LEITURA_BYTES)
    if not primeiro_chunk:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Arquivo vazio não pode ser enviado.",
        )

    tipo, extensao, mime_type = detectar_tipo_e_extensao(primeiro_chunk)
    limite_bytes = LIMITE_IMAGEM_BYTES if tipo == TipoAnexo.imagem else LIMITE_VIDEO_BYTES

    rel_arquivo = f"pedidos/{pedido_id}/{uuid4().hex}{extensao}"
    caminho_abs = resolver_caminho_upload(rel_arquivo)
    caminho_abs.parent.mkdir(parents=True, exist_ok=True)

    rel_miniatura: str | None = None
    caminho_miniatura_abs: Path | None = None
    tamanho_total = 0

    try:
        with caminho_abs.open("wb") as destino:
            chunk = primeiro_chunk
            while chunk:
                tamanho_total += len(chunk)
                if tamanho_total > limite_bytes:
                    limite_mb = limite_bytes // (1024 * 1024)
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=f"Arquivo excede o limite de {limite_mb} MB para {tipo.value}.",
                    )
                destino.write(chunk)
                chunk = await arquivo.read(CHUNK_LEITURA_BYTES)

        largura: int | None = None
        altura: int | None = None
        eh_capa = False

        if tipo == TipoAnexo.imagem:
            rel_miniatura = f"pedidos/{pedido_id}/thumbs/{uuid4().hex}.webp"
            caminho_miniatura_abs = resolver_caminho_upload(rel_miniatura)
            try:
                largura, altura = await asyncio.to_thread(
                    _gerar_miniatura_sincrona, caminho_abs, caminho_miniatura_abs
                )
            except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as exc:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Imagem inválida ou corrompida.",
                ) from exc

            capa_atual = (
                await db.execute(
                    select(PedidoAnexo.id)
                    .where(PedidoAnexo.pedido_id == pedido_id, PedidoAnexo.eh_capa.is_(True))
                    .limit(1)
                )
            ).scalar_one_or_none()
            eh_capa = capa_atual is None

        nome_bruto = Path(arquivo.filename or f"anexo{extensao}").name.strip()
        nome_original = (nome_bruto or f"anexo{extensao}")[:255]

        anexo = PedidoAnexo(
            pedido_id=pedido_id,
            tipo=tipo,
            nome_original=nome_original,
            mime_type=mime_type,
            tamanho_bytes=tamanho_total,
            caminho_arquivo=rel_arquivo,
            caminho_miniatura=rel_miniatura,
            largura=largura,
            altura=altura,
            eh_capa=eh_capa,
        )
        db.add(anexo)
        await db.commit()
        await db.refresh(anexo)
        return anexo
    except Exception:
        await db.rollback()
        remover_arquivos_fisicos([rel_arquivo, rel_miniatura])
        raise


async def definir_capa_anexo(pedido_id: int, anexo_id: int, db: AsyncSession) -> PedidoAnexo:
    """
    Define atomicamente uma imagem do pedido como capa removendo a marcação anterior antes do flush.
    """
    await _obter_pedido_para_anexo(pedido_id, db, exigir_editavel=True)
    anexo = await obter_anexo_para_entrega(pedido_id, anexo_id, db)

    if anexo.tipo != TipoAnexo.imagem:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Apenas imagens podem ser definidas como capa do pedido.",
        )

    await db.execute(
        update(PedidoAnexo)
        .where(PedidoAnexo.pedido_id == pedido_id, PedidoAnexo.eh_capa.is_(True))
        .values(eh_capa=False)
    )
    await db.flush()

    anexo.eh_capa = True
    await db.commit()
    await db.refresh(anexo)
    return anexo


async def excluir_anexo_pedido(pedido_id: int, anexo_id: int, db: AsyncSession) -> None:
    """
    Remove anexo do pedido, auto-promove a próxima imagem se era capa e limpa arquivos após o commit.
    """
    await _obter_pedido_para_anexo(pedido_id, db, exigir_editavel=True)
    anexo = await obter_anexo_para_entrega(pedido_id, anexo_id, db)

    caminhos = [anexo.caminho_arquivo, anexo.caminho_miniatura]
    era_capa = anexo.eh_capa

    await db.delete(anexo)
    await db.flush()

    if era_capa:
        proxima_imagem = (
            await db.execute(
                select(PedidoAnexo)
                .where(
                    PedidoAnexo.pedido_id == pedido_id,
                    PedidoAnexo.tipo == TipoAnexo.imagem,
                )
                .order_by(PedidoAnexo.criado_em.asc(), PedidoAnexo.id.asc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if proxima_imagem is not None:
            proxima_imagem.eh_capa = True

    await db.commit()
    remover_arquivos_fisicos(caminhos)


async def obter_anexo_para_entrega(pedido_id: int, anexo_id: int, db: AsyncSession) -> PedidoAnexo:
    """
    Busca um anexo específico pertencente ao pedido informado ou lança HTTP 404.
    """
    resultado = await db.execute(
        select(PedidoAnexo).where(PedidoAnexo.id == anexo_id, PedidoAnexo.pedido_id == pedido_id)
    )
    anexo = resultado.scalar_one_or_none()
    if not anexo:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Anexo não encontrado")
    return anexo
