import json
from decimal import Decimal
from typing import Annotated

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode


class Settings(BaseSettings):
    """
    Configurações centrais da aplicação carregadas a partir de variáveis de ambiente.
    """

    database_url: str = "sqlite+aiosqlite:///./atividros.db"
    chave_secreta: str = "sua_chave_secreta_super_segura_aqui"
    algoritmo_jwt: str = "HS256"
    minutos_expiracao_token: int = 60 * 24
    debug: bool = True
    cors_origins: Annotated[list[str], NoDecode] = ["http://localhost:5173"]
    log_level: str = "INFO"
    validade_orcamento_dias_uteis: int = Field(default=5, ge=1, le=365)
    upload_dir: str = "./uploads"
    cookie_secure: bool = False
    serra_kerf_cm: Decimal = Field(default=Decimal("0.05"), ge=Decimal("0"))
    folga_encaixe_cm: Decimal = Field(default=Decimal("0.05"), ge=Decimal("0"))
    limiar_ponta_aproveitavel_cm: Decimal = Field(default=Decimal("30.00"), ge=Decimal("0"))
    etl_markup_padrao: Decimal = Field(default=Decimal("3.00"), ge=Decimal("1.00"))

    model_config = {"env_file": ".env"}

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, valor: object) -> list[str]:
        """
        Converte uma lista, JSON array ou string separada por vírgulas em lista de origens CORS.
        """
        if isinstance(valor, list):
            return [str(item).strip() for item in valor if str(item).strip()]
        if isinstance(valor, str):
            texto = valor.strip()
            if not texto:
                return []
            if texto.startswith("["):
                carregado = json.loads(texto)
                if isinstance(carregado, list):
                    return [str(item).strip() for item in carregado if str(item).strip()]
            return [parte.strip() for parte in texto.split(",") if parte.strip()]
        raise ValueError("cors_origins deve ser uma lista ou string separada por vírgulas")


settings = Settings()
