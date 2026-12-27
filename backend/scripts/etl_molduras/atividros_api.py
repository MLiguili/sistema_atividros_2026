from __future__ import annotations

import csv
import json
import mimetypes
import time
from datetime import datetime
from decimal import Decimal
from pathlib import Path

import httpx

from scripts.etl_molduras.consolidador import AnomaliaETL, ItemPlanoCarga, arredondar_2


class ClienteAtividrosAPI:
    """
    Cliente HTTP síncrono autenticado para ingestão segura e idempotente de molduras no Atividros.
    """

    def __init__(
        self,
        base_url: str,
        usuario: str,
        senha: str,
        client: httpx.Client | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.usuario = usuario
        self.senha = senha
        self._client_proprio = client is None
        self.client = client or httpx.Client(base_url=self.base_url, timeout=30.0)
        self.token: str = ""

    def __enter__(self) -> ClienteAtividrosAPI:
        return self

    def __exit__(self, *args: object) -> None:
        if self._client_proprio:
            self.client.close()

    def _headers(self) -> dict[str, str]:
        """
        Retorna cabeçalho Bearer JWT quando autenticado.
        """
        if not self.token:
            return {}
        return {"Authorization": f"Bearer {self.token}"}

    def autenticar(self) -> str:
        """
        Autentica via POST /autenticacao/entrar e armazena o token JWT para as operações seguintes.
        """
        resp = self.client.post(
            f"{self.base_url}/autenticacao/entrar",
            data={"username": self.usuario, "password": self.senha},
        )
        resp.raise_for_status()
        self.token = str(resp.json()["token_acesso"])
        return self.token

    def listar_molduras(self) -> list[dict]:
        """
        Lista todas as molduras atualmente cadastradas no Atividros com 1 único GET.
        """
        resp = self.client.get(f"{self.base_url}/estoque/molduras", headers=self._headers())
        resp.raise_for_status()
        return list(resp.json())

    def criar_moldura(self, payload: dict) -> dict:
        """
        Cria uma moldura nova via POST /estoque/molduras.
        """
        resp = self.client.post(
            f"{self.base_url}/estoque/molduras",
            headers=self._headers(),
            json=payload,
        )
        resp.raise_for_status()
        return dict(resp.json())

    def atualizar_custo_moldura(self, moldura_id: int, preco_custo: Decimal) -> dict:
        """
        Atualiza EXCLUSIVAMENTE preco_custo de moldura existente via PUT /estoque/molduras/{id}.
        """
        resp = self.client.put(
            f"{self.base_url}/estoque/molduras/{moldura_id}",
            headers=self._headers(),
            json={"preco_custo": str(arredondar_2(preco_custo))},
        )
        resp.raise_for_status()
        return dict(resp.json())

    def enviar_foto_moldura(
        self,
        moldura_id: int,
        conteudo: bytes,
        nome_arquivo: str = "moldura.jpg",
        content_type: str = "image/jpeg",
    ) -> dict:
        """
        Envia foto oficial da moldura via POST /estoque/molduras/{id}/foto (gera miniatura WebP #45).
        """
        resp = self.client.post(
            f"{self.base_url}/estoque/molduras/{moldura_id}/foto",
            headers=self._headers(),
            files={"arquivo": (nome_arquivo, conteudo, content_type)},
        )
        resp.raise_for_status()
        return dict(resp.json())


def _baixar_bytes_imagem(url_foto: str, http_download: httpx.Client) -> tuple[bytes, str, str]:
    """
    Baixa bytes, nome de arquivo e content-type de imagem remota para upload no Atividros.
    """
    resp = http_download.get(url_foto)
    resp.raise_for_status()
    caminho_url = Path(url_foto.split("?")[0]).name or "moldura.jpg"
    content_type = resp.headers.get("content-type", "").split(";")[0].strip()
    if not content_type:
        content_type = mimetypes.guess_type(caminho_url)[0] or "image/jpeg"
    return resp.content, caminho_url, content_type


def aplicar_plano_carga(
    cliente_api: ClienteAtividrosAPI,
    plano: list[ItemPlanoCarga],
    http_download: httpx.Client | None = None,
    pausa_s: float = 0.05,
    estoque_minimo: int = 5,
    limite: int | None = None,
) -> tuple[dict[str, int], list[AnomaliaETL]]:
    """
    Executa sequencialmente criações, atualizações exclusivas de preco_custo e uploads idempotentes de foto.
    """
    resumo = {
        "criadas": 0,
        "custos_atualizados": 0,
        "ignoradas": 0,
        "fotos_enviadas": 0,
        "erros_foto": 0,
        "erros_api": 0,
        "bloqueadas": 0,
    }
    anomalias_execucao: list[AnomaliaETL] = []
    client_dl = http_download or cliente_api.client
    aplicadas = 0

    for item in plano:
        if item.acao.startswith("BLOQUEADO"):
            resumo["bloqueadas"] += 1
            continue

        if item.acao == "IGNORAR_SEM_MUDANCA" and not item.enviar_foto:
            resumo["ignoradas"] += 1
            continue

        if limite is not None and aplicadas >= limite:
            break

        if pausa_s > 0 and aplicadas > 0:
            time.sleep(pausa_s)

        try:
            if item.acao == "CRIAR":
                m = item.moldura
                payload = {
                    "codigo": m.codigo,
                    "cor": m.cor,
                    "marca": m.marca,
                    "largura_barra": str(m.largura_barra_cm),
                    "tamanho_barra": str(m.tamanho_barra_m),
                    "preco_custo": str(item.preco_custo_novo or Decimal("0.00")),
                    "preco_venda": str(item.preco_venda_novo or Decimal("0.00")),
                    "quantidade": 0,
                    "estoque_minimo": estoque_minimo,
                }
                criada = cliente_api.criar_moldura(payload)
                item.moldura_id = int(criada["id"])
                resumo["criadas"] += 1
                aplicadas += 1
            elif item.acao == "ATUALIZAR_CUSTO":
                assert item.moldura_id is not None and item.preco_custo_novo is not None
                cliente_api.atualizar_custo_moldura(item.moldura_id, item.preco_custo_novo)
                resumo["custos_atualizados"] += 1
                aplicadas += 1
            else:
                resumo["ignoradas"] += 1
        except Exception as erro:
            resumo["erros_api"] += 1
            anomalias_execucao.append(
                AnomaliaETL(
                    codigo=item.moldura.codigo,
                    tipo="ERRO_API",
                    fonte="atividros",
                    detalhe=str(erro),
                )
            )
            continue

        if item.enviar_foto and item.moldura_id is not None and item.moldura.url_foto:
            try:
                conteudo, nome_arq, ctype = _baixar_bytes_imagem(item.moldura.url_foto, client_dl)
                cliente_api.enviar_foto_moldura(item.moldura_id, conteudo, nome_arq, ctype)
                item.foto_enviada = True
                resumo["fotos_enviadas"] += 1
            except Exception as erro_foto:
                resumo["erros_foto"] += 1
                item.alertas.append("ERRO_FOTO")
                anomalias_execucao.append(
                    AnomaliaETL(
                        codigo=item.moldura.codigo,
                        tipo="ERRO_FOTO",
                        fonte="atividros",
                        detalhe=f"Falha no download/upload da foto: {erro_foto}",
                    )
                )

    return resumo, anomalias_execucao


def exportar_relatorios(
    plano: list[ItemPlanoCarga],
    anomalias: list[AnomaliaETL],
    resumo_execucao: dict[str, int] | None,
    diretorio_saida: Path,
    modo: str,
) -> tuple[Path, Path]:
    """
    Grava relatórios auditáveis datados em CSV e JSON contendo plano, comparativo de preços e anomalias.
    """
    diretorio_saida.mkdir(parents=True, exist_ok=True)
    carimbo = datetime.now().strftime("%Y%m%d_%H%M%S")
    caminho_csv = diretorio_saida / f"etl_molduras_{carimbo}_{modo}.csv"
    caminho_json = diretorio_saida / f"etl_molduras_{carimbo}_{modo}.json"

    contagem_plano: dict[str, int] = {}
    for item in plano:
        contagem_plano[item.acao] = contagem_plano.get(item.acao, 0) + 1

    payload_json = {
        "modo": modo,
        "gerado_em": datetime.now().isoformat(),
        "resumo_plano": contagem_plano,
        "resumo_execucao": resumo_execucao or {},
        "total_itens": len(plano),
        "total_anomalias": len(anomalias),
        "itens": [
            {
                "codigo": it.moldura.codigo,
                "acao": it.acao,
                "moldura_id": it.moldura_id,
                "cor": it.moldura.cor,
                "marca": it.moldura.marca,
                "largura_barra_cm": str(it.moldura.largura_barra_cm) if it.moldura.largura_barra_cm else None,
                "tamanho_barra_m": str(it.moldura.tamanho_barra_m) if it.moldura.tamanho_barra_m else None,
                "preco_custo_atual": str(it.preco_custo_atual) if it.preco_custo_atual is not None else None,
                "preco_custo_novo": str(it.preco_custo_novo) if it.preco_custo_novo is not None else None,
                "preco_venda_novo": str(it.preco_venda_novo) if it.preco_venda_novo is not None else None,
                "variacao_pct": str(it.variacao_pct) if it.variacao_pct is not None else None,
                "preco_molducamp": str(it.moldura.preco_molducamp) if it.moldura.preco_molducamp is not None else None,
                "preco_molduserv": str(it.moldura.preco_molduserv) if it.moldura.preco_molduserv is not None else None,
                "diferenca_pct_fontes": (
                    str(it.moldura.diferenca_pct_fontes) if it.moldura.diferenca_pct_fontes is not None else None
                ),
                "enviar_foto": it.enviar_foto,
                "foto_enviada": it.foto_enviada,
                "fontes": it.moldura.fontes,
                "alertas": it.alertas,
                "motivo": it.motivo,
            }
            for it in plano
        ],
        "anomalias": [
            {"codigo": a.codigo, "tipo": a.tipo, "fonte": a.fonte, "detalhe": a.detalhe}
            for a in anomalias
        ],
    }

    caminho_json.write_text(json.dumps(payload_json, ensure_ascii=False, indent=2), encoding="utf-8")

    with caminho_csv.open("w", encoding="utf-8-sig", newline="") as arq:
        campos = [
            "codigo",
            "acao",
            "moldura_id",
            "cor",
            "marca",
            "largura_barra_cm",
            "tamanho_barra_m",
            "preco_custo_atual",
            "preco_custo_novo",
            "preco_venda_novo",
            "variacao_pct",
            "preco_molducamp",
            "preco_molduserv",
            "diferenca_pct_fontes",
            "enviar_foto",
            "foto_enviada",
            "fontes",
            "alertas",
            "motivo",
        ]
        writer = csv.DictWriter(arq, fieldnames=campos, delimiter=";")
        writer.writeheader()
        for row in payload_json["itens"]:
            linha_csv = dict(row)
            linha_csv["fontes"] = ",".join(row["fontes"])
            linha_csv["alertas"] = ",".join(row["alertas"])
            writer.writerow(linha_csv)

    return caminho_csv, caminho_json
