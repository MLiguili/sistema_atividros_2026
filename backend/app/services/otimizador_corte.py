from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from fastapi import HTTPException

from app.config import settings
from app.schemas.calculadora import BarraCorteMoldura, PernaCorte, PlanoCorteMoldura

VERSAO_CALCULO_OTIMIZADOR_1D = "otimizador_1d"

DUAS_CASAS = Decimal("0.01")
QUATRO_CASAS = Decimal("0.0001")
CEM = Decimal("100")


def _arredondar_2(valor: Decimal) -> Decimal:
    """
    Arredonda um Decimal para 2 casas decimais usando ROUND_HALF_UP.
    """
    return valor.quantize(DUAS_CASAS, rounding=ROUND_HALF_UP)


def _arredondar_4(valor: Decimal) -> Decimal:
    """
    Arredonda um Decimal para 4 casas decimais usando ROUND_HALF_UP.
    """
    return valor.quantize(QUATRO_CASAS, rounding=ROUND_HALF_UP)


@dataclass
class _EstadoBarra:
    """
    Estado mutável interno de uma barra aberta durante o algoritmo Best-Fit Decreasing.
    """

    indice_barra: int
    tamanho_barra_cm: Decimal
    espaco_restante_cm: Decimal
    pernas: list[PernaCorte] = field(default_factory=list)
    consumo_pernas_cm: Decimal = field(default_factory=lambda: Decimal("0.00"))
    consumo_serra_cm: Decimal = field(default_factory=lambda: Decimal("0.00"))


def gerar_pernas_aro(
    largura_interna_cm: Decimal,
    altura_interna_cm: Decimal,
    largura_barra_cm: Decimal,
    quantidade: int,
    prefixo_etiqueta: str,
    folga_encaixe_cm: Decimal | None = None,
) -> list[PernaCorte]:
    """
    Gera as 4 × quantidade pernas físicas (com folga de encaixe + abas 45° nas extremidades) em cm.
    """
    if quantidade <= 0:
        return []

    folga = settings.folga_encaixe_cm if folga_encaixe_cm is None else Decimal(str(folga_encaixe_cm))
    largura_int = Decimal(str(largura_interna_cm))
    altura_int = Decimal(str(altura_interna_cm))
    largura_face = Decimal(str(largura_barra_cm))

    largura_efetiva = largura_int + folga
    altura_efetiva = altura_int + folga
    comprimento_l = _arredondar_2(largura_efetiva + (Decimal("2") * largura_face))
    comprimento_a = _arredondar_2(altura_efetiva + (Decimal("2") * largura_face))
    lado_l = _arredondar_2(largura_int)
    lado_a = _arredondar_2(altura_int)

    pernas: list[PernaCorte] = []
    for _ in range(quantidade):
        for _ in range(2):
            pernas.append(
                PernaCorte(
                    etiqueta=f"{prefixo_etiqueta} · Largura",
                    lado_interno_cm=lado_l,
                    comprimento_cm=comprimento_l,
                )
            )
            pernas.append(
                PernaCorte(
                    etiqueta=f"{prefixo_etiqueta} · Altura",
                    lado_interno_cm=lado_a,
                    comprimento_cm=comprimento_a,
                )
            )
    return pernas


def _construir_barra_corte(
    estado: _EstadoBarra,
    serra_kerf_cm: Decimal,
    limiar_ponta_aproveitavel_cm: Decimal,
) -> BarraCorteMoldura:
    """
    Finaliza os totais de uma barra alocada e classifica eventual sobra em retalho útil ou perda.
    """
    cortes_serra = 2 * len(estado.pernas)
    consumo_pernas = _arredondar_2(estado.consumo_pernas_cm)
    consumo_serra = _arredondar_2(Decimal(cortes_serra) * serra_kerf_cm)
    consumo_total = _arredondar_2(consumo_pernas + consumo_serra)
    sobra = _arredondar_2(estado.tamanho_barra_cm - consumo_total)

    if sobra <= Decimal("0.00"):
        sobra = Decimal("0.00")
        ponta_nao_aproveitavel = False
        ponta_perdida = Decimal("0.00")
        retalho_aproveitavel = Decimal("0.00")
        metragem_cobrada = estado.tamanho_barra_cm
    elif sobra < limiar_ponta_aproveitavel_cm:
        ponta_nao_aproveitavel = True
        ponta_perdida = sobra
        retalho_aproveitavel = Decimal("0.00")
        metragem_cobrada = estado.tamanho_barra_cm
    else:
        ponta_nao_aproveitavel = False
        ponta_perdida = Decimal("0.00")
        retalho_aproveitavel = sobra
        metragem_cobrada = consumo_total

    return BarraCorteMoldura(
        indice_barra=estado.indice_barra,
        tamanho_barra_cm=estado.tamanho_barra_cm,
        pernas=estado.pernas,
        cortes_serra=cortes_serra,
        consumo_pernas_cm=consumo_pernas,
        consumo_serra_cm=consumo_serra,
        consumo_total_cm=consumo_total,
        sobra_cm=sobra,
        ponta_nao_aproveitavel=ponta_nao_aproveitavel,
        ponta_perdida_cm=ponta_perdida,
        retalho_aproveitavel_cm=retalho_aproveitavel,
        metragem_cobrada_cm=metragem_cobrada,
    )


