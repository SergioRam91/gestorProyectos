'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Save } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/misc';
import { Tip } from '@/components/ui/overlay';
import { get, put } from '@/lib/api';
import { cn } from '@/lib/utils';

type Rol = { id: number; codigo: string; nombre: string; descripcion: string; permisos: string[]; _count: { usuarios: number; asignacionesProy: number } };
type Permiso = { id: number; codigo: string; descripcion: string; modulo: string; soloGlobal: boolean };
const MODULOS: Record<string, string> = { core: 'Core', catalogo: 'Catálogo', costeo: 'Costeo', dashboard: 'Dashboard', auditoria: 'Auditoría', seguridad: 'Seguridad' };

export default function Roles() {
  const qc = useQueryClient();
  const { data: roles } = useQuery({ queryKey: ['roles'], queryFn: () => get<Rol[]>('/roles') });
  const { data: permisos } = useQuery({ queryKey: ['permisos'], queryFn: () => get<Permiso[]>('/permisos') });
  const [cambios, setCambios] = useState<Record<number, string[]>>({});
  const guardar = useMutation({
    mutationFn: async () => { for (const [id, p] of Object.entries(cambios)) await put(`/roles/${id}/permisos`, { permisos: p }); },
    onSuccess: () => { toast.success('Permisos actualizados'); setCambios({}); qc.invalidateQueries({ queryKey: ['roles'] }); },
  });
  if (!roles || !permisos) return null;
  const permisosDe = (r: Rol) => cambios[r.id] ?? r.permisos;
  const alternar = (r: Rol, c: string) => {
    const act = permisosDe(r);
    setCambios({ ...cambios, [r.id]: act.includes(c) ? act.filter((x) => x !== c) : [...act, c] });
  };
  const grupos = Object.entries(Object.groupBy(permisos, (p) => p.modulo));
  return (
    <>
      <PageHeader
        title="Roles y permisos"
        description="Matriz de permisos granulares. Los roles pueden asignarse globalmente o por proyecto; los permisos marcados «solo global» no se otorgan mediante roles de proyecto."
        actions={<Button variant="primary" disabled={!Object.keys(cambios).length} loading={guardar.isPending} onClick={() => guardar.mutate()}><Save /> Guardar cambios</Button>}
      />
      <Card className="overflow-x-auto scrollbar-thin">
        <table className="w-full min-w-[860px] text-[13px]">
          <thead className="sticky top-0 z-10 bg-card">
            <tr className="border-b">
              <th className="px-4 py-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Permiso</th>
              {roles.map((r) => (
                <th key={r.id} className="w-32 px-2 py-3 text-center">
                  <Tip contenido={r.descripcion}><span className="block text-xs font-semibold">{r.nombre}</span></Tip>
                  <span className="text-[11px] font-normal text-muted-foreground">{r._count.usuarios} global · {r._count.asignacionesProy} proy.</span>
                </th>
              ))}
            </tr>
          </thead>
          {grupos.map(([mod, lista]) => (
            <tbody key={mod}>
              <tr className="bg-subtle"><td colSpan={roles.length + 1} className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{MODULOS[mod] ?? mod}</td></tr>
              {lista!.map((p) => (
                <tr key={p.codigo} className="border-b last:border-0 hover:bg-subtle/60">
                  <td className="px-4 py-2">
                    <p>{p.descripcion}</p>
                    <p className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">{p.codigo}{p.soloGlobal && <Badge tone="outline" className="py-0 font-sans">solo global</Badge>}</p>
                  </td>
                  {roles.map((r) => {
                    const admin = r.codigo === 'ADMINISTRADOR';
                    const on = admin || permisosDe(r).includes(p.codigo);
                    return (
                      <td key={r.id} className="text-center">
                        {admin ? (
                          <Lock className="mx-auto size-3.5 text-muted-foreground" aria-label="Siempre habilitado" />
                        ) : (
                          <input type="checkbox" checked={on} onChange={() => alternar(r, p.codigo)} className={cn('size-4 accent-[var(--primary)]', cambios[r.id] && 'ring-2 ring-warning/40')} aria-label={`${r.nombre}: ${p.descripcion}`} />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </Card>
    </>
  );
}
