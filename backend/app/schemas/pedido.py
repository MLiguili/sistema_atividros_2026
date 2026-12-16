from datetime import date, datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, computed_field, model_validator

from app.models.pedido import (
    Eixo,
    FormaPagamento,
    StatusFinanceiro,
    StatusGeral,
    StatusProducao,
    TipoAnexo,
    TipoDesconto,
    TipoItemPedido,
)
from app.schemas.calculadora import PlanoCorteMoldura
from app.schemas.cliente import RespostaCliente
from app.services.datas import subtrair_dias_uteis
from app.services.otimizador_corte import consolidar_planos_corte_itens


class ItemPedidoMolduraInput(BaseModel):
    """
    Referência ordenada de moldura enviada ao criar/editar um item de pedido.
    """

    moldura_id: int
    ordem: int = Field(default=0, ge=0)


class RespostaItemPedidoMoldura(BaseModel):
    """
    Snapshot persistido de cada moldura aplicada a um item de pedido.
    """

    id: int
    moldura_id: int
    ordem: int
    codigo_moldura_snapshot: str
    largura_barra_cm: Decimal
    tamanho_barra_m: Decimal
    preco_m_aplicado: Decimal
    altura_calculada_cm: Decimal
    largura_calculada_cm: Decimal
    metragem_total_m: Decimal
    barras_sugeridas: int
    moldura: Any = Field(default=None, exclude=True)
    model_config = ConfigDict(from_attributes=True)

    @computed_field
    @property
    def url_foto(self) -> str | None:
        """
        URL relativa autenticada da foto oficial da moldura, quando cadastrada.
        """
        if not getattr(self.moldura, "caminho_foto", None):
            return None
        return f"/estoque/molduras/{self.moldura_id}/foto"

    @computed_field
    @property
    def url_miniatura(self) -> str | None:
        """
        URL relativa autenticada da miniatura WebP da moldura, quando cadastrada.
        """
        if not getattr(self.moldura, "caminho_miniatura", None):
            return None
        return f"/estoque/molduras/{self.moldura_id}/miniatura"


class CriarItemPedido(BaseModel):
    """
    Payload de criação ou atualização de item em um pedido (quadro, vidro avulso ou serviço livre).
    """

    tipo_item: TipoItemPedido = TipoItemPedido.quadro_sob_medida
    descricao: str | None = Field(default=None, max_length=500)
    quantidade: int = Field(default=1, ge=1)
    preco_unitario: Decimal | None = Field(default=None, ge=0)

    obra_largura: Decimal | None = Field(default=None, gt=0)
    obra_altura: Decimal | None = Field(default=None, gt=0)
    paspatour: bool = False
    tamanho_paspatour: Decimal = Field(default=Decimal("0.00"), ge=0)
    paspatour_id: int | None = None
    vidro_tipo: str | None = None
    vidro_id: int | None = None
    fundo_tipo: str | None = None
    fundo_id: int | None = None
    mao_de_obra: Decimal = Field(default=Decimal("0.00"), ge=0)
    molduras: list[ItemPedidoMolduraInput] = Field(default_factory=list)

    @model_validator(mode="after")
    def validar_por_tipo_item(self) -> "CriarItemPedido":
        """
        Valida campos obrigatórios de acordo com o tipo do item.
        """
        if self.tipo_item == TipoItemPedido.servico_livre:
            if not self.descricao or not self.descricao.strip():
                raise ValueError("Descrição é obrigatória para itens do tipo servico_livre")
            if self.preco_unitario is None:
                raise ValueError("preco_unitario é obrigatório para itens do tipo servico_livre")
        else:
            if self.obra_largura is None or self.obra_altura is None:
                raise ValueError("obra_largura e obra_altura são obrigatórios para itens sob medida")
            if self.tipo_item == TipoItemPedido.vidro_avulso and not (self.vidro_tipo or self.vidro_id):
                raise ValueError("vidro_tipo ou vidro_id é obrigatório para vidro_avulso")
        return self


class RespostaItemPedido(BaseModel):
    """
    Representação completa de item persistido no pedido com composição e alerta interno de preço.
    """

    id: int
    tipo_item: TipoItemPedido
    descricao: str
    quantidade: int
    valor_sugerido: Decimal
    preco_unitario: Decimal
    subtotal: Decimal
    obra_largura: Decimal | None = None
    obra_altura: Decimal | None = None
    paspatour: bool
    tamanho_paspatour: Decimal
    paspatour_id: int | None = None
    vidro_id: int | None = None
    vidro_tipo: str | None = None
    fundo_id: int | None = None
    fundo_tipo: str | None = None
    mao_de_obra: Decimal
    snapshot_calculo: dict | None = None
    molduras: list[RespostaItemPedidoMoldura] = []
    model_config = ConfigDict(from_attributes=True)

    @computed_field
    @property
    def abaixo_do_sugerido(self) -> bool:
        """
        Indica se o preço unitário praticado ficou abaixo do sugerido pelo motor de cálculo.
        """
        return Decimal(str(self.preco_unitario)) < Decimal(str(self.valor_sugerido))


