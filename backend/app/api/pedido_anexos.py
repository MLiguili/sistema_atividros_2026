from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import obter_db
from app.models.pedido import TipoAnexo
from app.schemas.pedido import RespostaPedidoAnexo
from app.services.anexos import (
    criar_anexo_pedido,
    definir_capa_anexo,
    excluir_anexo_pedido,
    listar_anexos_pedido,
    obter_anexo_para_entrega,
    resolver_caminho_upload,
)
from app.services.autenticacao import obter_usuario_atual, obter_usuario_midia

router = APIRouter(prefix="/pedidos/{pedido_id}/anexos", tags=["pedido-anexos"])

_HEADERS_MIDIA = {
    "Cache-Control": "private, max-age=86400",
    "X-Content-Type-Options": "nosniff",
}


@router.get("", response_model=list[RespostaPedidoAnexo])
async def listar_anexos(
    pedido_id: int,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Lista os metadados de todos os anexos de imagem e vídeo de um pedido.
    """
    return await listar_anexos_pedido(pedido_id, db)


@router.post("", response_model=RespostaPedidoAnexo, status_code=status.HTTP_201_CREATED)
async def enviar_anexo(
    pedido_id: int,
    arquivo: UploadFile = File(...),
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Faz upload de imagem (JPG/PNG/WebP até 10 MB) ou vídeo (MP4/MOV/WebM até 30 MB) para o pedido.
    """
    return await criar_anexo_pedido(pedido_id, arquivo, db)


@router.patch("/{anexo_id}/capa", response_model=RespostaPedidoAnexo)
async def definir_capa(
    pedido_id: int,
    anexo_id: int,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Define a imagem especificada como capa oficial do pedido (exibida no Modo TV).
    """
    return await definir_capa_anexo(pedido_id, anexo_id, db)


@router.delete("/{anexo_id}", status_code=status.HTTP_204_NO_CONTENT)
async def excluir_anexo(
    pedido_id: int,
    anexo_id: int,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_atual),
):
    """
    Exclui o anexo do pedido e promove automaticamente a próxima imagem se era a capa.
    """
    await excluir_anexo_pedido(pedido_id, anexo_id, db)


@router.get("/{anexo_id}/miniatura")
async def baixar_miniatura_anexo(
    pedido_id: int,
    anexo_id: int,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_midia),
):
    """
    Entrega a miniatura WebP otimizada de um anexo de imagem via cookie de mídia ou Bearer.
    """
    anexo = await obter_anexo_para_entrega(pedido_id, anexo_id, db)
    if anexo.tipo != TipoAnexo.imagem or not anexo.caminho_miniatura:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Miniatura disponível apenas para anexos de imagem",
        )

    caminho = resolver_caminho_upload(anexo.caminho_miniatura)
    if not caminho.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Arquivo da miniatura não encontrado",
        )

    return FileResponse(
        path=caminho,
        media_type="image/webp",
        headers=_HEADERS_MIDIA,
    )


@router.get("/{anexo_id}/arquivo")
async def baixar_arquivo_anexo(
    pedido_id: int,
    anexo_id: int,
    db: AsyncSession = Depends(obter_db),
    _=Depends(obter_usuario_midia),
):
    """
    Entrega o arquivo original (imagem ou vídeo com suporte a Range 206) de um anexo do pedido.
    """
    anexo = await obter_anexo_para_entrega(pedido_id, anexo_id, db)
    caminho = resolver_caminho_upload(anexo.caminho_arquivo)
    if not caminho.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Arquivo do anexo não encontrado",
        )

    return FileResponse(
        path=caminho,
        media_type=anexo.mime_type,
        filename=anexo.nome_original,
        content_disposition_type="inline",
        headers=_HEADERS_MIDIA,
    )
