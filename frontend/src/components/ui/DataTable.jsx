import React from 'react';
import EmptyState from './EmptyState';

/**
 * Tabela responsiva com wrapper horizontal seguro, suporte a linhas clicáveis e estado vazio configurável.
 *
 * @param {{
 *   columns: Array<{ key: string, header: string, numeric?: boolean, cellClassName?: string, render?: (row: any) => React.ReactNode }>,
 *   data: Array<any>,
 *   keyField?: string,
 *   className?: string,
 *   onRowClick?: (row: any) => void,
 *   rowAriaLabel?: (row: any) => string,
 *   emptyTitle?: string,
 *   emptyDescription?: string,
 *   emptyAction?: React.ReactNode
 * }} props Propriedades do DataTable.
 * @returns {JSX.Element} Tabela ou estado vazio.
 */
const DataTable = ({
  columns,
  data,
  keyField = 'id',
  className = '',
  onRowClick = null,
  rowAriaLabel = null,
  emptyTitle = 'Nenhum registro encontrado',
  emptyDescription = '',
  emptyAction = null,
}) => {
  if (!data || data.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />;
  }

  const handleRowKeyDown = (evento, row) => {
    if (!onRowClick || evento.target !== evento.currentTarget) return;
    if (evento.key === 'Enter' || evento.key === ' ') {
      evento.preventDefault();
      onRowClick(row);
    }
  };

  return (
    <div className={`at-table-wrap ${className}`.trim()}>
      <table className="at-table">
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} scope="col">
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr
              key={row[keyField]}
              className={onRowClick ? 'at-table__row--clickable' : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              aria-label={onRowClick && rowAriaLabel ? rowAriaLabel(row) : undefined}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={onRowClick ? (evento) => handleRowKeyDown(evento, row) : undefined}
            >
              {columns.map((col) => {
                const cellClasses = [col.numeric ? 'at-num' : '', col.cellClassName || '']
                  .filter(Boolean)
                  .join(' ');
                return (
                  <td key={col.key} className={cellClasses || undefined}>
                    {col.render ? col.render(row) : row[col.key]}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default DataTable;
