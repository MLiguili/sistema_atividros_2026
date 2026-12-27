from __future__ import annotations

import argparse
import os
from decimal import Decimal
from pathlib import Path

import httpx

from app.config import settings
from scripts.etl_molduras.atividros_api import (
    ClienteAtividrosAPI,
    aplicar_plano_carga,
    exportar_relatorios,
)
from scripts.etl_molduras.consolidador import (
    RegistroFonteMoldura,
    carregar_mapa_codigos,
    consolidar_registros,
    gerar_plano_carga,
)
from scripts.etl_molduras.fontes import (
    URL_MOLDUCAMP_PADRAO,
    URL_MOLDUSERV_PADRAO,
    URL_PDF_MOLDURARTE_PADRAO,
    coletar_molducamp_api,
    coletar_moldurarte_pdf,
    coletar_molduserv,
    ler_tabela_molducamp,
)


def criar_parser() -> argparse.ArgumentParser:
    """
    Constrói o parser CLI síncrono da Onda 9 com modo seguro --dry-run por padrão.
    """
    parser = argparse.ArgumentParser(
        prog="python -m scripts.etl_molduras.cli",
        description="ETL síncrono de molduras (Moldurarte PDF + Molducamp + Molduserv) para API do Atividros.",
    )
    grupo_modo = parser.add_mutually_exclusive_group()
    grupo_modo.add_argument(
        "--dry-run",
        action="store_true",
        default=False,
        help="Simula a carga e gera apenas os relatórios CSV/JSON (comportamento padrão).",
    )
    grupo_modo.add_argument(
        "--aplicar",
        action="store_true",
        default=False,
        help="Executa POST/PUT/foto na API do Atividros após gerar o plano.",
    )
    parser.add_argument(
        "--fontes",
        default="molducamp,molduserv,moldurarte",
        help="Fontes ativas separadas por vírgula (molducamp,molduserv,moldurarte).",
    )
    parser.add_argument(
        "--markup",
        type=Decimal,
        default=settings.etl_markup_padrao,
        help="Multiplicador de preço de venda aplicado em molduras novas (padrão: ETL_MARKUP_PADRAO).",
    )
    parser.add_argument("--tabela-molducamp", type=Path, default=None, help="CSV ou XLSX complementar de custos Molducamp.")
    parser.add_argument(
        "--pdf-moldurarte",
        default=URL_PDF_MOLDURARTE_PADRAO,
        help="Caminho local ou URL do catálogo PDF da Moldurarte.",
    )
    parser.add_argument("--mapa-codigos", type=Path, default=None, help="CSV opcional de aliases (origem,destino).")
    parser.add_argument(
        "--tamanho-barra-padrao",
        type=Decimal,
        default=Decimal("2.70"),
        help="Fallback de tamanho da barra em metros quando ausente nas fontes (padrão: 2.70).",
    )
    parser.add_argument("--estoque-minimo", type=int, default=5, help="Estoque mínimo para molduras novas (padrão: 5).")
    parser.add_argument(
        "--permitir-sem-preco",
        action="store_true",
        help="Libera cadastro com custo 0.00 quando o item estiver sem preço nas fontes.",
    )
    parser.add_argument("--atualizar-fotos", action="store_true", help="Sobrescreve foto oficial de molduras existentes.")
    parser.add_argument("--sem-fotos", action="store_true", help="Desabilita download/upload de fotos.")
    parser.add_argument("--limite", type=int, default=None, help="Limita quantidade de itens coletados/aplicados (smoke test).")
    parser.add_argument(
        "--api-url",
        default=os.getenv("ATIVIDROS_API_URL", "http://localhost:8000"),
        help="URL base da API do Atividros.",
    )
    parser.add_argument("--usuario", default=os.getenv("ATIVIDROS_USUARIO", "admin"), help="Usuário administrador.")
    parser.add_argument("--senha", default=os.getenv("ATIVIDROS_SENHA", "admin123"), help="Senha do usuário.")
    parser.add_argument("--sem-cache", action="store_true", help="Ignora cache local do PDF Moldurarte.")
    parser.add_argument("--cache-dir", type=Path, default=Path(".cache_etl"), help="Diretório do cache simples em disco.")
    parser.add_argument("--saida-dir", type=Path, default=Path("relatorios_etl"), help="Diretório de relatórios CSV/JSON.")
    return parser


