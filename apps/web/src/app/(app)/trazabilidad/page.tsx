'use client';
import { formatMonto } from '@erp/shared';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Codigo, PageHeader, Vacio } from '@/components/ui/misc';
import { get, qs } from '@/lib/api';
import { relativo } from '@/lib/utils';

interface Fila { id_componente: number; codigo: string; descripcion: string; tipo: string; proyectos: number; usos: number; costo_min: string; costo_max: string; ultimo_uso: string }

export default function Trazabilidad() {
  const [q, setQ] = useState('');
  const [qd, setQd] = useState('');
  useEffect(() => { const t = setTimeout(() => setQd(q), 250); return () => clearTimeout(t); }, [q]);
  const { data, isFetching } = useQuery({ queryKey: ['trazabilidad-buscar', qd], queryFn: () => get<Fila[]>(`/trazabilidad/componentes${qs({ q: qd })}`), placeholderData: (p) => p });
  return (
    <>
      <PageHeader title="Trazabilidad de costos" description="Historial de costos por componente en todos los proyectos: cuánto costó, con qué distribuidor, en qué fecha y en qué planilla aprobada." />
      <div className="relative mb-4 max-w-xl">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar componente: FortiGate, FG-50G, cámara domo…" className="h-10 pl-9 text-sm" autoFocus aria-label="Buscar componente" />
      </div>
      <Card className={isFetching ? 'opacity-70' : ''}>
        {data?.length ? (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b bg-subtle text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2 text-left font-medium">Componente</th>
                <th className="px-2 py-2 text-right font-medium">Proyectos</th>
                <th className="px-2 py-2 text-right font-medium">Usos</th>
                <th className="px-2 py-2 text-right font-medium">Rango de costo (USD)</th>
                <th className="px-4 py-2 text-right font-medium">Último uso</th>
              </tr>
            </thead>
            <tbody>
              {data.map((f) => (
                <tr key={f.id_componente} className="border-b last:border-0 hover:bg-subtle">
                  <td className="px-4 py-2.5">
                    <Link href={`/catalogo/componentes/${f.id_componente}?tab=traza`} className="group">
                      <Codigo className="mr-2 font-medium text-foreground group-hover:text-primary">{f.codigo}</Codigo>
                      <span className="group-hover:text-primary">{f.descripcion}</span>
                    </Link>
                  </td>
                  <td className="num px-2 text-right">{f.proyectos}</td>
                  <td className="num px-2 text-right text-muted-foreground">{f.usos}</td>
                  <td className="num px-2 text-right">{formatMonto(f.costo_min)} – {formatMonto(f.costo_max)}</td>
                  <td className="px-4 text-right text-xs text-muted-foreground">{relativo(f.ultimo_uso)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Vacio icono={BarChart3} titulo={qd ? 'Sin componentes con historial que coincidan' : 'Aún no hay historial de costos'} descripcion="El historial se construye automáticamente a medida que los componentes se usan en planillas." />
        )}
      </Card>
    </>
  );
}
