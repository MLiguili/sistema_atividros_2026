import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Coins,
  Columns3,
  RotateCcw,
} from 'lucide-react';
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

export const RAIAS_FINANCEIRAS = [
  {
    key: 'sem_pagamento',
    label: 'Sem Pagamento',
    statuses: ['sem_pagamento', 'estornado'],
    Icon: CircleDollarSign,
  },
  {
    key: 'pagamento_parcial',
    label: 'Pgto. Parcial',
    statuses: ['pagamento_parcial'],
    Icon: Coins,
  },
  {
    key: 'pago_total',
    label: 'Pago Total',
    statuses: ['pago_total'],
    Icon: BadgeCheck,
  },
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
 * Verifica se o viewport atual corresponde ao breakpoint mobile (`<= 767px`).
 *
 * @returns {boolean} Verdadeiro em viewport mobile.
 */
const verificarViewportMobile = () => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return Boolean(window.matchMedia('(max-width: 767px)')?.matches);
};

/**
 * Ordena os cartões dentro de uma célula priorizando `estornado` no topo e, em seguida,
 * ordenando por `prazo_entrega` ascendente (nulos por último) com desempate estável por `id`.
 *
 * @param {Array<object>} cards Lista de pedidos da célula.
 * @returns {Array<object>} Cópia ordenada dos cartões.
 */
export function ordenarCardsCelulaKanban(cards) {
  return [...cards].sort((a, b) => {
    const aEstornado = a.status_financeiro === 'estornado' ? 0 : 1;
    const bEstornado = b.status_financeiro === 'estornado' ? 0 : 1;
    if (aEstornado !== bEstornado) return aEstornado - bEstornado;

    const prazoA = a.prazo_entrega || '\uffff';
    const prazoB = b.prazo_entrega || '\uffff';
    if (prazoA !== prazoB) return prazoA < prazoB ? -1 : 1;

    return (a.id || 0) - (b.id || 0);
  });
}

/**
 * Quadro Kanban de 6 colunas e 3 raias horizontais por situação financeira
 * (`Sem Pagamento`, `Pgto. Parcial`, `Pago Total`) para pedidos confirmados em produção (DD-004 / #36).
 *
 * @param {{
 *   pedidos: Array<object>,
 *   onAbrirDetalhe: (p: object) => void,
 *   onAbrirBaixa: (p: object) => void,
 *   onAvancarProducao: (p: object, novoStatus: string) => void,
 *   onMarcarEntregue: (p: object) => void
 * }} props Propriedades do Kanban.
 * @returns {JSX.Element} Quadro Kanban responsivo com cabeçalho único sincronizado e acordeão mobile.
 */