def _coletar_registros_fontes(args: argparse.Namespace, http_client: httpx.Client) -> list[RegistroFonteMoldura]:
    """
    Executa os conectores solicitados sequencialmente mantendo controle explícito sobre o limite de coleta.
    """
    fontes_ativas = {f.strip().lower() for f in args.fontes.split(",") if f.strip()}
    registros: list[RegistroFonteMoldura] = []

    if "moldurarte" in fontes_ativas and args.pdf_moldurarte:
        registros.extend(
            coletar_moldurarte_pdf(
                fonte_pdf=args.pdf_moldurarte,
                client=http_client,
                cache_dir=args.cache_dir,
                sem_cache=args.sem_cache,
                limite=args.limite,
            )
        )
    if "molducamp" in fontes_ativas:
        registros.extend(coletar_molducamp_api(http_client, url_base=URL_MOLDUCAMP_PADRAO, limite=args.limite))
    if args.tabela_molducamp is not None:
        registros.extend(ler_tabela_molducamp(args.tabela_molducamp))
    if "molduserv" in fontes_ativas:
        registros.extend(coletar_molduserv(http_client, url_base=URL_MOLDUSERV_PADRAO, limite=args.limite))

    return registros


def executar_cli(
    argv: list[str] | None = None,
    http_client: httpx.Client | None = None,
    cliente_api: ClienteAtividrosAPI | None = None,
) -> int:
    """
    Orquestra coleta, consolidação, comparação contra a API do Atividros, carga opcional e relatórios.
    """
    parser = criar_parser()
    args = parser.parse_args(argv)
    if args.markup < Decimal("1.00"):
        parser.error("--markup deve ser maior ou igual a 1.00.")

    aplicar = bool(args.aplicar)
    modo = "aplicar" if aplicar else "dry_run"

    client_http_proprio = http_client is None
    sessao_http = http_client or httpx.Client(timeout=60.0, follow_redirects=True)

    api_proprio = cliente_api is None
    api_cli = cliente_api or ClienteAtividrosAPI(args.api_url, args.usuario, args.senha)

    try:
        registros = _coletar_registros_fontes(args, sessao_http)
        mapa = carregar_mapa_codigos(args.mapa_codigos)
        consolidadas, anomalias_cons = consolidar_registros(
            registros,
            tamanho_barra_padrao=args.tamanho_barra_padrao,
            mapa_codigos=mapa,
        )

        api_cli.autenticar()
        existentes = api_cli.listar_molduras()

        plano, anomalias_plano = gerar_plano_carga(
            consolidadas=consolidadas,
            existentes_atividros=existentes,
            markup=args.markup,
            permitir_sem_preco=args.permitir_sem_preco,
            atualizar_fotos=args.atualizar_fotos,
            sem_fotos=args.sem_fotos,
            estoque_minimo=args.estoque_minimo,
        )
        anomalias = [*anomalias_cons, *anomalias_plano]

        resumo_execucao: dict[str, int] | None = None
        if aplicar:
            resumo_execucao, anomalias_exec = aplicar_plano_carga(
                cliente_api=api_cli,
                plano=plano,
                http_download=sessao_http,
                estoque_minimo=args.estoque_minimo,
                limite=args.limite,
            )
            anomalias.extend(anomalias_exec)

        caminho_csv, caminho_json = exportar_relatorios(
            plano=plano,
            anomalias=anomalias,
            resumo_execucao=resumo_execucao,
            diretorio_saida=args.saida_dir,
            modo=modo,
        )
        print(f"ETL ({modo}) concluído: {len(plano)} itens no plano | {len(anomalias)} anomalias/alertas.")
        print(f"Relatórios: {caminho_csv} | {caminho_json}")
        return 0
    finally:
        if client_http_proprio:
            sessao_http.close()
        if api_proprio:
            api_cli.client.close()


if __name__ == "__main__":
    raise SystemExit(executar_cli())
