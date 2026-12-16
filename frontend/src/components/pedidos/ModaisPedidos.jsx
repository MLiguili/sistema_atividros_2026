import React from 'react';
import PedidoForm from './PedidoForm';
import PedidoDetalhe from './PedidoDetalhe';
import ModalBaixaEstoque from './ModalBaixaEstoque';
import ModalPagamento from './ModalPagamento';

/**
 * Conjunto coordenado de modais operacionais da página de Pedidos.
 *
 * @param {{
 *   formAberto: boolean,
 *   onFecharForm: () => void,
 *   pedidoEdicao: object | null,
 *   itemCalculadoraPendente: object | null,
 *   clientes: Array<object>,
 *   onClienteCriado: (c: object) => void,
 *   catalogos: object,
 *   parametros?: object | null,
 *   carregandoForm?: boolean,
 *   erroForm?: string,
 *   onTentarNovamenteForm?: () => void,
 *   onSalvoForm: (p: object) => void,
 *   detalheAberto: boolean,
 *   pedidoDetalhe: object | null,
 *   carregandoDetalhe?: boolean,
 *   erroDetalhe?: string,
 *   onTentarNovamenteDetalhe?: () => void,
 *   detalheRecemCriado: boolean,
 *   onFecharDetalhe: () => void,
 *   onEditarRascunho: (p: object) => void,
 *   onAbrirBaixa: (p: object) => void,
 *   onAbrirPagamento: (p: object) => void,
 *   onMudarStatus: (p: object, eixo: 'geral' | 'producao', novoStatus: string) => Promise<void>,
 *   onBaixarPdf: (p: object) => Promise<void>,
 *   onExcluirPedido: (p: object) => Promise<void>,
 *   onAtualizarPrazos?: (p: object, payload: object) => Promise<object>,
 *   onAtualizarTempoProducao?: (p: object, dias: number) => Promise<object>,
 *   onAnexosAtualizados?: (p: object, anexos: Array<object>) => void,
 *   onNotificar?: (msg: string, tipo?: 'success' | 'danger' | 'warning' | 'info') => void,
 *   pedidoBaixa: object | null,
 *   onFecharBaixa: () => void,
 *   onConfirmadoBaixa: (resp: object) => void,
 *   pagamentoAberto: boolean,
 *   pedidoPagamento: object | null,
 *   carregandoPagamento?: boolean,
 *   erroPagamento?: string,
 *   onTentarNovamentePagamento?: () => void,
 *   onFecharPagamento: () => void,
 *   onAtualizadoPagamento: (p: object) => void
 * }} props Estado e callbacks dos modais.
 * @returns {JSX.Element} Grupo de modais de Pedidos.
 */
const ModaisPedidos = ({
  formAberto,
  onFecharForm,
  pedidoEdicao,
  itemCalculadoraPendente,
  clientes,
  onClienteCriado,
  catalogos,
  parametros = null,
  carregandoForm = false,
  erroForm = '',
  onTentarNovamenteForm,
  onSalvoForm,
  detalheAberto,
  pedidoDetalhe,
  carregandoDetalhe = false,
  erroDetalhe = '',
  onTentarNovamenteDetalhe,
  detalheRecemCriado,
  onFecharDetalhe,
  onEditarRascunho,
  onAbrirBaixa,
  onAbrirPagamento,
  onMudarStatus,
  onBaixarPdf,
  onExcluirPedido,
  onAtualizarPrazos,
  onAtualizarTempoProducao,
  onAnexosAtualizados,
  onNotificar,
  pedidoBaixa,
  onFecharBaixa,
  onConfirmadoBaixa,
  pagamentoAberto,
  pedidoPagamento,
  carregandoPagamento = false,
  erroPagamento = '',
  onTentarNovamentePagamento,
  onFecharPagamento,
  onAtualizadoPagamento,
}) => (
  <>
    <PedidoForm
      open={formAberto}
      onClose={onFecharForm}
      pedidoEdicao={pedidoEdicao}
      itemInicialCalculadora={itemCalculadoraPendente}
      clientes={clientes}
      onClienteCriado={onClienteCriado}
      catalogos={catalogos}
      parametros={parametros}
      carregandoDados={carregandoForm}
      erroDados={erroForm}
      onTentarNovamenteDados={onTentarNovamenteForm}
      onSalvo={onSalvoForm}
    />
    <PedidoDetalhe
      open={Boolean(detalheAberto)}
      recemCriado={detalheRecemCriado}
      onClose={onFecharDetalhe}
      pedido={pedidoDetalhe}
      carregando={carregandoDetalhe}
      erro={erroDetalhe}
      onTentarNovamente={onTentarNovamenteDetalhe}
      onEditarRascunho={onEditarRascunho}
      onAbrirBaixa={onAbrirBaixa}
      onAbrirPagamento={onAbrirPagamento}
      onMudarStatus={onMudarStatus}
      onBaixarPdf={onBaixarPdf}
      onExcluirPedido={onExcluirPedido}
      onAtualizarPrazos={onAtualizarPrazos}
      onAtualizarTempoProducao={onAtualizarTempoProducao}
      onAnexosAtualizados={onAnexosAtualizados}
      onNotificar={onNotificar}
    />
    <ModalBaixaEstoque
      open={Boolean(pedidoBaixa)}
      onClose={onFecharBaixa}
      pedido={pedidoBaixa}
      onConfirmado={onConfirmadoBaixa}
    />
    <ModalPagamento
      open={Boolean(pagamentoAberto)}
      onClose={onFecharPagamento}
      pedido={pedidoPagamento}
      carregando={carregandoPagamento}
      erroCarregamento={erroPagamento}
      onTentarNovamente={onTentarNovamentePagamento}
      onAtualizado={onAtualizadoPagamento}
    />
  </>
);

export default ModaisPedidos;