const KanbanBoard = ({
  pedidos,
  onAbrirDetalhe,
  onAbrirBaixa,
  onAvancarProducao,
  onMarcarEntregue,
}) => {
  const [etapaMobile, setEtapaMobile] = useState('pendente');
  const [emViewportMobile, setEmViewportMobile] = useState(verificarViewportMobile);
  const [desktopToggles, setDesktopToggles] = useState({});
  const [mobileToggles, setMobileToggles] = useState({});
  const [podeRolarEsq, setPodeRolarEsq] = useState(false);
  const [podeRolarDir, setPodeRolarDir] = useState(false);
  const boardRef = useRef(null);
  const colRefs = useRef({});

  const pedidosConfirmados = pedidos.filter((p) => p.status_geral === 'confirmado');

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mediaQuery = window.matchMedia('(max-width: 767px)');
    if (!mediaQuery) return undefined;
    setEmViewportMobile(Boolean(mediaQuery.matches));
    const onChange = (evento) => setEmViewportMobile(Boolean(evento.matches));
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', onChange);
      return () => mediaQuery.removeEventListener('change', onChange);
    }
    mediaQuery.addListener?.(onChange);
    return () => mediaQuery.removeListener?.(onChange);
  }, []);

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
  }, [atualizarIndicadoresScroll, pedidosConfirmados.length, desktopToggles]);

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
          <div className="at-kanban__header-row">
            {COLUNAS_KANBAN.map((col) => {
              const qtd = pedidosConfirmados.filter((p) => p.status_producao === col.key).length;
              return (
                <div
                  key={col.key}
                  ref={(el) => {
                    colRefs.current[col.key] = el;
                  }}
                  className="at-kanban__col-head"
                  role="region"
                  aria-label={`Coluna ${col.label}`}
                >
                  <h3>{col.label}</h3>
                  <span className="at-badge at-num">{qtd}</span>
                </div>
              );
            })}
          </div>

          {RAIAS_FINANCEIRAS.map((raia) => {
            const IconeRaia = raia.Icon;
            const pedidosRaia = pedidosConfirmados.filter((p) => {
              if (raia.key === 'sem_pagamento') {
                return !p.status_financeiro || raia.statuses.includes(p.status_financeiro);
              }
              return raia.statuses.includes(p.status_financeiro);
            });
            const totalRaia = pedidosRaia.length;
            const qtdEtapaMobile = pedidosRaia.filter((p) => p.status_producao === etapaMobile).length;
            const qtdEstornados =
              raia.key === 'sem_pagamento'
                ? pedidosRaia.filter((p) => p.status_financeiro === 'estornado').length
                : 0;

            const desktopExpandida =
              totalRaia > 0
                ? desktopToggles[raia.key] ?? true
                : false;

            const chaveMobile = `${etapaMobile}:${raia.key}`;
            const mobileExpandida =
              chaveMobile in mobileToggles
                ? mobileToggles[chaveMobile]
                : qtdEtapaMobile > 0;

            const expandirGrade = desktopExpandida || (emViewportMobile && mobileExpandida);
            const ariaExpandida = emViewportMobile ? mobileExpandida : desktopExpandida;

            const alternarRaia = () => {
              if (emViewportMobile) {
                setMobileToggles((atual) => ({ ...atual, [chaveMobile]: !mobileExpandida }));
              } else if (totalRaia > 0) {
                setDesktopToggles((atual) => ({ ...atual, [raia.key]: !desktopExpandida }));
              }
            };

            return (
              <section
                key={raia.key}
                className={`at-kanban-lane at-kanban-lane--${raia.key} ${totalRaia === 0 ? 'at-kanban-lane--vazia' : ''}`.trim()}
                data-desktop-expanded={String(desktopExpandida)}
                data-mobile-expanded={String(mobileExpandida)}
                aria-label={`Raia ${raia.label}`}
              >
                <div className="at-kanban-lane__header">
                  <button
                    type="button"
                    className="at-kanban-lane__toggle"
                    aria-expanded={ariaExpandida}
                    disabled={!emViewportMobile && totalRaia === 0}
                    onClick={alternarRaia}
                  >
                    <span className="at-kanban-lane__pill">
                      <IconeRaia size={14} aria-hidden="true" />
                      <span>{raia.label}</span>
                      <span className="at-kanban-lane__count--desktop at-num">{totalRaia}</span>
                      <span className="at-kanban-lane__count--mobile at-num">{qtdEtapaMobile}</span>
                    </span>

                    {qtdEstornados > 0 && (
                      <span className="at-status at-status--financeiro-estornado">
                        <RotateCcw size={12} aria-hidden="true" />
                        {qtdEstornados} {qtdEstornados === 1 ? 'estornado' : 'estornados'}
                      </span>
                    )}

                    {totalRaia === 0 && (
                      <span className="at-muted at-meta-xs at-kanban-lane__empty-hint-desktop">
                        Nenhum pedido confirmado nesta faixa
                      </span>
                    )}

                    {(emViewportMobile || totalRaia > 0) && (
                      <ChevronDown
                        size={15}
                        aria-hidden="true"
                        className={`at-kanban-lane__chevron ${ariaExpandida ? 'at-kanban-lane__chevron--open' : ''}`}
                      />
                    )}
                  </button>
                </div>

                {expandirGrade && (
                  <div className="at-kanban-lane__grid">
                    {COLUNAS_KANBAN.map((col) => {
                      const cards = ordenarCardsCelulaKanban(
                        pedidosRaia.filter((p) => p.status_producao === col.key),
                      );
                      const ocultaMobile = etapaMobile !== col.key ? 'at-kanban__cell--hidden-mobile' : '';

                      return (
                        <div key={col.key} className={`at-kanban__cell ${ocultaMobile}`.trim()}>
                          {cards.length === 0 ? (
                            <div className="at-kanban__cell-empty at-muted at-meta-xs">
                              Sem pedidos nesta etapa.
                            </div>
                          ) : (
                            cards.map((pedido) => (
                              <PedidoCard
                                key={pedido.id}
                                pedido={pedido}
                                ocultarBadgeFinanceiro
                                onAbrirDetalhe={onAbrirDetalhe}
                                onAbrirBaixa={onAbrirBaixa}
                                onAvancarProducao={onAvancarProducao}
                                onMarcarEntregue={onMarcarEntregue}
                              />
                            ))
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default KanbanBoard;
