from __future__ import annotations

import csv
import re
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from pathlib import Path

DUAS_CASAS = Decimal("0.01")
CEM = Decimal("100")
LIMIAR_VARIACAO_ALTA_PCT = Decimal("50.00")

_PREFIXOS_CODIGO = re.compile(r"^(?:REF|COD|CODIGO|MOLDURA|PERFIL)[\s.:/_-]+", re.IGNORECASE)
_SEPARADORES_CODIGO = re.compile(r"[\s/_]+")
_NAO_ALNUM = re.compile(r"[^A-Z0-9]")
_BLOCOS_DIGITOS = re.compile(r"\d+")


def arredondar_2(valor: Decimal) -> Decimal:
    """
    Arredonda um Decimal para 2 casas decimais usando ROUND_HALF_UP.
    """
    return valor.quantize(DUAS_CASAS, rounding=ROUND_HALF_UP)


def parsear_decimal(bruto: object) -> Decimal | None:
    """
    Converte strings numéricas PT-BR ou EN em Decimal seguro sem usar float.
    """
    if bruto is None or isinstance(bruto, bool):
        return None
    if isinstance(bruto, Decimal):
        return bruto
    if isinstance(bruto, int):
        return Decimal(bruto)
    texto = str(bruto).strip()
    if not texto:
        return None
    limpo = re.sub(r"[R$\s]", "", texto)
    if "," in limpo and "." in limpo:
        if limpo.rfind(",") > limpo.rfind("."):
            limpo = limpo.replace(".", "").replace(",", ".")
        else:
            limpo = limpo.replace(",", "")
    elif "," in limpo:
        limpo = limpo.replace(",", ".")
    try:
        return Decimal(limpo)
    except InvalidOperation:
        return None


def normalizar_codigo(bruto: str) -> tuple[str, str, str]:
    """
    Gera (codigo_exibicao, chave_estrita, chave_flexivel) a partir de um código bruto.
    """
    texto = str(bruto or "").strip().upper()
    while True:
        proximo = _PREFIXOS_CODIGO.sub("", texto).strip()
        if proximo == texto:
            break
        texto = proximo

    codigo_exibicao = _SEPARADORES_CODIGO.sub("-", texto).strip("-")[:50]
    chave_estrita = _NAO_ALNUM.sub("", codigo_exibicao)
    sem_zeros = _BLOCOS_DIGITOS.sub(lambda m: str(int(m.group(0))), codigo_exibicao)
    chave_flexivel = _NAO_ALNUM.sub("", sem_zeros)
    return codigo_exibicao, chave_estrita, chave_flexivel


def carregar_mapa_codigos(caminho: Path | None) -> dict[str, str]:
    """
    Carrega arquivo CSV opcional de aliases (origem -> destino) para resolver ambiguidades.
    """
    if caminho is None or not caminho.exists():
        return {}
    mapa: dict[str, str] = {}
    with caminho.open("r", encoding="utf-8-sig", newline="") as arq:
        amostra = arq.read(1024)
        arq.seek(0)
        delimitador = ";" if amostra.count(";") > amostra.count(",") else ","
        leitor = csv.DictReader(arq, delimiter=delimitador)
        for linha in leitor:
            chaves_norm = {str(k or "").strip().lower(): str(v or "").strip() for k, v in linha.items()}
            origem = chaves_norm.get("origem") or chaves_norm.get("alias") or chaves_norm.get("de") or ""
            destino = (
                chaves_norm.get("destino")
                or chaves_norm.get("codigo")
                or chaves_norm.get("para")
                or ""
            )
            if origem and destino:
                cod_orig, _, _ = normalizar_codigo(origem)
                cod_dest, _, _ = normalizar_codigo(destino)
                if cod_orig and cod_dest:
                    mapa[cod_orig] = cod_dest
    return mapa


@dataclass
class RegistroFonteMoldura:
    """
    Registro bruto normalizável coletado de uma das fontes do ETL.
    """

    fonte: str
    codigo_bruto: str
    largura_barra_cm: Decimal | None = None
    tamanho_barra_m: Decimal | None = None
    cor: str | None = None
    marca: str | None = None
    url_foto: str | None = None
    preco_bruto: Decimal | None = None
    unidade_preco: str = "metro"
    qtd_barras_pacote: int | None = None
    metros_pacote: Decimal | None = None
    eh_fabricante_moldurarte: bool = False