def otimizar_corte_moldura(
    moldura_id: int,
    codigo: str,
    cor: str,
    tamanho_barra_m: Decimal,
    largura_barra_cm: Decimal,
    pernas: list[PernaCorte],
    serra_kerf_cm: Decimal | None = None,
    folga_encaixe_cm: Decimal | None = None,
    limiar_ponta_aproveitavel_cm: Decimal | None = None,
) -> PlanoCorteMoldura:
    """
    Executa empacotamento determinístico Best-Fit Decreasing (BFD) em 1D usando Decimal puro.
    """
    kerf = settings.serra_kerf_cm if serra_kerf_cm is None else Decimal(str(serra_kerf_cm))
    folga = settings.folga_encaixe_cm if folga_encaixe_cm is None else Decimal(str(folga_encaixe_cm))
    limiar = (
        settings.limiar_ponta_aproveitavel_cm
        if limiar_ponta_aproveitavel_cm is None
        else Decimal(str(limiar_ponta_aproveitavel_cm))
    )

    tamanho_barra_cm = _arredondar_2(Decimal(str(tamanho_barra_m)) * CEM)
    largura_face_cm = _arredondar_2(Decimal(str(largura_barra_cm)))
    kerf_2 = _arredondar_2(kerf)
    folga_2 = _arredondar_2(folga)
    limiar_2 = _arredondar_2(limiar)

    serra_por_perna = Decimal("2") * kerf
    for perna in pernas:
        consumo_perna = _arredondar_2(perna.comprimento_cm + serra_por_perna)
        if consumo_perna > tamanho_barra_cm:
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Perna de {perna.comprimento_cm} cm (+ cortes de serra = {consumo_perna} cm) "
                    f"excede a barra da moldura {codigo} ({tamanho_barra_cm} cm)."
                ),
            )

    pernas_ordenadas = sorted(pernas, key=lambda p: (-p.comprimento_cm, p.etiqueta))
    barras_abertas: list[_EstadoBarra] = []

    for perna in pernas_ordenadas:
        consumo_perna = perna.comprimento_cm + serra_por_perna
        melhor_barra: _EstadoBarra | None = None
        menor_sobra: Decimal | None = None

        for barra in barras_abertas:
            if barra.espaco_restante_cm >= consumo_perna:
                sobra_apos = barra.espaco_restante_cm - consumo_perna
                if melhor_barra is None or sobra_apos < menor_sobra or (
                    sobra_apos == menor_sobra and barra.indice_barra < melhor_barra.indice_barra
                ):
                    melhor_barra = barra
                    menor_sobra = sobra_apos

        if melhor_barra is None:
            melhor_barra = _EstadoBarra(
                indice_barra=len(barras_abertas) + 1,
                tamanho_barra_cm=tamanho_barra_cm,
                espaco_restante_cm=tamanho_barra_cm,
            )
            barras_abertas.append(melhor_barra)

        melhor_barra.pernas.append(perna)
        melhor_barra.consumo_pernas_cm += perna.comprimento_cm
        melhor_barra.consumo_serra_cm += serra_por_perna
        melhor_barra.espaco_restante_cm -= consumo_perna

    barras_finais = [_construir_barra_corte(estado, kerf, limiar_2) for estado in barras_abertas]
    barras_necessarias = len(barras_finais)
    cortes_total = sum(b.cortes_serra for b in barras_finais)
    soma_consumo_fisico_cm = sum((b.consumo_total_cm for b in barras_finais), Decimal("0.00"))
    soma_cobrada_cm = sum((b.metragem_cobrada_cm for b in barras_finais), Decimal("0.00"))
    soma_pernas_cm = sum((b.consumo_pernas_cm for b in barras_finais), Decimal("0.00"))

    if barras_necessarias > 0:
        capacidade_total_cm = Decimal(barras_necessarias) * tamanho_barra_cm
        aproveitamento_pct = _arredondar_2((soma_pernas_cm / capacidade_total_cm) * CEM)
    else:
        aproveitamento_pct = Decimal("0.00")

    return PlanoCorteMoldura(
        moldura_id=moldura_id,
        codigo=codigo,
        cor=cor or "",
        tamanho_barra_cm=tamanho_barra_cm,
        largura_barra_cm=largura_face_cm,
        serra_kerf_cm=kerf_2,
        folga_encaixe_cm=folga_2,
        limiar_ponta_aproveitavel_cm=limiar_2,
        barras_necessarias=barras_necessarias,
        cortes_serra_total=cortes_total,
        metragem_consumo_fisico_m=_arredondar_4(soma_consumo_fisico_cm / CEM),
        metragem_cobrada_total_m=_arredondar_4(soma_cobrada_cm / CEM),
        aproveitamento_percentual=aproveitamento_pct,
        barras=barras_finais,
    )


