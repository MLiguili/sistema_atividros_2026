import React from 'react';
import { Columns3, List, Plus } from 'lucide-react';
import Button from '../components/ui/Button';
import Callout from '../components/ui/Callout';
import BarraBuscaPedidos from '../components/pedidos/BarraBuscaPedidos';
import FaixaRascunhosKanban from '../components/pedidos/FaixaRascunhosKanban';
import KanbanBoard from '../components/pedidos/KanbanBoard';
import PedidoLista from '../components/pedidos/PedidoLista';
import ModaisPedidos from '../components/pedidos/ModaisPedidos';
import { usePedidosOperacao } from '../hooks/usePedidosOperacao';

/**
 * Orquestrador da página de Pedidos e Orçamentos (Kanban de 6 etapas, Lista paginada, busca ?q= e modais).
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
    setClientes,
    catalogos,
    parametros,
    carregando,
    carregandoMais,
    erro,
    formAberto,
    setFormAberto,
    pedidoEdicao,
    setPedidoEdicao,
    itemCalculadoraPendente,
    setItemCalculadoraPendente,
    pedidoDetalhe,
    setPedidoDetalhe,
    detalheRecemCriado,
    setDetalheRecemCriado,
    pedidoBaixa,
    setPedidoBaixa,
    pedidoPagamento,
    setPedidoPagamento,
    notificar,
    sincronizarPedido,
    mudarStatus,
    baixarPdf,
    excluirPedido,
    carregarMais,
    abrirDetalheExistente,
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
          <Button variant="primary" onClick={() => { setPedidoEdicao(null); setItemCalculadoraPendente(null); setFormAberto(true); }}>
            <Plus size={16} aria-hidden="true" /> Novo Orçamento
          </Button>
        </div>
      </header>

      <BarraBuscaPedidos valor={termoBusca} onChange={setTermoBusca} onLimpar={limparBusca} />

      {erro && <Callout variant="danger">{erro}</Callout>}
      {carregando ? (
        <p className="at-muted">Carregando pedidos...</p>
      ) : visao === 'kanban' ? (
        <>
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
        </>
      ) : (
        <PedidoLista
          pedidos={pedidos}
          filtroGeral={filtroGeral}
          onChangeFiltroGeral={setFiltroGeral}
          total={totalLista}
          temMais={temMais}
          carregandoMais={carregandoMais}
          onCarregarMais={carregarMais}
          contadoresGeral={contadoresGeral}
          onAbrirDetalhe={abrirDetalheExistente}
          onEditarRascunho={(p) => {
            setPedidoEdicao(p);
            setItemCalculadoraPendente(null);
            setFormAberto(true);
          }}
          onBaixarPdf={baixarPdf}
        />
      )}

      <ModaisPedidos
        formAberto={formAberto}
        onFecharForm={() => {
          setFormAberto(false);
          setItemCalculadoraPendente(null);
        }}
        pedidoEdicao={pedidoEdicao}
        itemCalculadoraPendente={itemCalculadoraPendente}
        clientes={clientes}
        onClienteCriado={(c) => setClientes((atual) => [c, ...atual])}
        catalogos={catalogos}
        parametros={parametros}
        onSalvoForm={(p) => {
          const criadoAgora = !pedidoEdicao;
          sincronizarPedido(p);
          notificar(`Pedido ${p.numero_pedido} salvo!`);
          if (criadoAgora && p.status_geral === 'rascunho') {
            setDetalheRecemCriado(true);
            setPedidoDetalhe(p);
          }
        }}
        pedidoDetalhe={pedidoDetalhe}
        detalheRecemCriado={detalheRecemCriado}
        onFecharDetalhe={() => {
          setPedidoDetalhe(null);
          setDetalheRecemCriado(false);
        }}
        onEditarRascunho={(p) => {
          setPedidoDetalhe(null);
          setDetalheRecemCriado(false);
          setPedidoEdicao(p);
          setFormAberto(true);
        }}
        onAbrirBaixa={setPedidoBaixa}
        onAbrirPagamento={setPedidoPagamento}
        onMudarStatus={mudarStatus}
        onBaixarPdf={baixarPdf}
        onExcluirPedido={excluirPedido}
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
        pedidoPagamento={pedidoPagamento}
        onFecharPagamento={() => setPedidoPagamento(null)}
        onAtualizadoPagamento={(p) => {
          setDetalheRecemCriado(false);
          sincronizarPedido(p);
          notificar(`Financeiro de ${p.numero_pedido} atualizado.`);
        }}
      />
    </div>
  );
};

export default Pedidos;
