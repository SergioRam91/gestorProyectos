'use client';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { Fragment, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useEstadoTabla } from '@/components/ui/data-table';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/misc';
import { get, qs } from '@/lib/api';
import type { Pagina } from '@/lib/tipos';
import { fecha } from '@/lib/utils';

interface Registro { id: string; entidad: string; idRegistro: string; idProyecto: number | null; accion: string; valorAnterior: unknown; valorNuevo: unknown; fechaHora: string; direccionIp: string | null; usuario: { nombre: string; apellido: string; email: string } | null }
const ENTIDADES = ['PROYECTO', 'EMPRESA', 'VENTA', 'PLANILLA_COSTO', 'COSTO_ITEM', 'ITEM_COMPONENTE', 'COSTO_ADMINISTRATIVO', 'COMPONENTE', 'USUARIO', 'ROL', 'SESION', 'TIPO_CAMBIO'];

function Json({ v }: { v: unknown }) {
  if (v === null || v === undefined) return <span className="text-muted-foreground">—</span>;
  return <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-2.5 font-mono text-[11px] leading-relaxed scrollbar-thin">{JSON.stringify(v, null, 2)}</pre>;
}

export default function Auditoria() {
  const t = useEstadoTabla({ pageSize: 50 });
  const [entidad, setEntidad] = useState('');
  const [abierto, setAbierto] = useState<string | null>(null);
  const { data, isFetching } = useQuery({ queryKey: ['auditoria', t.consulta, entidad], queryFn: () => get<Pagina<Registro>>(`/auditoria${qs({ ...t.consulta, entidad })}`), placeholderData: (p) => p });
  return (
    <>
      <PageHeader title="Auditoría" description="Registro inmutable de las operaciones: quién, qué, cuándo, desde dónde, con valores anteriores y nuevos." />
      <Card className={isFetching ? 'opacity-80' : ''}>
        <div className="flex flex-wrap gap-2 border-b px-3 py-2.5">
          <Input value={t.estado.q} onChange={(e) => t.set({ q: e.target.value })} placeholder="Filtrar por acción…" className="max-w-xs" />
          <Select value={entidad} onChange={(e) => setEntidad(e.target.value)} className="w-auto"><option value="">Todas las entidades</option>{ENTIDADES.map((e) => <option key={e}>{e}</option>)}</Select>
        </div>
        <table className="w-full text-[13px]">
          <tbody>
            {data?.datos.map((r) => (
              <Fragment key={r.id}>
                <tr className="cursor-pointer border-b hover:bg-subtle" onClick={() => setAbierto(abierto === r.id ? null : r.id)}>
                  <td className="w-8 pl-3"><ChevronRight className={`size-3.5 text-muted-foreground transition-transform ${abierto === r.id ? 'rotate-90' : ''}`} /></td>
                  <td className="whitespace-nowrap px-2 py-2 text-xs text-muted-foreground">{fecha(r.fechaHora, true)}</td>
                  <td className="px-2">{r.usuario ? `${r.usuario.nombre} ${r.usuario.apellido}` : <span className="text-muted-foreground">Sistema</span>}</td>
                  <td className="px-2"><Badge tone="primary">{r.accion}</Badge></td>
                  <td className="px-2 font-mono text-xs">{r.entidad} #{r.idRegistro}</td>
                  <td className="px-3 text-right font-mono text-xs text-muted-foreground">{r.direccionIp}</td>
                </tr>
                {abierto === r.id && (
                  <tr className="border-b bg-subtle/60">
                    <td />
                    <td colSpan={5} className="grid gap-3 py-3 pr-3 md:grid-cols-2">
                      <div><p className="mb-1 text-xs font-medium">Valor anterior</p><Json v={r.valorAnterior} /></div>
                      <div><p className="mb-1 text-xs font-medium">Valor nuevo</p><Json v={r.valorNuevo} /></div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
        <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
          <span><span className="num">{data?.total ?? 0}</span> registros</span>
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" disabled={t.estado.page <= 1} onClick={() => t.set({ page: t.estado.page - 1 })}>Anterior</Button>
            <Button size="sm" variant="ghost" disabled={!data || t.estado.page >= data.paginas} onClick={() => t.set({ page: t.estado.page + 1 })}>Siguiente</Button>
          </div>
        </div>
      </Card>
    </>
  );
}
