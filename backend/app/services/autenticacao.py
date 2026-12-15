import logging
from datetime import UTC, datetime, timedelta

from fastapi import Depends, HTTPException, Request, Response, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db.session import obter_db
from app.models.usuario import Usuario

logger = logging.getLogger(__name__)

contexto_senha = CryptContext(
    schemes=["pbkdf2_sha256"],
    deprecated="auto",
    pbkdf2_sha256__default_rounds=29000,
)
esquema_oauth2 = OAuth2PasswordBearer(tokenUrl="autenticacao/entrar")
esquema_oauth2_opcional = OAuth2PasswordBearer(tokenUrl="autenticacao/entrar", auto_error=False)
NOME_COOKIE_MIDIA = "atividros_midia"


def verificar_senha(senha_plana: str, senha_hash: str) -> bool:
    """
    Verifica se a senha em texto plano corresponde ao hash armazenado.
    """
    return contexto_senha.verify(senha_plana, senha_hash)


def obter_hash_senha(senha: str) -> str:
    """
    Gera o hash seguro da senha utilizando pbkdf2_sha256.
    """
    return contexto_senha.hash(senha)


def criar_token_acesso(dados: dict, expira_delta: timedelta | None = None) -> str:
    """
    Cria um token JWT assinado com tempo de expiração configurável.
    """
    para_codificar = dados.copy()
    if expira_delta:
        expira = datetime.now(UTC) + expira_delta
    else:
        expira = datetime.now(UTC) + timedelta(minutes=settings.minutos_expiracao_token)
    para_codificar.update({"exp": expira})
    jwt_codificado = jwt.encode(para_codificar, settings.chave_secreta, algorithm=settings.algoritmo_jwt)
    return jwt_codificado


def criar_token_midia(nome_usuario: str, expira_delta: timedelta | None = None) -> str:
    """
    Cria um token JWT com escopo restrito 'midia' para consumo seguro via cookie HttpOnly em tags img/video.
    """
    return criar_token_acesso(
        dados={"sub": nome_usuario, "scope": "midia"},
        expira_delta=expira_delta,
    )


def definir_cookie_midia(response: Response, nome_usuario: str) -> None:
    """
    Define o cookie HttpOnly de mídia na resposta HTTP com os flags de segurança configurados.
    """
    token_midia = criar_token_midia(nome_usuario)
    response.set_cookie(
        key=NOME_COOKIE_MIDIA,
        value=token_midia,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        path="/",
        max_age=settings.minutos_expiracao_token * 60,
    )


def limpar_cookie_midia(response: Response) -> None:
    """
    Remove o cookie HttpOnly de mídia ao encerrar a sessão do usuário.
    """
    response.delete_cookie(
        key=NOME_COOKIE_MIDIA,
        path="/",
        samesite="lax",
        secure=settings.cookie_secure,
        httponly=True,
    )


async def obter_usuario_atual(
    token: str = Depends(esquema_oauth2),
    db: AsyncSession = Depends(obter_db),
) -> Usuario:
    """
    Decodifica o token Bearer JWT e retorna o usuário autenticado no banco.
    """
    excecao_credenciais = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Não foi possível validar as credenciais",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, settings.chave_secreta, algorithms=[settings.algoritmo_jwt])
        if payload.get("scope") == "midia":
            raise excecao_credenciais
        nome_usuario: str | None = payload.get("sub")
        if nome_usuario is None:
            raise excecao_credenciais
    except JWTError:
        raise excecao_credenciais

    resultado = await db.execute(select(Usuario).where(Usuario.nome_usuario == nome_usuario))
    usuario = resultado.scalar_one_or_none()

    if usuario is None:
        raise excecao_credenciais
    return usuario


async def obter_usuario_midia(
    request: Request,
    token_bearer: str | None = Depends(esquema_oauth2_opcional),
    db: AsyncSession = Depends(obter_db),
) -> Usuario:
    """
    Autentica leitura de mídia aceitando Bearer JWT padrão ou cookie HttpOnly restrito 'atividros_midia'.
    """
    excecao_credenciais = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Não foi possível validar as credenciais de mídia",
        headers={"WWW-Authenticate": "Bearer"},
    )
    token_cookie = request.cookies.get(NOME_COOKIE_MIDIA)
    token = token_bearer or token_cookie
    if not token:
        raise excecao_credenciais

    try:
        payload = jwt.decode(token, settings.chave_secreta, algorithms=[settings.algoritmo_jwt])
        if not token_bearer and payload.get("scope") != "midia":
            raise excecao_credenciais
        nome_usuario: str | None = payload.get("sub")
        if nome_usuario is None:
            raise excecao_credenciais
    except JWTError:
        raise excecao_credenciais

    resultado = await db.execute(select(Usuario).where(Usuario.nome_usuario == nome_usuario))
    usuario = resultado.scalar_one_or_none()

    if usuario is None:
        raise excecao_credenciais
    return usuario
