import React, { useCallback, useEffect, useState } from 'react';
import { Columns3, List, Plus } from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../api/config';
import { useToast } from '../context/ContextoToast';
import Button from '../components/ui/Button';
import Callout from '../components/ui/Callout';
import BarraBuscaPedidos from '../components/pedidos/BarraBuscaPedidos';
import FaixaRascunhosKanban from '../components/pedidos/FaixaRascunhosKanban';
import KanbanBoard from '../components/pedidos/KanbanBoard';
import PedidoLista from '../components/pedidos/PedidoLista';
import ModaisPedidos from '../components/pedidos/ModaisPedidos';

/**
 * Orquestrador da página de Pedidos e Orçamentos (Kanban de 6 colunas, Lista, busca ?q= e modais).
 *
 * @returns {JSX.Element} Página de Pedidos.
 */
const Pedidos = () => {
  const { notificar } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const termoUrl = searchParams.get('q') || '';
  const [termoBusca, setTermoBusca] = useState(termoUrl);
  const [visao, setVisao] = useState('kanban');
  const [filtroGeral, setFiltroGeral] = useState('');
  const [pedidos, setPedidos] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [catalogos, setCatalogos] = useState({ molduras: [], vidros: [], fundos: [], tabelaVidro: [], tabelaFundo: [], tabelaPaspatour: [] });
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');

  const [formAberto, setFormAberto] = useState(false);
  const [pedidoEdicao, setPedidoEdicao] = useState(null);
  const [itemCalculadoraPendente, setItemCalculadoraPendente] = useState(null);
  const [pedidoDetalhe, setPedidoDetalhe] = useState(null);
  const [detalheRecemCriado, setDetalheRecemCriado] = useState(false);
  const [pedidoBaixa, setPedidoBaixa] = useState(null);
  const [pedidoPagamento, setPedidoPagamento] = useState(null);

  const carregarCatalogos = useCallback(async () => {
    try {
      const [c, m, v, f, tv, tf, tp] = await Promise.all([
        api.get('/clientes/'), api.get('/estoque/molduras'), api.get('/estoque/vidros'),
        api.get('/estoque/fundos'), api.get('/calculadora/tabela-vidro'),
        api.get('/calculadora/tabela-fundo'), api.get('/calculadora/tabela-paspatour'),
      ]);
      setClientes(c.data || []);
      setCatalogos({ molduras: m.data || [], vidros: v.data || [], fundos: f.data || [], tabelaVidro: tv.data || [], tabelaFundo: tf.data || [], tabelaPaspatour: tp.data || [] });
    } catch (err) {
      setErro((atual) => atual || err.response?.data?.detail || 'Erro ao carregar catálogos.');
    }
  }, []);

  useEffect(() => { carregarCatalogos(); }, [carregarCatalogos]);
  useEffect(() => { setTermoBusca(termoUrl); }, [termoUrl]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const limpo = termoBusca.trim();
      if (limpo === termoUrl) return;
      const proximo = new URLSearchParams(searchParams);
      if (limpo) proximo.set('q', limpo); else proximo.delete('q');
      setSearchParams(proximo, { replace: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [termoBusca, termoUrl, searchParams, setSearchParams]);

  useEffect(() => {
    let ativo = true;
    const carregarPedidos = async () => {
      setCarregando(true);
      setErro('');
      try {
        const resp = await api.get('/pedidos/', { params: termoUrl ? { q: termoUrl } : {} });
        if (ativo) setPedidos(resp.data || []);
      } catch (err) {
        if (ativo) setErro(err.response?.data?.detail || 'Erro ao carregar pedidos.');
      } finally {
        if (ativo) setCarregando(false);
      }
    };
    carregarPedidos();
    return () => { ativo = false; };
  }, [termoUrl]);

  useEffect(() => {
    if (location.state?.itemCalculadora) {
      setItemCalculadoraPendente(location.state.itemCalculadora);
      setPedidoEdicao(null);
      setFormAberto(true);
      navigate('/pedidos', { replace: true, state: {} });
    } else if (location.state?.abrirPedidoId && !carregando) {
      const idAlvo = location.state.abrirPedidoId;
      const encontrado = pedidos.find((p) => p.id === idAlvo);
      setDetalheRecemCriado(false);
      if (encontrado) setPedidoDetalhe(encontrado);
      else api.get(`/pedidos/${idAlvo}`).then((r) => setPedidoDetalhe(r.data)).catch(() => {});
      navigate('/pedidos', { replace: true, state: {} });
    }
  }, [location.state, navigate, pedidos, carregando]);

  const sincronizarPedido = (atualizado) => {
    setPedidos((lista) => (lista.some((p) => p.id === atualizado.id) ? lista.map((p) => (p.id === atualizado.id ? atualizado : p)) : [atualizado, ...lista]));
    if (pedidoDetalhe?.id === atualizado.id) setPedidoDetalhe(atualizado);
    if (pedidoPagamento?.id === atualizado.id) setPedidoPagamento(atualizado);
  };

  const mudarStatus = async (pedido, eixo, novoStatus) => {
    try {
      const resp = await api.patch(`/pedidos/${pedido.id}/status`, { eixo, novo_status: novoStatus });
      setDetalheRecemCriado(false);
      sincronizarPedido(resp.data);
      notificar(`Pedido ${pedido.numero_pedido} atualizado com sucesso.`);
    } catch (err) {
      notificar(err.response?.data?.detail || 'Não foi possível atualizar o status.', 'danger');
    }
  };

  const baixarPdf = async (pedido) => {
    try {
      const resp = await api.get(`/pedidos/${pedido.id}/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([resp.data], { type: 'application/pdf' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `${pedido.numero_pedido}.pdf` });
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      notificar('Erro ao gerar o PDF do pedido.', 'danger');
    }
  };

  const excluirPedido = async (pedido) => {
    try {
      await api.delete(`/pedidos/${pedido.id}`);
      setPedidos((lista) => lista.filter((p) => p.id !== pedido.id));
      setPedidoDetalhe(null);
      setDetalheRecemCriado(false);
      notificar(`Pedido ${pedido.numero_pedido} excluído.`);
    } catch (err) {
      notificar(err.response?.data?.detail || 'Erro ao excluir pedido.', 'danger');
    }
  };

  const qtdRascunhos = pedidos.filter((p) => p.status_geral === 'rascunho').length;
  const abrirDetalheExistente = (p) => { setDetalheRecemCriado(false); setPedidoDetalhe(p); };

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

      <BarraBuscaPedidos valor={termoBusca} onChange={setTermoBusca} onLimpar={() => { setTermoBusca(''); const p = new URLSearchParams(searchParams); p.delete('q'); setSearchParams(p, { replace: true }); }} />

      {erro && <Callout variant="danger">{erro}</Callout>}
      {carregando ? (
        <p className="at-muted">Carregando pedidos...</p>
      ) : visao === 'kanban' ? (
        <>
          <FaixaRascunhosKanban quantidade={qtdRascunhos} onVerRascunhos={() => { setVisao('lista'); setFiltroGeral('rascunho'); }} />
          <KanbanBoard pedidos={pedidos} onAbrirDetalhe={abrirDetalheExistente} onAbrirBaixa={setPedidoBaixa} onAvancarProducao={(p, st) => mudarStatus(p, 'producao', st)} onMarcarEntregue={(p) => mudarStatus(p, 'geral', 'entregue')} />
        </>
      ) : (
        <PedidoLista pedidos={pedidos} filtroGeral={filtroGeral} onChangeFiltroGeral={setFiltroGeral} onAbrirDetalhe={abrirDetalheExistente} onEditarRascunho={(p) => { setPedidoEdicao(p); setItemCalculadoraPendente(null); setFormAberto(true); }} onBaixarPdf={baixarPdf} />
      )}

      <ModaisPedidos
        formAberto={formAberto} onFecharForm={() => { setFormAberto(false); setItemCalculadoraPendente(null); }}
        pedidoEdicao={pedidoEdicao} itemCalculadoraPendente={itemCalculadoraPendente}
        clientes={clientes} onClienteCriado={(c) => setClientes((atual) => [c, ...atual])} catalogos={catalogos}
        onSalvoForm={(p) => { const c = !pedidoEdicao; sincronizarPedido(p); notificar(`Pedido ${p.numero_pedido} salvo!`); if (c && p.status_geral === 'rascunho') { setDetalheRecemCriado(true); setPedidoDetalhe(p); } }}
        pedidoDetalhe={pedidoDetalhe} detalheRecemCriado={detalheRecemCriado} onFecharDetalhe={() => { setPedidoDetalhe(null); setDetalheRecemCriado(false); }}
        onEditarRascunho={(p) => { setPedidoDetalhe(null); setDetalheRecemCriado(false); setPedidoEdicao(p); setFormAberto(true); }}
        onAbrirBaixa={setPedidoBaixa} onAbrirPagamento={setPedidoPagamento} onMudarStatus={mudarStatus} onBaixarPdf={baixarPdf} onExcluirPedido={excluirPedido}
        pedidoBaixa={pedidoBaixa} onFecharBaixa={() => setPedidoBaixa(null)}
        onConfirmadoBaixa={(resp) => { sincronizarPedido(resp.pedido); notificar(resp.alertas_ruptura?.length ? `Produção iniciada com ${resp.alertas_ruptura.length} alerta(s) de ruptura.` : `Produção de ${resp.pedido.numero_pedido} iniciada!`, resp.alertas_ruptura?.length ? 'warning' : 'success'); }}
        pedidoPagamento={pedidoPagamento} onFecharPagamento={() => setPedidoPagamento(null)}
        onAtualizadoPagamento={(p) => { setDetalheRecemCriado(false); sincronizarPedido(p); notificar(`Financeiro de ${p.numero_pedido} atualizado.`); }}
      />
    </div>
  );
};

export default Pedidos;