@dataclass
class AnomaliaETL:
    """
    Ocorrência auditável detectada durante normalização, matching, conversão ou carga.
    """

    codigo: str
    tipo: str
    fonte: str
    detalhe: str


@dataclass
class MolduraConsolidada:
    """
    Representação consolidada de uma moldura após fusão multi-fonte e conversão para R$/m.
    """

    codigo: str
    chave_estrita: str
    chave_flexivel: str
    cor: str
    marca: str | None
    largura_barra_cm: Decimal | None
    tamanho_barra_m: Decimal | None
    url_foto: str | None
    preco_custo: Decimal | None
    preco_molducamp: Decimal | None = None
    preco_molduserv: Decimal | None = None
    diferenca_pct_fontes: Decimal | None = None
    fontes: list[str] = field(default_factory=list)
    avisos: list[str] = field(default_factory=list)


@dataclass
class ItemPlanoCarga:
    """
    Decisão auditável do plano de carga (--dry-run ou --aplicar) para uma moldura.
    """

    moldura: MolduraConsolidada
    acao: str
    moldura_id: int | None = None
    preco_custo_atual: Decimal | None = None
    preco_custo_novo: Decimal | None = None
    preco_venda_novo: Decimal | None = None
    variacao_pct: Decimal | None = None
    enviar_foto: bool = False
    motivo: str = ""
    alertas: list[str] = field(default_factory=list)
    foto_enviada: bool = False


def converter_custo_para_metro(
    valor: Decimal | None,
    unidade: str,
    tamanho_barra_m: Decimal | None,
    qtd_barras_pacote: int | None = None,
    metros_pacote: Decimal | None = None,
) -> tuple[Decimal | None, str | None]:
    """
    Converte preço em metro, barra ou pacote/caixa para R$/m em Decimal com ROUND_HALF_UP.
    """
    if valor is None or valor <= Decimal("0"):
        return None, "SEM_PRECO"

    un = (unidade or "metro").strip().lower()
    if un in {"metro", "m", "ml", "metro_linear"}:
        return arredondar_2(valor), None

    if un in {"barra", "bar", "un", "unidade"}:
        if tamanho_barra_m is None or tamanho_barra_m <= Decimal("0"):
            return None, "SEM_TAMANHO_BARRA"
        return arredondar_2(valor / tamanho_barra_m), None

    if un in {"pacote", "caixa", "cx", "pct"}:
        divisor: Decimal | None = None
        if metros_pacote is not None and metros_pacote > Decimal("0"):
            divisor = metros_pacote
        elif (
            qtd_barras_pacote is not None
            and qtd_barras_pacote > 0
            and tamanho_barra_m is not None
            and tamanho_barra_m > Decimal("0")
        ):
            divisor = Decimal(qtd_barras_pacote) * tamanho_barra_m

        if divisor is None or divisor <= Decimal("0"):
            return None, "UNIDADE_INVALIDA"
        return arredondar_2(valor / divisor), None

    return None, "UNIDADE_INVALIDA"


def _prioridade_fonte(fonte: str) -> int:
    """
    Retorna ordem de prioridade base da fonte (menor índice = maior prioridade para catálogo).
    """
    ordem = {
        "moldurarte": 0,
        "molducamp": 1,
        "molducamp_tabela": 2,
        "molduserv": 3,
    }
    return ordem.get(fonte, 9)


def _eh_fonte_molducamp(fonte: str) -> bool:
    """
    Indica se o registro pertence ao ecossistema Molducamp.
    """
    return fonte in {"molducamp", "molducamp_tabela"}


def _escolher_primeiro_valido(registros: list[RegistroFonteMoldura], ordem_fontes: list[str], campo: str):
    """
    Seleciona o primeiro atributo não vazio seguindo a lista ordenada de fontes.
    """
    ordenados = sorted(
        registros,
        key=lambda r: ordem_fontes.index(r.fonte) if r.fonte in ordem_fontes else 99,
    )
    for reg in ordenados:
        val = getattr(reg, campo, None)
        if val is not None and str(val).strip() != "":
            return val
    return None


