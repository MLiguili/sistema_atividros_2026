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
 *   onSalvoForm: (p: object) => void,
 *   pedidoDetalhe: object | null,
 *   detalheRecemCriado: boolean,
 *   onFecharDetalhe: () => void,
 *   onEditarRascunho: (p: object) => void,
 *   onAbrirBaixa: (p: object) => void,
 *   onAbrirPagamento: (p: object) => void,
 *   onMudarStatus: (p: object, eixo: 'geral' | 'producao', novoStatus: string) => Promise<void>,
 *   onBaixarPdf: (p: object) => Promise<void>,
 *   onExcluirPedido: (p: object) => Promise<void>,
 *   pedidoBaixa: object | null,
 *   onFecharBaixa: () => void,
 *   onConfirmadoBaixa: (resp: object) => void,
 *   pedidoPagamento: object | null,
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
  onSalvoForm,
  pedidoDetalhe,
  detalheRecemCriado,
  onFecharDetalhe,
  onEditarRascunho,
  onAbrirBaixa,
  onAbrirPagamento,
  onMudarStatus,
  onBaixarPdf,
  onExcluirPedido,
  pedidoBaixa,
  onFecharBaixa,
  onConfirmadoBaixa,
  pedidoPagamento,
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
      onSalvo={onSalvoForm}
    />
    <PedidoDetalhe
      open={Boolean(pedidoDetalhe)}
      recemCriado={detalheRecemCriado}
      onClose={onFecharDetalhe}
      pedido={pedidoDetalhe}
      onEditarRascunho={onEditarRascunho}
      onAbrirBaixa={onAbrirBaixa}
      onAbrirPagamento={onAbrirPagamento}
      onMudarStatus={onMudarStatus}
      onBaixarPdf={onBaixarPdf}
      onExcluirPedido={onExcluirPedido}
    />
    <ModalBaixaEstoque
      open={Boolean(pedidoBaixa)}
      onClose={onFecharBaixa}
      pedido={pedidoBaixa}
      onConfirmado={onConfirmadoBaixa}
    />
    <ModalPagamento
      open={Boolean(pedidoPagamento)}
      onClose={onFecharPagamento}
      pedido={pedidoPagamento}
      onAtualizado={onAtualizadoPagamento}
    />
  </>
);

export default ModaisPedidos;
