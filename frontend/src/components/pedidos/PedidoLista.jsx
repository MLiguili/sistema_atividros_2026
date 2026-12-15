import React from 'react';
import { Edit3, Eye, FileDown } from 'lucide-react';
import DataTable from '../ui/DataTable';
import StatusBadge from '../ui/StatusBadge';
import Button from '../ui/Button';
import { formatarData, formatarMoeda, formatarNomeCliente } from '../../utils/formatadores';

const FILTROS_GERAL = [
  { key: '', label: 'Todos' },
  { key: 'rascunho', label: 'Orçamentos (Rascunho)' },
  { key: 'confirmado', label: 'Confirmados' },
  { key: 'entregue', label: 'Entregues' },
  { key: 'arquivado', label: 'Arquivados' },
  { key: 'cancelado', label: 'Cancelados' },
];

/**
 * Visão tabular (e cards responsivos no mobile) de todos os pedidos com filtro por status geral e linhas clicáveis.
 *
 * @param {{
 *   pedidos: Array<object>,
 *   filtroGeral: string,
 *   onChangeFiltroGeral: (f: string) => void,
 *   onAbrirDetalhe: (p: object) => void,
 *   onEditarRascunho: (p: object) => void,
 *   onBaixarPdf: (p: object) => void
 * }} props Propriedades da lista.
 * @returns {JSX.Element} Lista filtrável de pedidos.
 */
const PedidoLista = ({
  pedidos,
  filtroGeral,
  onChangeFiltroGeral,
  onAbrirDetalhe,
  onEditarRascunho,
  onBaixarPdf,
}) => {
  const filtrados = filtroGeral ? pedidos.filter((p) => p.status_geral === filtroGeral) : pedidos;

  const columns = [
    {
      key: 'numero',
      header: 'Pedido',
      cellClassName: 'at-pedido-col--numero',
      render: (row) => (
        <div>
          <strong className="at-num">{row.numero_pedido}</strong>
          <div className="at-muted at-meta-xs">
            {formatarData(row.criado_em)}
          </div>
        </div>
      ),
    },
    {
      key: 'cliente',
      header: 'Cliente',
      cellClassName: 'at-pedido-col--cliente',
      render: (row) => (
        <div>
          <div>{formatarNomeCliente(row.cliente, row.cliente_id)}</div>
          {row.prazo_entrega && (
            <div className="at-muted at-meta-xs">
              Prazo: {formatarData(row.prazo_entrega)}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status (3 Eixos)',
      cellClassName: 'at-pedido-col--status',
      render: (row) => (
        <div className="at-actions">
          <StatusBadge eixo="geral" status={row.status_geral} />
          <StatusBadge eixo="producao" status={row.status_producao} />
          <StatusBadge eixo="financeiro" status={row.status_financeiro} />
        </div>
      ),
    },
    {
      key: 'valores',
      header: 'Total / Saldo',
      numeric: true,
      cellClassName: 'at-pedido-col--valores',
      render: (row) => (
        <div>
          <strong className="at-num">{formatarMoeda(row.valor_total)}</strong>
          <div className="at-muted at-num at-meta-xs">
            Devedor: {formatarMoeda(row.saldo_devedor)}
          </div>
        </div>
      ),
    },
    {
      key: 'acoes',
      header: 'Ações',
      cellClassName: 'at-pedido-col--acoes',
      render: (row) => (
        <div className="at-actions" style={{ justifyContent: 'flex-end' }}>
          <Button
            variant="ghost"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              onAbrirDetalhe(row);
            }}
          >
            <Eye size={14} aria-hidden="true" /> Detalhes
          </Button>
          {row.status_geral === 'rascunho' && (
            <Button
              variant="secondary"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                onEditarRascunho(row);
              }}
            >
              <Edit3 size={14} aria-hidden="true" /> Editar
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              onBaixarPdf(row);
            }}
            title="Baixar PDF"
          >
            <FileDown size={14} aria-hidden="true" /> PDF
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--at-space-3)' }}>
      <div className="at-tabs at-pedido-filtros" role="group" aria-label="Filtrar por status do pedido">
        {FILTROS_GERAL.map((f) => (
          <button
            key={f.key || 'todos'}
            type="button"
            className={`at-tab ${filtroGeral === f.key ? 'at-tab--active' : ''}`}
            onClick={() => onChangeFiltroGeral(f.key)}
          >
            {f.label}
          </button>
        ))}
      </div>

      <DataTable
        className="at-table-wrap--cards-mobile"
        columns={columns}
        data={filtrados}
        onRowClick={onAbrirDetalhe}
        rowAriaLabel={(row) => `Abrir detalhes do pedido ${row.numero_pedido}`}
        emptyTitle="Nenhum pedido encontrado"
        emptyDescription="Ajuste o filtro ou crie um novo orçamento/pedido."
      />
    </div>
  );
};

export default PedidoLista;