def consolidar_registros(
    registros: list[RegistroFonteMoldura],
    tamanho_barra_padrao: Decimal = Decimal("2.70"),
    mapa_codigos: dict[str, str] | None = None,
) -> tuple[list[MolduraConsolidada], list[AnomaliaETL]]:
    """
    Normaliza códigos, detecta colisões/ambiguidades, consolida atributos e calcula preco_custo (R$/m).
    """
    mapa = mapa_codigos or {}
    anomalias: list[AnomaliaETL] = []

    preparados: list[tuple[RegistroFonteMoldura, str, str, str]] = []
    por_fonte_estrita: dict[tuple[str, str], set[str]] = {}
    estrita_para_codigos: dict[str, set[str]] = {}
    flex_para_estritas: dict[str, set[str]] = {}

    for reg in registros:
        cod_exib, ch_est, ch_flex = normalizar_codigo(reg.codigo_bruto)
        if not cod_exib or not ch_est:
            anomalias.append(
                AnomaliaETL(
                    codigo=reg.codigo_bruto or "<vazio>",
                    tipo="CODIGO_INVALIDO",
                    fonte=reg.fonte,
                    detalhe="Registro ignorado por possuir código vazio ou inválido.",
                )
            )
            continue

        if cod_exib in mapa:
            cod_exib, ch_est, ch_flex = normalizar_codigo(mapa[cod_exib])

        preparados.append((reg, cod_exib, ch_est, ch_flex))
        por_fonte_estrita.setdefault((reg.fonte, ch_est), set()).add(cod_exib)
        estrita_para_codigos.setdefault(ch_est, set()).add(cod_exib)
        flex_para_estritas.setdefault(ch_flex, set()).add(ch_est)

    chaves_ambiguas: set[str] = set()
    for (_, ch_est), cods in por_fonte_estrita.items():
        if len(cods) > 1:
            chaves_ambiguas.add(ch_est)
    for ch_flex, estritas in flex_para_estritas.items():
        if len(estritas) > 1:
            chaves_ambiguas.update(estritas)

    grupos: dict[str, list[tuple[RegistroFonteMoldura, str, str, str]]] = {}
    for item in preparados:
        _, cod_exib, ch_est, _ = item
        chave_grupo = f"AMBIGUO:{cod_exib}" if ch_est in chaves_ambiguas else ch_est
        grupos.setdefault(chave_grupo, []).append(item)

    consolidadas: list[MolduraConsolidada] = []
    for chave_grupo, itens in grupos.items():
        regs = [it[0] for it in itens]
        codigos_grupo = [it[1] for it in itens]
        ch_est = itens[0][2]
        ch_flex = itens[0][3]
        eh_ambigua = chave_grupo.startswith("AMBIGUO:")

        melhor_idx = min(range(len(regs)), key=lambda idx: (_prioridade_fonte(regs[idx].fonte), codigos_grupo[idx]))
        codigo_canonico = codigos_grupo[melhor_idx]
        avisos: list[str] = []

        if eh_ambigua:
            avisos.append("AMBIGUIDADE_CODIGO")
            anomalias.append(
                AnomaliaETL(
                    codigo=codigo_canonico,
                    tipo="AMBIGUIDADE_CODIGO",
                    fonte=",".join(sorted({r.fonte for r in regs})),
                    detalhe=(
                        f"Colisão de código normalizado/zeros à esquerda detectada para '{codigo_canonico}'. "
                        "Use --mapa-codigos CSV para mapear manualmente."
                    ),
                )
            )

        ordem_dimensao = ["moldurarte", "molducamp", "molducamp_tabela", "molduserv"]
        largura_barra = _escolher_primeiro_valido(regs, ordem_dimensao, "largura_barra_cm")
        tamanho_barra = _escolher_primeiro_valido(regs, ordem_dimensao, "tamanho_barra_m")
        if tamanho_barra is None and tamanho_barra_padrao > Decimal("0"):
            tamanho_barra = arredondar_2(tamanho_barra_padrao)
            avisos.append("TAMANHO_BARRA_ASSUMIDO")
            anomalias.append(
                AnomaliaETL(
                    codigo=codigo_canonico,
                    tipo="TAMANHO_BARRA_ASSUMIDO",
                    fonte=",".join(sorted({r.fonte for r in regs})),
                    detalhe=f"Tamanho de barra ausente nas fontes; assumido padrão {tamanho_barra} m.",
                )
            )

        cor_escolhida = _escolher_primeiro_valido(
            regs, ["molducamp", "molducamp_tabela", "moldurarte", "molduserv"], "cor"
        )
        cor_final = (str(cor_escolhida).strip() if cor_escolhida else "Não informada")[:50]
        if not cor_escolhida:
            avisos.append("COR_ASSUMIDA")

        eh_moldurarte = any(
            r.eh_fabricante_moldurarte or r.fonte == "moldurarte" or "moldurarte" in (r.marca or "").lower()
            for r in regs
        )
        if eh_moldurarte:
            marca_final = "Moldurarte"
        else:
            marca_bruta = _escolher_primeiro_valido(
                regs, ["molducamp", "molducamp_tabela", "molduserv", "moldurarte"], "marca"
            )
            marca_final = str(marca_bruta).strip()[:100] if marca_bruta else None

        url_foto = _escolher_primeiro_valido(
            regs, ["molducamp", "molduserv", "moldurarte", "molducamp_tabela"], "url_foto"
        )

        precos_molducamp: list[Decimal] = []
        precos_molduserv: list[Decimal] = []
        precos_todos: list[Decimal] = []

        for reg in regs:
            if reg.preco_bruto is None:
                continue
            tam_conv = reg.tamanho_barra_m if (reg.tamanho_barra_m and reg.tamanho_barra_m > 0) else tamanho_barra
            custo_m, err_conv = converter_custo_para_metro(
                reg.preco_bruto,
                reg.unidade_preco,
                tam_conv,
                reg.qtd_barras_pacote,
                reg.metros_pacote,
            )
            if err_conv in {"SEM_TAMANHO_BARRA", "UNIDADE_INVALIDA"}:
                anomalias.append(
                    AnomaliaETL(
                        codigo=codigo_canonico,
                        tipo=err_conv,
                        fonte=reg.fonte,
                        detalhe=f"Não foi possível converter preço '{reg.preco_bruto}' ({reg.unidade_preco}).",
                    )
                )
            elif custo_m is not None:
                precos_todos.append(custo_m)
                if _eh_fonte_molducamp(reg.fonte):
                    precos_molducamp.append(custo_m)
                elif reg.fonte == "molduserv":
                    precos_molduserv.append(custo_m)

        preco_mc = max(precos_molducamp) if precos_molducamp else None
        preco_ms = max(precos_molduserv) if precos_molduserv else None
        preco_custo = max(precos_todos) if precos_todos else None

        diff_pct: Decimal | None = None
        if preco_mc is not None and preco_ms is not None and min(preco_mc, preco_ms) > Decimal("0"):
            menor = min(preco_mc, preco_ms)
            maior = max(preco_mc, preco_ms)
            diff_pct = arredondar_2(((maior - menor) / menor) * CEM)

        consolidadas.append(
            MolduraConsolidada(
                codigo=codigo_canonico,
                chave_estrita=ch_est,
                chave_flexivel=ch_flex,
                cor=cor_final,
                marca=marca_final,
                largura_barra_cm=arredondar_2(largura_barra) if largura_barra is not None else None,
                tamanho_barra_m=arredondar_2(tamanho_barra) if tamanho_barra is not None else None,
                url_foto=str(url_foto).strip() if url_foto else None,
                preco_custo=preco_custo,
                preco_molducamp=preco_mc,
                preco_molduserv=preco_ms,
                diferenca_pct_fontes=diff_pct,
                fontes=sorted({r.fonte for r in regs}),
                avisos=avisos,
            )
        )

    consolidadas.sort(key=lambda m: m.codigo)
    return consolidadas, anomalias