class CriarPedido(BaseModel):
    """
    Payload para criação ou atualização completa de pedido em rascunho.
    """

    cliente_id: int
    data_validade_orcamento: date | None = None
    prazo_entrega: date | None = None
    prazo_entrega_dias_uteis: int | None = Field(default=None, ge=1, le=365)
    tempo_estimado_producao_dias: int = Field(default=3, ge=0, le=365)
    endereco_entrega: str | None = Field(default=None, max_length=255)
    frete: Decimal = Field(default=Decimal("0.00"), ge=0)
    desconto_valor: Decimal = Field(default=Decimal("0.00"), ge=0)
    desconto_tipo: TipoDesconto = TipoDesconto.valor
    observacoes: str | None = None
    itens: list[CriarItemPedido] = Field(..., min_length=1)

    @model_validator(mode="after")
    def validar_prazos_exclusivos(self) -> "CriarPedido":
        """
        Impede envio simultâneo de data fixa e prazo relativo em dias úteis.
        """
        if self.prazo_entrega is not None and self.prazo_entrega_dias_uteis is not None:
            raise ValueError("Informe apenas 'prazo_entrega' ou 'prazo_entrega_dias_uteis', não ambos.")
        return self

    @model_validator(mode="after")
    def validar_desconto(self) -> "CriarPedido":
        """
        Impede desconto percentual acima de 100%.
        """
        if self.desconto_tipo == TipoDesconto.percentual and self.desconto_valor > Decimal("100"):
            raise ValueError("Desconto percentual não pode exceder 100%")
        return self


class AtualizarStatusPedido(BaseModel):
    """
    Payload para transição de status nos eixos geral ou produção.
    """

    eixo: Eixo
    novo_status: str
    observacao: str | None = None


class AtualizarTempoProducaoPedido(BaseModel):
    """
    Payload para ajuste do tempo estimado de produção em dias úteis (seg–sex).
    """

    tempo_estimado_producao_dias: int = Field(..., ge=0, le=365)


class AtualizarPrazosPedido(BaseModel):
    """
    Payload para ajuste de prazo de entrega, validade do orçamento (em rascunho) e tempo estimado de produção.
    """

    prazo_entrega: date | None = None
    prazo_entrega_dias_uteis: int | None = Field(default=None, ge=1, le=365)
    data_validade_orcamento: date | None = None
    tempo_estimado_producao_dias: int | None = Field(default=None, ge=0, le=365)

    @model_validator(mode="after")
    def validar_prazos(self) -> "AtualizarPrazosPedido":
        """
        Impede envio simultâneo de data fixa e dias úteis ou valor nulo explícito para tempo estimado.
        """
        if self.prazo_entrega is not None and self.prazo_entrega_dias_uteis is not None:
            raise ValueError("Informe apenas 'prazo_entrega' ou 'prazo_entrega_dias_uteis', não ambos.")
        if "tempo_estimado_producao_dias" in self.model_fields_set and self.tempo_estimado_producao_dias is None:
            raise ValueError("tempo_estimado_producao_dias não pode ser nulo.")
        return self


class CriarPagamentoPedido(BaseModel):
    """
    Payload para registro de lançamento financeiro (sinal, parcela ou quitação).
    """

    valor: Decimal = Field(..., gt=0)
    forma_pagamento: FormaPagamento
    data_pagamento: datetime | None = None
    observacao: str | None = Field(default=None, max_length=255)


class EstornarPagamentoPedido(BaseModel):
    """
    Payload opcional com motivo para estorno de pagamento.
    """

    motivo: str | None = Field(default=None, max_length=255)


class RespostaPagamentoPedido(BaseModel):
    """
    Representação de lançamento financeiro vinculado a um pedido.
    """

    id: int
    pedido_id: int
    valor: Decimal
    forma_pagamento: FormaPagamento
    data_pagamento: datetime
    observacao: str | None = None
    estornado: bool
    criado_em: datetime
    model_config = ConfigDict(from_attributes=True)


class RespostaEventoPedido(BaseModel):
    """
    Representação cronológica de um evento de auditoria do pedido.
    """

    id: int
    eixo: Eixo
    status_anterior: str | None = None
    status_novo: str
    observacao: str | None = None
    criado_em: datetime
    model_config = ConfigDict(from_attributes=True)


