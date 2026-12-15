import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Columns3 } from 'lucide-react';
import PedidoCard from './PedidoCard';
import EmptyState from '../ui/EmptyState';
import Button from '../ui/Button';

export const COLUNAS_KANBAN = [
  { key: 'pendente', label: 'A Iniciar' },
  { key: 'aguardando_material', label: 'Aguard. Material' },
  { key: 'na_fila', label: 'Na Fila' },
  { key: 'em_producao', label: 'Em Produção' },
  { key: 'embalando', label: 'Embalando' },
  { key: 'pronto_entrega', label: 'Pronto p/ Entrega' },
];

/**
 * Retorna o comportamento de scroll respeitando a preferência do sistema `prefers-reduced-motion`.
 *
 * @returns {'auto' | 'smooth'} Comportamento de rolagem seguro.
 */
const obterComportamentoScroll = () => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'auto';
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
};

/**
 * Quadro Kanban de 6 colunas para pedidos exclusivamente confirmados em produção (DD-004).
 * Inclui barra de salto rápido e fades indicadores de continuação horizontal no desktop.
 *
 * @param {{
 *   pedidos: Array<object>,
 *   onAbrirDetalhe: (p: object) => void,
 *   onAbrirBaixa: (p: object) => void,
 *   onAvancarProducao: (p: object, novoStatus: string) => void,
 *   onMarcarEntregue: (p: object) => void
 * }} props Propriedades do Kanban.
 * @returns {JSX.Element} Quadro Kanban responsivo com seletor de etapa mobile e navegação desktop.
 */
const KanbanBoard = ({
  pedidos,
  onAbrirDetalhe,
  onAbrirBaixa,
  onAvancarProducao,
  onMarcarEntregue,
}) => {
  const [etapaMobile, setEtapaMobile] = useState('pendente');
  const [podeRolarEsq, setPodeRolarEsq] = useState(false);
  const [podeRolarDir, setPodeRolarDir] = useState(false);
  const boardRef = useRef(null);
  const colRefs = useRef({});

  const pedidosConfirmados = pedidos.filter((p) => p.status_geral === 'confirmado');

  const atualizarIndicadoresScroll = useCallback(() => {
    const el = boardRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setPodeRolarEsq(el.scrollLeft > 8);
    setPodeRolarDir(maxScroll > 8 && el.scrollLeft < maxScroll - 8);
  }, []);

  useEffect(() => {
    atualizarIndicadoresScroll();
    const el = boardRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(atualizarIndicadoresScroll);
    observer.observe(el);
    return () => observer.disconnect();
  }, [atualizarIndicadoresScroll, pedidosConfirmados.length]);

  const irParaColuna = (colKey) => {
    const colEl = colRefs.current[colKey];
    if (colEl && typeof colEl.scrollIntoView === 'function') {
      colEl.scrollIntoView({ behavior: obterComportamentoScroll(), inline: 'nearest', block: 'nearest' });
    }
  };

  const rolarHorizontal = (direcao) => {
    const el = boardRef.current;
    if (!el || typeof el.scrollBy !== 'function') return;
    el.scrollBy({ left: direcao * 260, behavior: obterComportamentoScroll() });
  };

  if (pedidosConfirmados.length === 0) {
    return (
      <EmptyState
        icon={<Columns3 size={40} aria-hidden="true" />}
        title="Nenhum pedido em produção"
        description="Pedidos confirmados aparecem automaticamente aqui para acompanhamento da oficina."
      />
    );
  }

  const viewportClasses = [
    'at-kanban-viewport',
    podeRolarEsq ? 'at-kanban-viewport--scroll-left' : '',
    podeRolarDir ? 'at-kanban-viewport--scroll-right' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div>
      <div className="at-kanban-mobile-tabs" role="tablist" aria-label="Etapas do Kanban">
        {COLUNAS_KANBAN.map((col) => {
          const qtd = pedidosConfirmados.filter((p) => p.status_producao === col.key).length;
          return (
            <button
              key={col.key}
              type="button"
              role="tab"
              aria-selected={etapaMobile === col.key}
              className={`at-tab ${etapaMobile === col.key ? 'at-tab--active' : ''}`}
              onClick={() => setEtapaMobile(col.key)}
            >
              {col.label} ({qtd})
            </button>
          );
        })}
      </div>

      <div className="at-kanban-desktop-bar" aria-label="Navegação rápida das etapas do Kanban">
        <div className="at-kanban-desktop-bar__pills">
          {COLUNAS_KANBAN.map((col) => {
            const qtd = pedidosConfirmados.filter((p) => p.status_producao === col.key).length;
            return (
              <button
                key={col.key}
                type="button"
                className="at-chip"
                onClick={() => irParaColuna(col.key)}
              >
                <span>{col.label}</span>
                <span className="at-badge at-num">{qtd}</span>
              </button>
            );
          })}
        </div>

        {(podeRolarEsq || podeRolarDir) && (
          <div className="at-kanban-desktop-bar__nav">
            <Button
              type="button"
              variant="icon"
              aria-label="Rolar Kanban para a esquerda"
              disabled={!podeRolarEsq}
              onClick={() => rolarHorizontal(-1)}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="icon"
              aria-label="Rolar Kanban para a direita"
              disabled={!podeRolarDir}
              onClick={() => rolarHorizontal(1)}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>

      <div className={viewportClasses}>
        <div ref={boardRef} className="at-kanban" onScroll={atualizarIndicadoresScroll}>
          {COLUNAS_KANBAN.map((col) => {
            const cards = pedidosConfirmados.filter((p) => p.status_producao === col.key);
            const ocultaMobile = etapaMobile !== col.key ? 'at-kanban__col--hidden-mobile' : '';

            return (
              <section
                key={col.key}
                ref={(el) => {
                  colRefs.current[col.key] = el;
                }}
                className={`at-kanban__col ${ocultaMobile}`.trim()}
                aria-label={`Coluna ${col.label}`}
              >
                <header className="at-kanban__col-header">
                  <h3>{col.label}</h3>
                  <span className="at-badge at-num">{cards.length}</span>
                </header>

                <div className="at-kanban__cards">
                  {cards.length === 0 ? (
                    <p className="at-muted at-meta-xs" style={{ padding: 'var(--at-space-2) 0' }}>
                      Sem pedidos nesta etapa.
                    </p>
                  ) : (
                    cards.map((pedido) => (
                      <PedidoCard
                        key={pedido.id}
                        pedido={pedido}
                        onAbrirDetalhe={onAbrirDetalhe}
                        onAbrirBaixa={onAbrirBaixa}
                        onAvancarProducao={onAvancarProducao}
                        onMarcarEntregue={onMarcarEntregue}
                      />
                    ))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default KanbanBoard;
