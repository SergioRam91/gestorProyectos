'use client';
import { ColumnDef, flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Search } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { Skeleton } from './card';
import { Input } from './input';
import { Vacio } from './misc';

export interface EstadoTabla {
  page: number;
  pageSize: number;
  q: string;
  sort?: string;
  dir: 'asc' | 'desc';
}

export function useEstadoTabla(inicial: Partial<EstadoTabla> = {}) {
  const [estado, setEstado] = React.useState<EstadoTabla>({ page: 1, pageSize: 25, q: '', dir: 'asc', ...inicial });
  const [qDebounced, setQ] = React.useState(estado.q);
  React.useEffect(() => {
    const t = setTimeout(() => setQ(estado.q), 250);
    return () => clearTimeout(t);
  }, [estado.q]);
  return {
    estado,
    consulta: { ...estado, q: qDebounced },
    set: (p: Partial<EstadoTabla>) => setEstado((e) => ({ ...e, ...p, page: 'page' in p ? p.page! : 1 })),
  };
}

/** Columna con metadatos de orden (campo de la API) y alineación. */
export type Columna<T> = ColumnDef<T> & { meta?: { sort?: string; align?: 'right' | 'center'; className?: string } };

export function DataTable<T>({
  columnas,
  datos,
  total,
  cargando,
  estado,
  onEstado,
  onFila,
  vacio,
  toolbar,
  buscar = 'Buscar…',
  sinPaginacion,
  filaClassName,
}: {
  columnas: Columna<T>[];
  datos: T[] | undefined;
  total?: number;
  cargando?: boolean;
  estado?: EstadoTabla;
  onEstado?: (p: Partial<EstadoTabla>) => void;
  onFila?: (fila: T) => void;
  vacio?: React.ReactNode;
  toolbar?: React.ReactNode;
  buscar?: string | false;
  sinPaginacion?: boolean;
  filaClassName?: (fila: T) => string | undefined;
}) {
  const tabla = useReactTable({ data: datos ?? [], columns: columnas, getCoreRowModel: getCoreRowModel(), manualPagination: true, manualSorting: true });
  const paginas = estado && total !== undefined ? Math.max(1, Math.ceil(total / estado.pageSize)) : 1;
  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
      {(buscar !== false || toolbar) && estado && onEstado && (
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
          {buscar !== false && (
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={estado.q} onChange={(e) => onEstado({ q: e.target.value })} placeholder={buscar} className="pl-8" aria-label={buscar} />
            </div>
          )}
          {toolbar}
        </div>
      )}
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            {tabla.getHeaderGroups().map((hg) => (
              <tr key={hg.id} className="border-b bg-subtle">
                {hg.headers.map((h) => {
                  const meta = (h.column.columnDef as Columna<T>).meta;
                  const activo = estado?.sort === meta?.sort && meta?.sort;
                  return (
                    <th
                      key={h.id}
                      className={cn(
                        'h-9 whitespace-nowrap px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground',
                        meta?.align === 'right' && 'text-right',
                        meta?.className,
                      )}
                    >
                      {meta?.sort && onEstado ? (
                        <button
                          className={cn('inline-flex items-center gap-1 uppercase hover:text-foreground', meta.align === 'right' && 'flex-row-reverse', activo && 'text-foreground')}
                          onClick={() => onEstado({ sort: meta.sort, dir: activo && estado?.dir === 'asc' ? 'desc' : 'asc' })}
                        >
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          {activo ? estado?.dir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" /> : <ChevronsUpDown className="size-3 opacity-50" />}
                        </button>
                      ) : (
                        flexRender(h.column.columnDef.header, h.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {cargando && !datos?.length
              ? Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="border-b last:border-0">
                    {columnas.map((_c, j) => (
                      <td key={j} className="px-3 py-3">
                        <Skeleton className="h-4 w-full max-w-40" />
                      </td>
                    ))}
                  </tr>
                ))
              : tabla.getRowModel().rows.map((r) => (
                  <tr
                    key={r.id}
                    onClick={onFila ? () => onFila(r.original) : undefined}
                    className={cn('border-b transition-colors last:border-0', onFila && 'cursor-pointer hover:bg-subtle', filaClassName?.(r.original))}
                  >
                    {r.getVisibleCells().map((c) => {
                      const meta = (c.column.columnDef as Columna<T>).meta;
                      return (
                        <td key={c.id} className={cn('px-3 py-2.5 align-middle', meta?.align === 'right' && 'text-right', meta?.className)}>
                          {flexRender(c.column.columnDef.cell, c.getContext())}
                        </td>
                      );
                    })}
                  </tr>
                ))}
          </tbody>
        </table>
        {!cargando && !datos?.length && (vacio ?? <Vacio titulo="Sin resultados" descripcion="Pruebe con otros filtros o cree un nuevo registro." />)}
      </div>
      {!sinPaginacion && estado && onEstado && total !== undefined && total > 0 && (
        <div className="flex items-center justify-between gap-3 border-t px-3 py-2 text-xs text-muted-foreground">
          <span>
            <span className="num">{(estado.page - 1) * estado.pageSize + 1}</span>–<span className="num">{Math.min(estado.page * estado.pageSize, total)}</span> de{' '}
            <span className="num">{total}</span>
          </span>
          <div className="flex items-center gap-1">
            <span className="mr-2">
              Página <span className="num">{estado.page}</span> de <span className="num">{paginas}</span>
            </span>
            <Button size="icon-sm" variant="ghost" disabled={estado.page <= 1} onClick={() => onEstado({ page: estado.page - 1 })} aria-label="Anterior">
              <ChevronLeft />
            </Button>
            <Button size="icon-sm" variant="ghost" disabled={estado.page >= paginas} onClick={() => onEstado({ page: estado.page + 1 })} aria-label="Siguiente">
              <ChevronRight />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