class AjusteMolduraBaixa(BaseModel):
    """
    Ajuste manual de barras de moldura informado pelo operador na Baixa Assistida.
    """

    moldura_id: int
    barras_baixadas: int = Field(..., ge=0)


class ConfirmarBaixaEstoque(BaseModel):
    """
    Payload de confirmação da Baixa Assistida e transição para em_producao.
    """

    ajustes_molduras: list[AjusteMolduraBaixa] = Field(default_factory=list)
    observacao: str | None = Field(default=None, max_length=255)


class PrevisaoMoldura(BaseModel):
    """
    Previsão de consumo e projeção de saldo para uma moldura na Baixa Assistida.
    """

    moldura_id: int
    codigo: str
    cor: str
    barras_sugeridas: int
    estoque_atual_barras: int
    saldo_projetado: int
    em_ruptura: bool
    plano_corte: PlanoCorteMoldura | None = None


class PrevisaoArea(BaseModel):
    """
    Previsão de consumo em m² reais para vidro ou fundo na Baixa Assistida.
    """

    id: int
    descricao: str
    area_a_baixar_m2: Decimal
    area_disponivel_m2: Decimal
    saldo_projetado_m2: Decimal
    em_ruptura: bool


class RespostaPrevisaoBaixa(BaseModel):
    """
    Estrutura de pré-visualização da Baixa Assistida exibida antes de iniciar a produção.
    """

    possui_insumos_estoque: bool
    molduras: list[PrevisaoMoldura]
    vidros: list[PrevisaoArea]
    fundos: list[PrevisaoArea]
    materiais_para_compra: list[str] = Field(default_factory=list)


class MaterialBaixado(BaseModel):
    """
    Detalhe de cada material debitado do estoque na confirmação da Baixa Assistida.
    """

    tipo: str
    id: int
    descricao: str
    consumo: Decimal
    unidade: str
    saldo_atual: Decimal
    em_ruptura: bool


class RespostaPedidoAnexo(BaseModel):
    """
    Metadados públicos de um anexo de mídia vinculado a um pedido.
    """

    id: int
    pedido_id: int
    tipo: TipoAnexo
    nome_original: str
    mime_type: str
    tamanho_bytes: int
    largura: int | None = None
    altura: int | None = None
    eh_capa: bool = False
    criado_em: datetime
    caminho_miniatura: str | None = Field(default=None, exclude=True)
    model_config = ConfigDict(from_attributes=True)

    @computed_field
    @property
    def url_arquivo(self) -> str:
        """
        Retorna a rota relativa autenticada do arquivo original.
        """
        return f"/pedidos/{self.pedido_id}/anexos/{self.id}/arquivo"

    @computed_field
    @property
    def url_miniatura(self) -> str | None:
        """
        Retorna a rota relativa autenticada da miniatura WebP quando disponível.
        """
        if self.tipo == TipoAnexo.imagem and self.caminho_miniatura:
            return f"/pedidos/{self.pedido_id}/anexos/{self.id}/miniatura"
        return None


class RespostaPedido(BaseModel):
    """
    Representação completa do pedido com itens, molduras, pagamentos, eventos e cliente.
    """

    id: int
    cliente_id: int
    numero_pedido: str
    status_geral: StatusGeral
    status_producao: StatusProducao
    status_financeiro: StatusFinanceiro
    data_validade_orcamento: date | None = None
    prazo_entrega: date | None = None
    tempo_estimado_producao_dias: int = 3
    movido_automaticamente_fila: bool = False
    endereco_entrega: str | None = None
    frete: Decimal
    desconto_valor: Decimal
    desconto_tipo: TipoDesconto
    subtotal_itens: Decimal
    valor_total: Decimal
    valor_pago: Decimal
    saldo_devedor: Decimal
    observacoes: str | None = None
    criado_em: datetime
    atualizado_em: datetime
    cliente: RespostaCliente | None = None
    itens: list[RespostaItemPedido] = []
    pagamentos: list[RespostaPagamentoPedido] = []
    eventos: list[RespostaEventoPedido] = []
    anexos: list[RespostaPedidoAnexo] = []
    model_config = ConfigDict(from_attributes=True)

    @computed_field
    @property
    def capa_anexo_id(self) -> int | None:
        """
        Identificador da imagem definida como capa do pedido, se existir.
        """
        return next((anexo.id for anexo in self.anexos if anexo.eh_capa), None)

    @computed_field
    @property
    def requer_estorno(self) -> bool:
        """
        Indica pedido cancelado que ainda possui saldo pago não estornado.
        """
        return self.status_geral == StatusGeral.cancelado and Decimal(str(self.valor_pago)) > Decimal("0.00")

    @computed_field
    @property
    def tem_item_abaixo_do_sugerido(self) -> bool:
        """
        Indica se ao menos um item do pedido está com preço praticado abaixo do sugerido.
        """
        return any(item.abaixo_do_sugerido for item in self.itens)

    @computed_field
    @property
    def data_entrada_fila_prevista(self) -> date | None:
        """
        Calcula a data prevista de entrada automática em Na Fila a partir do prazo de entrega.
        """
        if self.prazo_entrega is None:
            return None
        return subtrair_dias_uteis(self.prazo_entrega, self.tempo_estimado_producao_dias)

    @computed_field
    @property
    def planos_corte_molduras(self) -> list[PlanoCorteMoldura]:
        """
        Planos de corte 1D consolidados por moldura entre todos os itens Onda 8 do pedido.
        """
        return consolidar_planos_corte_itens(self.itens)


