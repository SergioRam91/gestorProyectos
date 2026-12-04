'use client';
import { etiqueta, perfilEntidadSchema, VisualizacionMoneda } from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, ShieldAlert, ShieldCheck, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Aviso } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { useMaestro, usePerfilesEntidad } from '@/features/opciones';
import { ApiError, get, mensajeError, post, put } from '@/lib/api';
import { usePermiso } from '@/lib/sesion';
import type { PerfilEntidad, Presentacion } from '@/lib/tipos';

type Comb = { idUnidad: number; idPresentacion: number; predeterminada: boolean };

function EditorPerfil({ perfil, onCerrar }: { perfil: PerfilEntidad | null; onCerrar: () => void }) {
  const qc = useQueryClient();
  const { data: unidades } = useMaestro<{ id: number; nombre: string }>('unidades');
  const { data: presentaciones } = useMaestro<Presentacion>('presentaciones');
  const [v, setV] = useState({
    codigo: perfil?.codigo ?? '',
    nombre: perfil?.nombre ?? '',
    descripcion: perfil?.descripcion ?? '',
    fuenteDocumental: perfil?.fuenteDocumental ?? '',
    vigenciaDesde: perfil?.vigenciaDesde?.slice(0, 10) ?? '',
    vigenciaHasta: perfil?.vigenciaHasta?.slice(0, 10) ?? '',
    estadoValidacion: perfil?.estadoValidacion ?? 'PENDIENTE_VALIDACION',
    reglasValidacion: perfil?.reglasValidacion ?? '',
    estado: perfil?.estado ?? 'ACTIVO',
  });
  const [comb, setComb] = useState<Comb[]>(perfil?.combinaciones.map(({ idUnidad, idPresentacion, predeterminada }) => ({ idUnidad, idPresentacion, predeterminada })) ?? []);
  const [nueva, setNueva] = useState({ idUnidad: '', idPresentacion: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: () => {
      const datos = { ...v, combinaciones: comb };
      const r = perfilEntidadSchema.safeParse(datos);
      if (!r.success) {
        setErr(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message])));
        throw new ApiError(400, 'VALIDACION', r.error.issues[0].message);
      }
      return perfil ? put(`/perfiles-entidad/${perfil.id}`, datos) : post('/perfiles-entidad', datos);
    },
    onSuccess: () => { toast.success('Perfil guardado'); qc.invalidateQueries({ queryKey: ['opc', 'perfiles-entidad'] }); onCerrar(); },
    onError: (e) => toast.error(mensajeError(e)),
  });
  const nombreU = (id: number) => unidades?.find((u) => u.id === id)?.nombre ?? id;
  const nombreP = (id: number) => presentaciones?.find((u) => u.id === id)?.nombre ?? id;
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent lado title={perfil ? `Perfil ${perfil.codigo}` : 'Nuevo perfil de entidad'} description="Combinaciones de unidad y presentación que la entidad admite. Cárguelas desde el pliego o el catálogo oficial: el sistema no trae reglas propias.">
        <div className="space-y-4 px-5 py-5">
          <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
            <Field label="Código" error={err.codigo}><Input value={v.codigo} onChange={(e) => setV({ ...v, codigo: e.target.value })} disabled={!!perfil} /></Field>
            <Field label="Nombre" error={err.nombre}><Input value={v.nombre} onChange={(e) => setV({ ...v, nombre: e.target.value })} /></Field>
          </div>
          <Field label="Descripción"><Textarea value={v.descripcion} onChange={(e) => setV({ ...v, descripcion: e.target.value })} rows={2} /></Field>
          <Field label="Fuente documental" hint="Pliego, resolución o catálogo oficial de donde se tomaron las combinaciones" error={err.fuenteDocumental}>
            <Input value={v.fuenteDocumental} onChange={(e) => setV({ ...v, fuenteDocumental: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Vigente desde"><Input type="date" value={v.vigenciaDesde} onChange={(e) => setV({ ...v, vigenciaDesde: e.target.value })} /></Field>
            <Field label="Vigente hasta" error={err.vigenciaHasta}><Input type="date" value={v.vigenciaHasta} onChange={(e) => setV({ ...v, vigenciaHasta: e.target.value })} /></Field>
            <Field label="Validación">
              <Select value={v.estadoValidacion} onChange={(e) => setV({ ...v, estadoValidacion: e.target.value as typeof v.estadoValidacion })}>
                <option value="PENDIENTE_VALIDACION">Pendiente de validación</option>
                <option value="VALIDADO">Validado</option>
              </Select>
            </Field>
          </div>
          <Field label="Reglas u observaciones de validación"><Textarea value={v.reglasValidacion} onChange={(e) => setV({ ...v, reglasValidacion: e.target.value })} rows={2} /></Field>
          <div>
            <p className="mb-2 text-[13px] font-medium">Combinaciones admitidas</p>
            {err.combinaciones && <p className="mb-2 text-xs text-destructive">{err.combinaciones}</p>}
            <div className="divide-y rounded-lg border">
              {comb.map((c, i) => (
                <div key={`${c.idUnidad}-${c.idPresentacion}`} className="flex items-center gap-2 px-3 py-2 text-[13px]">
                  <span className="flex-1">{nombreU(c.idUnidad)} · {nombreP(c.idPresentacion)}</span>
                  <Button variant="ghost" size="sm" aria-pressed={c.predeterminada} onClick={() => setComb(comb.map((x, j) => ({ ...x, predeterminada: j === i ? !x.predeterminada : false })))}>
                    <Star className={c.predeterminada ? 'fill-warning text-warning' : ''} /> {c.predeterminada ? 'Predeterminada' : 'Usar por defecto'}
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label="Quitar combinación" onClick={() => setComb(comb.filter((_, j) => j !== i))}><Trash2 /></Button>
                </div>
              ))}
              {!comb.length && <p className="px-3 py-2 text-xs text-muted-foreground">Sin combinaciones: el perfil no propone ni advierte nada.</p>}
            </div>
            <div className="mt-2 flex items-end gap-2">
              <Field label="Unidad" className="flex-1">
                <Select value={nueva.idUnidad} onChange={(e) => setNueva({ ...nueva, idUnidad: e.target.value })}>
                  <option value="">—</option>
                  {unidades?.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
                </Select>
              </Field>
              <Field label="Presentación" className="flex-1">
                <Select value={nueva.idPresentacion} onChange={(e) => setNueva({ ...nueva, idPresentacion: e.target.value })}>
                  <option value="">—</option>
                  {presentaciones?.filter((p) => p.estado === 'ACTIVO').map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                </Select>
              </Field>
              <Button
                disabled={!nueva.idUnidad || !nueva.idPresentacion}
                onClick={() => {
                  const c = { idUnidad: Number(nueva.idUnidad), idPresentacion: Number(nueva.idPresentacion), predeterminada: !comb.length };
                  if (comb.some((x) => x.idUnidad === c.idUnidad && x.idPresentacion === c.idPresentacion)) return toast.warning('La combinación ya está cargada');
                  setComb([...comb, c]);
                  setNueva({ idUnidad: '', idPresentacion: '' });
                }}
              >
                <Plus /> Agregar
              </Button>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={onCerrar}>Cancelar</Button>
          <Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}>Guardar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PerfilesEntidad() {
  const puede = usePermiso('catalogo.maestros.administrar');
  const { data } = usePerfilesEntidad();
  const [edit, setEdit] = useState<PerfilEntidad | null | undefined>(undefined);
  return (
    <div className="space-y-3">
      <Aviso tono="info" icono={ShieldAlert}>
        Los perfiles se entregan vacíos y <b>pendientes de validación</b>. Cargue las combinaciones según el pliego o el catálogo oficial de cada entidad e indique la fuente documental antes de marcarlos como validados.
      </Aviso>
      <Card>
        <div className="flex items-center justify-between border-b px-4 py-2.5">
          <p className="text-xs text-muted-foreground"><span className="num">{data?.length ?? 0}</span> perfiles</p>
          {puede && <Button size="sm" onClick={() => setEdit(null)}><Plus /> Nuevo perfil</Button>}
        </div>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b bg-subtle text-[11px] uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2 text-left font-medium">Código</th>
              <th className="px-4 py-2 text-left font-medium">Entidad</th>
              <th className="px-4 py-2 text-left font-medium">Combinaciones</th>
              <th className="px-4 py-2 text-left font-medium">Validación</th>
              <th className="px-4 py-2 text-right font-medium">Proyectos</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {data?.map((p) => (
              <tr key={p.id} className="group border-b last:border-0 hover:bg-subtle">
                <td className="num px-4 py-2 font-medium">{p.codigo}</td>
                <td className="px-4">{p.nombre}</td>
                <td className="px-4 text-xs text-muted-foreground">
                  {p.combinaciones.length ? p.combinaciones.map((c) => `${c.unidad.nombre}/${c.presentacion.nombre}${c.predeterminada ? ' ★' : ''}`).join(', ') : 'Sin cargar'}
                </td>
                <td className="px-4">
                  {p.estadoValidacion === 'VALIDADO' ? <Badge tone="success"><ShieldCheck /> Validado</Badge> : <Badge tone="warning"><ShieldAlert /> {etiqueta(p.estadoValidacion)}</Badge>}
                </td>
                <td className="num px-4 text-right text-muted-foreground">{p._count?.proyectos ?? 0}</td>
                <td className="pr-2">{puede && <Button variant="ghost" size="icon-sm" className="opacity-0 group-hover:opacity-100" onClick={() => setEdit(p)} aria-label={`Editar ${p.codigo}`}><Pencil /></Button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {edit !== undefined && <EditorPerfil perfil={edit} onCerrar={() => setEdit(undefined)} />}
    </div>
  );
}

/** Parámetros generales: modalidad de moneda con que se crean las planillas nuevas. */
export function ParametrosSistema() {
  const qc = useQueryClient();
  const puede = usePermiso('catalogo.maestros.administrar');
  const { data } = useQuery({ queryKey: ['parametros-sistema'], queryFn: () => get<{ clave: string; valor: string | null }[]>('/parametros-sistema') });
  const actual = data?.find((x) => x.clave === 'planilla.visualizacion_moneda')?.valor ?? 'AMBAS';
  const m = useMutation({
    mutationFn: (valor: string) => put('/parametros-sistema/planilla.visualizacion_moneda', { valor }),
    onSuccess: () => { toast.success('Parámetro actualizado'); qc.invalidateQueries({ queryKey: ['parametros-sistema'] }); },
    onError: (e) => toast.error(mensajeError(e)),
  });
  return (
    <Card className="max-w-xl space-y-3 p-4">
      <Field label="Visualización de moneda predeterminada de las planillas nuevas" hint="Cada planilla conserva su propia modalidad y puede cambiarla en cualquier momento. Este parámetro no altera las planillas existentes.">
        <Select value={actual} disabled={!puede || m.isPending} onChange={(e) => m.mutate(e.target.value)}>
          {VisualizacionMoneda.map((x) => <option key={x} value={x}>{etiqueta(x)}</option>)}
        </Select>
      </Field>
    </Card>
  );
}