def gerar_plano_carga(
    consolidadas: list[MolduraConsolidada],
    existentes_atividros: list[dict],
    markup: Decimal = Decimal("3.00"),
    permitir_sem_preco: bool = False,
    atualizar_fotos: bool = False,
    sem_fotos: bool = False,
    estoque_minimo: int = 5,
) -> tuple[list[ItemPlanoCarga], list[AnomaliaETL]]:
    """
    Cruza molduras consolidadas com o catálogo atual do Atividros e monta o plano determinístico de carga.
    """
    if markup < Decimal("1.00"):
        raise ValueError("O markup deve ser maior ou igual a 1.00.")

    por_exato: dict[str, dict] = {}
    por_estrita: dict[str, list[dict]] = {}
    por_flexivel: dict[str, list[dict]] = {}

    for m_db in existentes_atividros:
        cod_db, ch_est, ch_flex = normalizar_codigo(m_db.get("codigo", ""))
        if cod_db:
            por_exato[cod_db] = m_db
        if ch_est:
            por_estrita.setdefault(ch_est, []).append(m_db)
        if ch_flex:
            por_flexivel.setdefault(ch_flex, []).append(m_db)

    plano: list[ItemPlanoCarga] = []
    anomalias: list[AnomaliaETL] = []

    for mold in consolidadas:
        if "AMBIGUIDADE_CODIGO" in mold.avisos:
            plano.append(
                ItemPlanoCarga(
                    moldura=mold,
                    acao="BLOQUEADO_AMBIGUIDADE",
                    motivo="Ambiguidade detectada entre fontes de entrada.",
                    alertas=list(mold.avisos),
                )
            )
            continue

        match_db: dict | None = por_exato.get(mold.codigo)
        if match_db is None:
            candidatos_estrita = por_estrita.get(mold.chave_estrita, [])
            if len(candidatos_estrita) == 1:
                match_db = candidatos_estrita[0]
            elif len(candidatos_estrita) > 1:
                msg = f"Colisão de {len(candidatos_estrita)} registros no Atividros para chave {mold.chave_estrita}."
                anomalias.append(
                    AnomaliaETL(codigo=mold.codigo, tipo="AMBIGUIDADE_CODIGO", fonte="atividros", detalhe=msg)
                )
                plano.append(
                    ItemPlanoCarga(
                        moldura=mold,
                        acao="BLOQUEADO_AMBIGUIDADE",
                        motivo=msg,
                        alertas=["AMBIGUIDADE_CODIGO"],
                    )
                )
                continue
            else:
                candidatos_flex = por_flexivel.get(mold.chave_flexivel, [])
                if candidatos_flex:
                    cods_db = ", ".join(c.get("codigo", "?") for c in candidatos_flex)
                    msg = f"Match apenas flexível com '{cods_db}' no Atividros; confirme manualmente."
                    anomalias.append(
                        AnomaliaETL(codigo=mold.codigo, tipo="AMBIGUIDADE_CODIGO", fonte="atividros", detalhe=msg)
                    )
                    plano.append(
                        ItemPlanoCarga(
                            moldura=mold,
                            acao="BLOQUEADO_AMBIGUIDADE",
                            motivo=msg,
                            alertas=["AMBIGUIDADE_CODIGO"],
                        )
                    )
                    continue

        if match_db is not None:
            possui_foto = bool(match_db.get("possui_foto"))
            enviar_foto = not sem_fotos and bool(mold.url_foto) and (atualizar_fotos or not possui_foto)
            custo_atual = arredondar_2(Decimal(str(match_db.get("preco_custo", "0.00"))))

            if mold.preco_custo is None:
                anomalias.append(
                    AnomaliaETL(
                        codigo=mold.codigo,
                        tipo="SEM_PRECO",
                        fonte=",".join(mold.fontes),
                        detalhe="Moldura existente sem preço válido nas fontes; custo preservado.",
                    )
                )
                plano.append(
                    ItemPlanoCarga(
                        moldura=mold,
                        acao="IGNORAR_SEM_MUDANCA",
                        moldura_id=int(match_db["id"]),
                        preco_custo_atual=custo_atual,
                        preco_custo_novo=custo_atual,
                        enviar_foto=enviar_foto,
                        motivo="Sem preço novo válido nas fontes.",
                        alertas=list(mold.avisos),
                    )
                )
                continue

            if mold.preco_custo == custo_atual:
                plano.append(
                    ItemPlanoCarga(
                        moldura=mold,
                        acao="IGNORAR_SEM_MUDANCA",
                        moldura_id=int(match_db["id"]),
                        preco_custo_atual=custo_atual,
                        preco_custo_novo=mold.preco_custo,
                        enviar_foto=enviar_foto,
                        motivo="Custo inalterado.",
                        alertas=list(mold.avisos),
                    )
                )
                continue

            variacao_pct = (
                arredondar_2((abs(mold.preco_custo - custo_atual) / custo_atual) * CEM)
                if custo_atual > Decimal("0")
                else CEM
            )
            alertas_item = list(mold.avisos)
            if variacao_pct > LIMIAR_VARIACAO_ALTA_PCT:
                alertas_item.append("ALERTA_VARIACAO_ALTA")
                anomalias.append(
                    AnomaliaETL(
                        codigo=mold.codigo,
                        tipo="ALERTA_VARIACAO_ALTA",
                        fonte=",".join(mold.fontes),
                        detalhe=(
                            f"Variação de custo de {variacao_pct}% ({custo_atual} -> {mold.preco_custo} R$/m). "
                            "Aplicação permitida mediante revisão no relatório."
                        ),
                    )
                )

            plano.append(
                ItemPlanoCarga(
                    moldura=mold,
                    acao="ATUALIZAR_CUSTO",
                    moldura_id=int(match_db["id"]),
                    preco_custo_atual=custo_atual,
                    preco_custo_novo=mold.preco_custo,
                    variacao_pct=variacao_pct,
                    enviar_foto=enviar_foto,
                    motivo=f"Atualizar custo de R$ {custo_atual} para R$ {mold.preco_custo}/m.",
                    alertas=alertas_item,
                )
            )
            continue

        # Moldura nova no Atividros
        if mold.largura_barra_cm is None or mold.largura_barra_cm <= Decimal("0") or not mold.tamanho_barra_m:
            msg = "Largura da barra ausente para cadastro inicial de moldura nova."
            anomalias.append(
                AnomaliaETL(codigo=mold.codigo, tipo="DADOS_INCOMPLETOS", fonte=",".join(mold.fontes), detalhe=msg)
            )
            plano.append(
                ItemPlanoCarga(
                    moldura=mold,
                    acao="BLOQUEADO_DADOS_INVALIDOS",
                    motivo=msg,
                    alertas=list(mold.avisos),
                )
            )
            continue

        enviar_foto_nova = not sem_fotos and bool(mold.url_foto)
        if mold.preco_custo is None:
            anomalias.append(
                AnomaliaETL(
                    codigo=mold.codigo,
                    tipo="SEM_PRECO",
                    fonte=",".join(mold.fontes),
                    detalhe="Moldura nova sem preço válido nas fontes.",
                )
            )
            if not permitir_sem_preco:
                plano.append(
                    ItemPlanoCarga(
                        moldura=mold,
                        acao="BLOQUEADO_SEM_PRECO",
                        motivo="Sem preço válido (use --permitir-sem-preco para cadastrar com 0.00).",
                        alertas=[*mold.avisos, "SEM_PRECO"],
                    )
                )
                continue
            preco_custo_novo = Decimal("0.00")
            preco_venda_novo = Decimal("0.00")
            alertas_nova = [*mold.avisos, "SEM_PRECO"]
        else:
            preco_custo_novo = mold.preco_custo
            preco_venda_novo = arredondar_2(preco_custo_novo * markup)
            alertas_nova = list(mold.avisos)

        plano.append(
            ItemPlanoCarga(
                moldura=mold,
                acao="CRIAR",
                preco_custo_novo=preco_custo_novo,
                preco_venda_novo=preco_venda_novo,
                enviar_foto=enviar_foto_nova,
                motivo=f"Cadastrar moldura nova (quantidade=0, estoque_minimo={estoque_minimo}).",
                alertas=alertas_nova,
            )
        )

    return plano, anomalias