def consolidar_planos_corte_itens(itens: list[Any]) -> list[PlanoCorteMoldura]:
    """
    Consolida todas as pernas da mesma moldura entre os itens de um pedido com snapshot Onda 8 em memória.
    """
    grupos: dict[int, dict[str, Any]] = {}

    for idx_item, item in enumerate(itens, start=1):
        snapshot = getattr(item, "snapshot_calculo", None)
        if not isinstance(snapshot, dict) or snapshot.get("versao_calculo") != VERSAO_CALCULO_OTIMIZADOR_1D:
            continue

        dimensoes = snapshot.get("dimensoes") or {}
        vidro_dim = dimensoes.get("vidro") or {}
        molduras_snap = dimensoes.get("molduras") or []
        quantidade = int(getattr(item, "quantidade", 1) or 0)
        if not molduras_snap or quantidade <= 0:
            continue

        molduras_item_db = {getattr(ipm, "moldura_id", None): ipm for ipm in (getattr(item, "molduras", None) or [])}

        for idx_camada, m_snap in enumerate(molduras_snap):
            moldura_id = int(m_snap["moldura_id"])
            if idx_camada == 0:
                larg_int = Decimal(str(vidro_dim["largura"]))
                alt_int = Decimal(str(vidro_dim["altura"]))
            else:
                anterior = molduras_snap[idx_camada - 1]
                larg_int = Decimal(str(anterior["largura"]))
                alt_int = Decimal(str(anterior["altura"]))

            plano_snap = m_snap.get("plano_corte") or {}
            ipm = molduras_item_db.get(moldura_id)
            mol_rel = getattr(ipm, "moldura", None) if ipm is not None else None
            cor = str(plano_snap.get("cor") or getattr(mol_rel, "cor", "") or "")
            codigo = str(m_snap.get("codigo") or plano_snap.get("codigo") or "")
            largura_barra_cm = Decimal(str(m_snap["largura_barra_cm"]))
            tamanho_barra_m = Decimal(str(m_snap["tamanho_barra_m"]))

            folga = (
                Decimal(str(plano_snap["folga_encaixe_cm"]))
                if plano_snap.get("folga_encaixe_cm") is not None
                else settings.folga_encaixe_cm
            )
            kerf = (
                Decimal(str(plano_snap["serra_kerf_cm"]))
                if plano_snap.get("serra_kerf_cm") is not None
                else settings.serra_kerf_cm
            )
            limiar = (
                Decimal(str(plano_snap["limiar_ponta_aproveitavel_cm"]))
                if plano_snap.get("limiar_ponta_aproveitavel_cm") is not None
                else settings.limiar_ponta_aproveitavel_cm
            )

            prefixo = f"Item {idx_item}" if len(molduras_snap) == 1 else f"Item {idx_item} · C{idx_camada + 1}"
            pernas_camada = gerar_pernas_aro(
                largura_interna_cm=larg_int,
                altura_interna_cm=alt_int,
                largura_barra_cm=largura_barra_cm,
                quantidade=quantidade,
                prefixo_etiqueta=prefixo,
                folga_encaixe_cm=folga,
            )

            if moldura_id not in grupos:
                grupos[moldura_id] = {
                    "moldura_id": moldura_id,
                    "codigo": codigo,
                    "cor": cor,
                    "tamanho_barra_m": tamanho_barra_m,
                    "largura_barra_cm": largura_barra_cm,
                    "kerf": kerf,
                    "folga": folga,
                    "limiar": limiar,
                    "pernas": [],
                }
            grupos[moldura_id]["pernas"].extend(pernas_camada)

    return [
        otimizar_corte_moldura(
            moldura_id=grupo["moldura_id"],
            codigo=grupo["codigo"],
            cor=grupo["cor"],
            tamanho_barra_m=grupo["tamanho_barra_m"],
            largura_barra_cm=grupo["largura_barra_cm"],
            pernas=grupo["pernas"],
            serra_kerf_cm=grupo["kerf"],
            folga_encaixe_cm=grupo["folga"],
            limiar_ponta_aproveitavel_cm=grupo["limiar"],
        )
        for grupo in grupos.values()
        if grupo["pernas"]
    ]