class RespostaBaixaEstoque(BaseModel):
    """
    Retorno completo da operação de Baixa Assistida com rupturas eventuais.
    """

    pedido: RespostaPedido
    materiais_baixados: list[MaterialBaixado]
    alertas_ruptura: list[str]


class RespostaPedidoResumo(BaseModel):
    """
    Resumo enxuto de pedido utilizado no histórico por cliente.
    """

    id: int
    cliente_id: int
    numero_pedido: str
    status_geral: StatusGeral
    status_producao: StatusProducao
    status_financeiro: StatusFinanceiro
    data_validade_orcamento: date | None = None
    prazo_entrega: date | None = None
    valor_total: Decimal
    valor_pago: Decimal
    saldo_devedor: Decimal
    criado_em: datetime
    model_config = ConfigDict(from_attributes=True)


class RespostaClienteResumo(BaseModel):
    """
    Resumo enxuto de cliente exibido nas listagens e cards do Kanban sem dados de endereço/cadastro completos.
    """

    id: int
    nome: str
    sobrenome: str
    telefone: str
    model_config = ConfigDict(from_attributes=True)


class MolduraResumoPedido(BaseModel):
    """
    Resumo enxuto de moldura vinculada a um pedido para exibição em cards do Modo TV.
    """

    moldura_id: int
    codigo: str
    url_miniatura: str | None = None


class RespostaPedidoListagem(RespostaPedidoResumo):
    """
    DTO leve de pedido utilizado em GET /pedidos/paginado (Kanban e Lista) sem coleções pesadas.
    """

    atualizado_em: datetime
    tempo_estimado_producao_dias: int = 3
    movido_automaticamente_fila: bool = False
    cliente: RespostaClienteResumo | None = None
    capa_anexo_id: int | None = None
    molduras_resumo: list[MolduraResumoPedido] = Field(default_factory=list)

    @computed_field
    @property
    def data_entrada_fila_prevista(self) -> date | None:
        """
        Calcula a data prevista de entrada automática em Na Fila sem consultar relacionamentos.
        """
        if self.prazo_entrega is None:
            return None
        return subtrair_dias_uteis(self.prazo_entrega, self.tempo_estimado_producao_dias)

    @computed_field
    @property
    def capa_miniatura_url(self) -> str | None:
        """
        URL relativa da miniatura da imagem de capa exibida nos cards do Modo TV.
        """
        if self.capa_anexo_id is None:
            return None
        return f"/pedidos/{self.id}/anexos/{self.capa_anexo_id}/miniatura"

    @computed_field
    @property
    def requer_estorno(self) -> bool:
        """
        Indica pedido cancelado com saldo pago pendente de estorno sem consultar relacionamentos.
        """
        return self.status_geral == StatusGeral.cancelado and Decimal(str(self.valor_pago)) > Decimal("0.00")


class RespostaParametrosPedido(BaseModel):
    """
    Parâmetros padrão operacionais retornados para inicialização de novos orçamentos.
    """

    validade_orcamento_dias_uteis: int
    data_hoje_loja: date
    validade_padrao_sugerida: date


class ContadoresStatusGeral(BaseModel):
    """
    Contadores de pedidos agrupados por status_geral considerando os filtros não-status ativos.
    """

    todos: int = 0
    rascunho: int = 0
    confirmado: int = 0
    entregue: int = 0
    cancelado: int = 0
    arquivado: int = 0


class RespostaPedidosPaginados(BaseModel):
    """
    Resposta paginada leve de pedidos com totais e contadores por status_geral.
    """

    itens: list[RespostaPedidoListagem]
    total: int
    limit: int
    offset: int
    tem_mais: bool
    contadores_geral: ContadoresStatusGeral
