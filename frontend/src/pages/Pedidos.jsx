import React from 'react';
import { Columns3, List, Plus, Tv } from 'lucide-react';
import Button from '../components/ui/Button';
import Callout from '../components/ui/Callout';
import BarraBuscaPedidos from '../components/pedidos/BarraBuscaPedidos';
import FaixaRascunhosKanban from '../components/pedidos/FaixaRascunhosKanban';
import KanbanBoard from '../components/pedidos/KanbanBoard';
import PedidoLista from '../components/pedidos/PedidoLista';
import ModaisPedidos from '../components/pedidos/ModaisPedidos';
import { usePedidosOperacao } from '../hooks/usePedidosOperacao';

/**
 * Orquestrador da página de Pedidos e Orçamentos (Kanban em raias financeiras, Lista paginada, busca ?q= e modais).
 *
 * @returns {JSX.Element} Página de Pedidos.
 */
const Pedidos = () => {
  const {
    termoBusca,
    setTermoBusca,
    limparBusca,
    visao,
    setVisao,
    filtroGeral,
    setFiltroGeral,
    pedidos,
    totalLista,
    temMais,
    contadoresGeral,
    clientes,
    registrarClienteCriado,
    catalogos,
    parametros,
    carregamentoInicial,
    atualizando,
    carregandoMais,
    erro,
    formAberto,
    pedidoEdicao,
    itemCalculadoraPendente,
    carregandoForm,
    erroForm,
    abrirNovoOrcamento,
    abrirEdicaoRascunho,
    tentarNovamenteForm,
    fecharForm,
    onSalvoForm,
    detalheAberto,
    pedidoDetalhe,
    carregandoDetalhe,
    erroDetalhe,
    detalheRecemCriado,
    abrirDetalheExistente,
    tentarNovamenteDetalhe,
    fecharDetalhe,
    pedidoBaixa,
    setPedidoBaixa,
    pagamentoAberto,
    pedidoPagamento,
    carregandoPagamento,
    erroPagamento,
    abrirPagamento,
    tentarNovamentePagamento,
    fecharPagamento,
    notificar,
    sincronizarPedido,
    atualizarAnexosPedido,
    atualizarPrazos,
    atualizarTempoProducao,
    mudarStatus,
    baixarPdf,
    excluirPedido,
    carregarMais,
  } = usePedidosOperacao();

  const qtdRascunhos = contadoresGeral?.rascunho ?? 0;

  return (
    <div>
      <header className="at-page-header">
        <div>
          <h1>Pedidos e Produção</h1>
          <p className="at-page-header__subtitle">Orçamentos, Kanban da oficina em 6 etapas e pagamentos.</p>
        </div>
        <div className="at-actions">
          <div className="at-segmented" role="group" aria-label="Modo de visualização">
            <button type="button" className="at-segmented__btn" aria-pressed={visao === 'kanban'} onClick={() => setVisao('kanban')}>
              <Columns3 size={15} aria-hidden="true" /> Kanban
            </button>
            <button type="button" className="at-segmented__btn" aria-pressed={visao === 'lista'} onClick={() => setVisao('lista')}>
              <List size={15} aria-hidden="true" /> Lista
            </button>
          </div>
          <a
            href="/pedidos/tv"
            target="_blank"
            rel="noopener noreferrer"
            className="at-btn at-btn--secondary"
          >
            <Tv size={16} aria-hidden="true" />
            <span>Modo TV</span>
          </a>
          <Button variant="primary" onClick={abrirNovoOrcamento}>
            <Plus size={16} aria-hidden="true" /> Novo Orçamento
          </Button>
        </div>
      </header>

      <BarraBuscaPedidos valor={termoBusca} onChange={setTermoBusca} onLimpar={limparBusca} />

      {erro && <Callout variant="danger">{erro}</Callout>}
      {carregamentoInicial ? (
        <p className="at-muted">Carregando pedidos...</p>
      ) : visao === 'kanban' ? (
        <div aria-busy={atualizando}>
          <FaixaRascunhosKanban
            quantidade={qtdRascunhos}
            onVerRascunhos={() => {
              setVisao('lista');
              setFiltroGeral('rascunho');
            }}
          />
          <KanbanBoard
            pedidos={pedidos}
            onAbrirDetalhe={abrirDetalheExistente}
            onAbrirBaixa={setPedidoBaixa}
            onAvancarProducao={(p, st) => mudarStatus(p, 'producao', st)}
            onMarcarEntregue={(p) => mudarStatus(p, 'geral', 'entregue')}
          />
        </div>
      ) : (
        <PedidoLista
          pedidos={pedidos}
          filtroGeral={filtroGeral}
          onChangeFiltroGeral={setFiltroGeral}
          total={totalLista}
          temMais={temMais}
          carregandoMais={carregandoMais}
          atualizando={atualizando}
          onCarregarMais={carregarMais}
          contadoresGeral={contadoresGeral}
          onAbrirDetalhe={abrirDetalheExistente}
          onEditarRascunho={abrirEdicaoRascunho}
          onBaixarPdf={baixarPdf}
        />
      )}

      <ModaisPedidos
        formAberto={formAberto}
        onFecharForm={fecharForm}
        pedidoEdicao={pedidoEdicao}
        itemCalculadoraPendente={itemCalculadoraPendente}
        clientes={clientes}
        onClienteCriado={registrarClienteCriado}
        catalogos={catalogos}
        parametros={parametros}
        carregandoForm={carregandoForm}
        erroForm={erroForm}
        onTentarNovamenteForm={tentarNovamenteForm}
        onSalvoForm={onSalvoForm}
        detalheAberto={detalheAberto}
        pedidoDetalhe={pedidoDetalhe}
        carregandoDetalhe={carregandoDetalhe}
        erroDetalhe={erroDetalhe}
        onTentarNovamenteDetalhe={tentarNovamenteDetalhe}
        detalheRecemCriado={detalheRecemCriado}
        onFecharDetalhe={fecharDetalhe}
        onEditarRascunho={abrirEdicaoRascunho}
        onAbrirBaixa={setPedidoBaixa}
        onAbrirPagamento={abrirPagamento}
        onMudarStatus={mudarStatus}
        onBaixarPdf={baixarPdf}
        onExcluirPedido={excluirPedido}
        onAtualizarPrazos={atualizarPrazos}
        onAtualizarTempoProducao={atualizarTempoProducao}
        onAnexosAtualizados={atualizarAnexosPedido}
        onNotificar={notificar}
        pedidoBaixa={pedidoBaixa}
        onFecharBaixa={() => setPedidoBaixa(null)}
        onConfirmadoBaixa={(resp) => {
          sincronizarPedido(resp.pedido);
          notificar(
            resp.alertas_ruptura?.length
              ? `Produção iniciada com ${resp.alertas_ruptura.length} alerta(s) de ruptura.`
              : `Produção de ${resp.pedido.numero_pedido} iniciada!`,
            resp.alertas_ruptura?.length ? 'warning' : 'success',
          );
        }}
        pagamentoAberto={pagamentoAberto}
        pedidoPagamento={pedidoPagamento}
        carregandoPagamento={carregandoPagamento}
        erroPagamento={erroPagamento}
        onTentarNovamentePagamento={tentarNovamentePagamento}
        onFecharPagamento={fecharPagamento}
        onAtualizadoPagamento={(p) => {
          sincronizarPedido(p);
          notificar(`Financeiro de ${p.numero_pedido} atualizado.`);
        }}
      />
    </div>
  );
};

export default Pedidos;
