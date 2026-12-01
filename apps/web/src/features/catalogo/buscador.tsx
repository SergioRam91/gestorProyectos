'use client';
import { formatMonto } from '@erp/shared';
import { useQuery } from '@tanstack/react-query';
import { Boxes, Search, Wrench } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Input, Select } from '@/components/ui/input';
import { Vacio } from '@/components/ui/misc';
import { useMaestro } from '@/features/opciones';
import { get, qs } from '@/lib/api';
import type { Componente, Pagina } from '@/lib/tipos';
import { cn } from '@/lib/utils';

/** Búsqueda en el catálogo con filtros; selección por clic o teclado. */
export function BuscadorComponentes({ onElegir, excluir = [], seleccionado }: { onElegir: (c: Componente) => void; excluir?: number[]; seleccionado?: number }) {
  const [q, setQ] = useState('');
  const [qd, setQd] = useState('');
  const [tipo, setTipo] = useState('');
  const [marca, setMarca] = useState('');
  const [activo, setActivo] = useState(0);
  const marcas = useMaestro<{ id: number; nombre: string }>('marcas').data;
  useEffect(() => {
    const t = setTimeout(() => setQd(q), 200);
    return () => clearTimeout(t);
  }, [q]);
  const { data, isFetching } = useQuery({
    queryKey: ['componentes', 'buscar', qd, tipo, marca],
    queryFn: () => get<Pagina<Componente>>(`/componentes${qs({ q: qd, tipo, idMarca: marca, estado: 'ACTIVO', pageSize: 30 })}`),
    placeholderData: (p) => p,
  });
  const lista = (data?.datos ?? []).filter((c) => !excluir.includes(c.id));
  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex flex-wrap gap-2 border-b px-5 py-3">
        <div className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            autoFocus
            value={q}
            onChange={(e) => { setQ(e.target.value); setActivo(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActivo((a) => Math.min(a + 1, lista.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActivo((a) => Math.max(a - 1, 0)); }
              if (e.key === 'Enter' && lista[activo]) { e.preventDefault(); onElegir(lista[activo]); }
            }}
            placeholder="Buscar por código, descripción, modelo o marca…"
            className="pl-8"
            aria-label="Buscar componente"
          />
        </div>
        <Select value={tipo} onChange={(e) => setTipo(e.target.value)} className="w-auto" aria-label="Tipo">
          <option value="">Todos</option>
          <option value="BIEN">Bienes</option>
          <option value="SERVICIO">Servicios</option>
        </Select>
        <Select value={marca} onChange={(e) => setMarca(e.target.value)} className="w-auto" aria-label="Marca">
          <option value="">Marca</option>
          {marcas?.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
        </Select>
      </div>
      <ul className={cn('max-h-[46vh] overflow-y-auto p-2 scrollbar-thin', isFetching && 'opacity-70')} role="listbox">
        {lista.map((c, i) => (
          <li key={c.id} role="option" aria-selected={seleccionado === c.id}>
            <button
              onClick={() => onElegir(c)}
              onMouseEnter={() => setActivo(i)}
              className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left', (i === activo || seleccionado === c.id) && 'bg-muted', seleccionado === c.id && 'ring-1 ring-primary')}
            >
              <span className={cn('grid size-7 shrink-0 place-items-center rounded-md', c.tipoComponente === 'BIEN' ? 'bg-muted text-muted-foreground' : 'bg-info-soft text-info')}>
                {c.tipoComponente === 'BIEN' ? <Boxes className="size-3.5" /> : <Wrench className="size-3.5" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="num text-xs font-medium">{c.codigoComponente}</span>
                  <span className="truncate text-[13px]">{c.descripcion}</span>
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[c.marca?.nombre, c.modelo, c.distribuidor?.razonSocial, c.modoCosto === 'POR_RECURSOS' ? 'Servicio por recursos' : null].filter(Boolean).join(' · ') || '—'}
                </span>
              </span>
              <span className="num shrink-0 text-xs text-muted-foreground">
                {formatMonto(c.costoUnitarioReferencia, c.monedaReferencia)}/{c.unidadMedida.abreviatura}
              </span>
            </button>
          </li>
        ))}
        {!lista.length && !isFetching && <Vacio titulo="Sin coincidencias" descripcion="Revise el texto o los filtros." />}
      </ul>
    </div>
  );
}
