'use client';
import { etiquetaIndirecto, formatMonto, formatPorcentaje } from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ChevronDown, FileUp, Lock, LockOpen, Paperclip, Pencil, Plus, Settings2, ShieldCheck, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, DataList, Skeleton } from '@/components/ui/card';
import { Aviso, Monto, Vacio } from '@/components/ui/misc';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlay';
import { api, descargar, get, mensajeError, post } from '@/lib/api';
import { tiene } from '@/lib/sesion';
import { cn, fecha } from '@/lib/utils';
import { DialogoTexto, EditorGasto, RegistroReal, useRecursosIndirectos } from './editor-gasto';
import type { Comparacion, Desviacion, Gasto, VistaIndirectos } from './tipos';

const ei = etiquetaIndirecto;
const GS = 'PYG';
const persona = (p: { nombre: string; apellido: string } | null | undefined) => (p ? `${p.nombre} ${p.apellido}` : '—');
const TONO_ESTADO: Record<string, 'neutral' | 'info' | 'success' | 'warning' | 'danger'> = { ESTIMADO: 'neutral', CONFIRMADO: 'info', EJECUTADO: 'success', NO_EJECUTADO: 'warning', CANCELADO: 'danger' };

export function VariacionTexto({ d, className }: { d: Desviacion; className?: string }) {
  if (d.clasificacion === 'SIN_REAL') return <span className={cn('text-muted-foreground', className)}>Sin real</span>;
  if (d.clasificacion === 'NO_PREVISTO') return <span className={cn('text-warning', className)}>No previsto</span>;
  const n = Number(d.absoluta ?? 0);
  return (
    <span className={cn('num whitespace-nowrap', n > 0 ? 'text-destructive' : n < 0 ? 'text-success' : 'text-muted-foreground', className)}>
      {n > 0 ? '+' : ''}
      {formatMonto(d.absoluta, GS)}
      {d.porcentaje !== null && ` (${n > 0 ? '+' : ''}${formatPorcentaje(d.porcentaje)})`}
      {d.clasificacion === 'NO_EJECUTADO' && ' · no ejecutado'}
    </span>
  );
}

/** Sección «Gastos indirectos» del proyecto: Configuración, Estimación, Registro real y Comparación. */
export function SeccionIndirectos({ idProyecto, permisos }: { idProyecto: number; permisos: string[] | undefined }) {
  const { data: vista, error } = useQuery({ queryKey: ['indirectos', idProyecto], queryFn: () => get<VistaIndirectos>(`/proyectos/${idProyecto}/indirectos`) });
  const [sub, setSub] = useState('estimacion');
  if (error) return <Aviso tono="danger">{mensajeError(error)}</Aviso>;
  if (!vista) return <Skeleton className="h-64 w-full rounded-xl" />;
  const t = vista.totales;
  const cerrado = vista.etapa.cierre.estado === 'CERRADO';
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 divide-x divide-y overflow-hidden rounded-xl border bg-card md:grid-cols-4 md:divide-y-0" data-testid="totales-indirectos">
        {t.areas.map((a) => (
          <div key={a.area} className="p-4">
            <p className="text-xs text-muted-foreground">{ei(a.area)}</p>
            <Monto valor={a.estimado} moneda={GS} className="mt-1 block text-[15px] font-medium" />
            {t.conReal && <p className="text-xs">Real <Monto valor={a.real} moneda={GS} /></p>}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-primary-soft/40 px-4 py-3">
        <div>
          <p className="text-xs font-medium text-primary-soft-foreground">Total de gastos indirectos (estimado)</p>
          <Monto valor={t.estimado} moneda={GS} className="text-lg font-semibold" />
          {!Number(t.excluidoPorAdministracion) ? null : <p className="text-xs text-muted-foreground">Excluido por estar cubierto por la administración: <Monto valor={t.excluidoPorAdministracion} moneda={GS} /></p>}
        </div>
        {t.conReal && (
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Real · variación</p>
            <Monto valor={t.real} moneda={GS} className="text-lg font-semibold" />
            <div><VariacionTexto d={t.desviacion} className="text-xs" /></div>
          </div>
        )}
        <div className="flex items-center gap-2">
          {cerrado ? <Badge tone="neutral"><Lock className="size-3" /> Indirectos cerrados</Badge> : vista.etapa.realHabilitada ? <Badge tone="info">Etapa real habilitada</Badge> : <Badge tone="outline">Etapa de oferta</Badge>}
        </div>
      </div>

      {vista.advertencias.map((a, i) => (
        <Aviso key={i} tono={a.codigo === 'DUPLICACION_PENDIENTE' ? 'danger' : 'warning'} icono={AlertTriangle}>{a.mensaje}</Aviso>
      ))}

      <Tabs value={sub} onValueChange={setSub}>
        <TabsList className="mb-4">
          <TabsTrigger value="configuracion"><Settings2 /> Configuración</TabsTrigger>
          <TabsTrigger value="estimacion">Estimación</TabsTrigger>
          <TabsTrigger value="real">Registro real</TabsTrigger>
          <TabsTrigger value="comparacion">Comparación</TabsTrigger>
        </TabsList>
        <TabsContent value="configuracion"><Configuracion vista={vista} permisos={permisos} /></TabsContent>
        <TabsContent value="estimacion"><Estimacion vista={vista} /></TabsContent>
        <TabsContent value="real"><Real vista={vista} /></TabsContent>
        <TabsContent value="comparacion"><VistaComparacion idProyecto={idProyecto} /></TabsContent>
      </Tabs>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ Configuración
function Configuracion({ vista, permisos }: { vista: VistaIndirectos; permisos: string[] | undefined }) {
  const r = vista.referencia;
  const { data: recursos } = useRecursosIndirectos();
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title="Referencias del proyecto" description="Bases que usan las distribuciones y la conversión a guaraníes." />
        <div className="p-4">
          <DataList
            items={[
              ['Planilla de referencia', r.planilla ?? 'Sin planilla'],
              ['Tipo de cambio', r.tipoCambio],
              ['Costo directo', <Monto key="cd" valor={r.costoDirecto.PYG} moneda={GS} />],
              ['Precio de venta neto', r.precioVentaNeto ? <Monto key="pvn" valor={r.precioVentaNeto.importe} moneda={r.precioVentaNeto.moneda} /> : 'Sin análisis calculado'],
              ['Sus permisos de registro', vista.permisos.areas.length ? vista.permisos.areas.map(ei).join(', ') : 'Solo consulta'],
            ]}
          />
        </div>
      </Card>
      <Card>
        <CardHeader
          title="Recursos internos"
          description={vista.permisos.verCostoLaboral ? 'Costo por hora vigente = costo laboral mensual ÷ horas productivas.' : 'El costo laboral es confidencial: solo se indica si el recurso tiene costo vigente.'}
          actions={tiene(permisos, 'indirectos.ver') && <Button asChild size="sm"><Link href="/catalogo/indirectos">Catálogo de indirectos</Link></Button>}
        />
        <div className="divide-y">
          {(recursos ?? []).filter((x) => x.estado === 'ACTIVO').map((x) => (
            <div key={x.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
              <span>{x.nombre}{x.puesto && <span className="text-muted-foreground"> · {x.puesto}</span>}</span>
              {x.costoVigente ? <span className="num">{formatMonto(x.costoVigente.costoHora, x.costoVigente.moneda)} / h</span> : <Badge tone={x.tieneCostoVigente ? 'success' : 'warning'}>{x.tieneCostoVigente ? 'Con costo vigente' : 'Sin costo vigente'}</Badge>}
            </div>
          ))}
          {!recursos?.length && <p className="px-4 py-3 text-[13px] text-muted-foreground">No hay recursos cargados.</p>}
        </div>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ detalle de un gasto
function DetalleGasto({ g, acciones }: { g: Gasto; acciones?: React.ReactNode }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <div className={cn('border-b last:border-b-0', g.estado === 'CANCELADO' && 'opacity-60')} data-testid={`gasto-${g.id}`}>
      <button className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-subtle" onClick={() => setAbierto((x) => !x)} aria-expanded={abierto}>
        <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', !abierto && '-rotate-90')} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium">{g.descripcion}</span>
          <span className="block text-xs text-muted-foreground">{g.concepto.codigo} · {g.concepto.nombre} · {ei(g.metodo)}</span>
        </span>
        {g.revision.estado === 'PENDIENTE' && <Badge tone="danger">Revisión pendiente</Badge>}
        {g.origen === 'NO_PREVISTO' && <Badge tone="warning">No previsto</Badge>}
        <Badge tone={TONO_ESTADO[g.estado]}>{ei(g.estado)}</Badge>
        <span className="w-36 text-right"><Monto valor={g.origen === 'NO_PREVISTO' ? '0' : g.estimado.importe} moneda={g.moneda} className="text-[13px]" /></span>
        <span className="hidden w-48 text-right text-xs md:block">{g.real ? <Monto valor={g.real.importe} moneda={g.moneda} /> : g.estado === 'NO_EJECUTADO' ? 'No ejecutado' : '—'}</span>
      </button>
      {abierto && (
        <div className="space-y-3 bg-subtle/60 px-11 py-3 text-[13px]">
          <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            <p>Condición tributaria: <b>{ei(g.condicionTributaria)}</b>{g.tasaIva && Number(g.tasaIva) > 0 ? ` ${g.tasaIva} %` : ''}</p>
            <p>Moneda: <b>{g.moneda}</b>{g.estimado.tipoCambio && g.moneda !== GS ? ` · TC ${g.estimado.tipoCambio}` : ''}</p>
            <p>Bruto estimado: <Monto valor={g.estimado.importe} moneda={g.moneda} /> · base <Monto valor={g.estimado.baseImponible} moneda={g.moneda} /> · IVA <Monto valor={g.estimado.iva} moneda={g.moneda} /></p>
            <p>Crédito potencial: <Monto valor={g.estimado.creditoPotencial} moneda={g.moneda} /> (el reconocido lo define el criterio del análisis)</p>
            {g.proveedor && <p>Proveedor: {g.proveedor}</p>}
            {g.responsable && <p>Responsable: {g.responsable}</p>}
            {g.real && <p>Real: <Monto valor={g.real.importe} moneda={g.moneda} /> el {fecha(g.real.fecha)} · registrado por {persona(g.real.registradoPor)}</p>}
            <p>Variación: <VariacionTexto d={g.desviacion} /></p>
          </div>
          {g.horas.length > 0 && (
            <table className="w-full text-xs">
              <thead className="text-muted-foreground"><tr><th className="py-1 text-left font-medium">Recurso</th><th className="text-left font-medium">Actividad</th><th className="text-right font-medium">Horas est.</th><th className="text-right font-medium">Horas reales</th><th className="text-right font-medium">Costo/h est.</th><th className="text-right font-medium">Costo/h real</th></tr></thead>
              <tbody>
                {g.horas.map((h) => (
                  <tr key={h.id} className="border-t">
                    <td className="py-1">{h.recurso.nombre}</td><td>{h.actividad}</td>
                    <td className="num text-right">{h.horasEstimadas}</td><td className="num text-right">{h.horasReales ?? '—'}</td>
                    <td className="num text-right">{h.costoHoraEstimado ? formatMonto(h.costoHoraEstimado, g.moneda) : 'Confidencial'}</td>
                    <td className="num text-right">{h.costoHoraReal ? formatMonto(h.costoHoraReal, g.moneda) : h.horasReales ? 'Confidencial' : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {g.distribucion && (
            <p className="text-xs">
              Distribución: {ei(g.distribucion.base)}{g.distribucion.porcentaje && ` · ${formatPorcentaje(g.distribucion.porcentaje)}`}{g.distribucion.montoBase && <> sobre <Monto valor={g.distribucion.montoBase} moneda={g.moneda} /></>}
              {g.distribucion.politica ? ` · política v${g.distribucion.politica.version}: ${g.distribucion.politica.descripcion}${g.distribucion.politica.documentoSustento ? ` (${g.distribucion.politica.documentoSustento})` : ''}` : ' · importe manual'}
            </p>
          )}
          {g.revision.estado !== 'NO_REQUERIDA' && (
            <Aviso tono={g.revision.estado === 'PENDIENTE' ? 'danger' : 'success'} icono={g.revision.estado === 'PENDIENTE' ? AlertTriangle : ShieldCheck}>
              {g.revision.motivo}
              {g.revision.estado === 'REVISADA' && <> — Revisado por {persona(g.revision.revisadoPor)}: {g.revision.comentario}</>}
            </Aviso>
          )}
          {g.justificacion && <p className="text-xs">Justificación: {g.justificacion}</p>}
          {g.documentos.length > 0 && (
            <ul className="space-y-1 text-xs">
              {g.documentos.map((d) => (
                <li key={d.id}>
                  <button className="inline-flex items-center gap-1.5 text-primary hover:underline" onClick={() => descargar(`/indirectos/documentos/${d.id}`).catch((e) => toast.error(mensajeError(e)))}>
                    <Paperclip className="size-3" /> {d.tipo}{d.numero ? ` ${d.numero}` : ''} · {d.nombreArchivo}
                  </button>
                  <span className="text-muted-foreground"> ({ei(d.etapa)}, {persona(d.usuario)})</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">
            Creado por {persona(g.auditoria.creadoPor)} el {fecha(g.auditoria.fechaCreacion)}
            {g.auditoria.actualizadoPor && ` · modificado por ${persona(g.auditoria.actualizadoPor)}`}
            {g.auditoria.confirmadoPor && ` · confirmado por ${persona(g.auditoria.confirmadoPor)} el ${fecha(g.auditoria.fechaConfirmacion)}`}
          </p>
          {acciones && <div className="flex flex-wrap gap-2">{acciones}</div>}
        </div>
      )}
    </div>
  );
}

function PorArea({ gastos, render }: { gastos: Gasto[]; render: (g: Gasto) => React.ReactNode }) {
  const areas = [...new Set(gastos.map((g) => g.categoria.area))];
  return (
    <>
      {areas.map((a) => (
        <div key={a}>
          <p className="border-b bg-subtle px-4 py-1.5 text-xs font-semibold text-muted-foreground">{ei(a)}</p>
          {gastos.filter((g) => g.categoria.area === a).map(render)}
        </div>
      ))}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ Estimación
type Dialogo = { tipo: 'editar' | 'nuevo' | 'noPrevisto' | 'real' | 'cancelar' | 'revision' | 'noEjecutado' | 'reabrir'; gasto?: Gasto } | null;

function useAccionesGasto(vista: VistaIndirectos) {
  const qc = useQueryClient();
  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ['indirectos', vista.proyecto.id] });
    qc.invalidateQueries({ queryKey: ['indirectos-comparacion', vista.proyecto.id] });
  };
  return { refrescar };
}

function Dialogos({ vista, d, cerrar }: { vista: VistaIndirectos; d: Dialogo; cerrar: () => void }) {
  const { refrescar } = useAccionesGasto(vista);
  if (!d) return null;
  const g = d.gasto;
  if (d.tipo === 'nuevo' || d.tipo === 'editar') return <EditorGasto vista={vista} gasto={g ?? null} onCerrar={cerrar} />;
  if (d.tipo === 'noPrevisto') return <EditorGasto vista={vista} gasto={null} noPrevisto onCerrar={cerrar} />;
  if (d.tipo === 'real' && g) return <RegistroReal vista={vista} gasto={g} onCerrar={cerrar} />;
  const conf = {
    cancelar: { titulo: 'Cancelar gasto estimado', etiqueta: 'Motivo', accion: 'Cancelar gasto', peligro: true, enviar: (t: string) => post(`/indirectos/gastos/${g!.id}/cancelar`, { motivo: t }) },
    revision: { titulo: 'Revisar posible duplicación', etiqueta: 'Comentario de la revisión', accion: 'Marcar como revisado', enviar: (t: string) => post(`/indirectos/gastos/${g!.id}/revision`, { comentario: t }) },
    noEjecutado: { titulo: 'Marcar como no ejecutado', etiqueta: 'Justificación', accion: 'Marcar no ejecutado', enviar: (t: string) => post(`/indirectos/gastos/${g!.id}/no-ejecutado`, { version: g!.version, justificacion: t }) },
    reabrir: { titulo: 'Reabrir los gastos indirectos', etiqueta: 'Motivo de la reapertura', accion: 'Reabrir', peligro: true, enviar: (t: string) => post(`/proyectos/${vista.proyecto.id}/indirectos/reabrir`, { motivo: t }) },
  }[d.tipo as 'cancelar' | 'revision' | 'noEjecutado' | 'reabrir'];
  return (
    <DialogoTexto
      titulo={conf.titulo}
      descripcion={g?.descripcion}
      etiqueta={conf.etiqueta}
      accion={conf.accion}
      peligro={'peligro' in conf}
      onCerrar={cerrar}
      onEnviar={async (t) => {
        await conf.enviar(t);
        toast.success('Listo');
        refrescar();
      }}
    />
  );
}

function Estimacion({ vista }: { vista: VistaIndirectos }) {
  const [d, setD] = useState<Dialogo>(null);
  const { refrescar } = useAccionesGasto(vista);
  const puede = (g: Gasto) => vista.permisos.areas.includes(g.categoria.area);
  const habilitada = vista.etapa.estimacionHabilitada;
  const estimados = vista.gastos.filter((g) => g.origen === 'ESTIMADO');
  const confirmar = useMutation({
    mutationFn: () => post<{ confirmados: number }>(`/proyectos/${vista.proyecto.id}/indirectos/confirmar-estimacion`),
    onSuccess: (r) => {
      toast.success(`${r.confirmados} gasto(s) confirmados: la estimación queda congelada`);
      refrescar();
    },
    onError: (e) => toast.error(mensajeError(e)),
  });
  return (
    <Card>
      <CardHeader
        title="Estimación (etapa de oferta)"
        description="Cada gasto se calcula según su método. Al confirmar, la estimación se congela y ya no se sobrescribe."
        actions={
          habilitada && (
            <>
              {vista.permisos.cerrar && estimados.some((g) => g.estado === 'ESTIMADO') && <Button size="sm" loading={confirmar.isPending} onClick={() => confirmar.mutate()}><CheckCircle2 /> Confirmar estimación</Button>}
              {vista.permisos.areas.length > 0 && <Button variant="primary" size="sm" onClick={() => setD({ tipo: 'nuevo' })}><Plus /> Agregar gasto</Button>}
            </>
          )
        }
      />
      {estimados.length ? (
        <PorArea
          gastos={estimados}
          render={(g) => (
            <DetalleGasto
              key={g.id}
              g={g}
              acciones={
                <>
                  {habilitada && puede(g) && g.estado === 'ESTIMADO' && <Button size="sm" onClick={() => setD({ tipo: 'editar', gasto: g })}><Pencil /> Editar</Button>}
                  {habilitada && puede(g) && g.estado === 'ESTIMADO' && <Button size="sm" variant="ghost" onClick={() => setD({ tipo: 'cancelar', gasto: g })}><XCircle /> Cancelar</Button>}
                  {vista.permisos.cerrar && g.revision.estado === 'PENDIENTE' && <Button size="sm" variant="soft" onClick={() => setD({ tipo: 'revision', gasto: g })}><ShieldCheck /> Revisar duplicación</Button>}
                </>
              }
            />
          )}
        />
      ) : (
        <Vacio titulo="Sin gastos estimados" descripcion="Agregue los gastos de administración, legales, de preventa y de estructura del proyecto." />
      )}
      <Dialogos vista={vista} d={d} cerrar={() => setD(null)} />
    </Card>
  );
}

// ------------------------------------------------------------------------------------------------ Registro real
function SubirComprobante({ g, onListo }: { g: Gasto; onListo: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const m = useMutation({
    mutationFn: (f: File) => {
      const form = new FormData();
      form.set('etapa', g.real || g.estado === 'EJECUTADO' ? 'REAL' : 'ESTIMACION');
      form.set('tipo', 'Comprobante');
      form.set('archivo', f);
      return api(`/indirectos/gastos/${g.id}/documentos`, { method: 'POST', form });
    },
    onSuccess: () => {
      toast.success('Comprobante adjuntado');
      onListo();
    },
    onError: (e) => toast.error(mensajeError(e)),
  });
  return (
    <>
      <input ref={ref} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && m.mutate(e.target.files[0])} />
      <Button size="sm" variant="ghost" loading={m.isPending} onClick={() => ref.current?.click()}><FileUp /> Adjuntar comprobante</Button>
    </>
  );
}

function Real({ vista }: { vista: VistaIndirectos }) {
  const [d, setD] = useState<Dialogo>(null);
  const { refrescar } = useAccionesGasto(vista);
  const habilitada = vista.etapa.realHabilitada;
  const cerrado = vista.etapa.cierre.estado === 'CERRADO';
  const puede = (g: Gasto) => vista.permisos.areas.includes(g.categoria.area);
  const activos = vista.gastos.filter((g) => g.estado !== 'CANCELADO');
  const cerrar = useMutation({
    mutationFn: () => post(`/proyectos/${vista.proyecto.id}/indirectos/cerrar`),
    onSuccess: () => {
      toast.success('Gastos indirectos cerrados: la comparación queda congelada');
      refrescar();
    },
    onError: (e) => toast.error(mensajeError(e)),
  });
  return (
    <Card>
      <CardHeader
        title="Registro real (etapa de cierre)"
        description={habilitada ? 'Registre el importe real de cada gasto, márquelo como no ejecutado o agregue gastos no previstos.' : cerrado ? 'Los gastos indirectos están cerrados.' : 'Se habilita cuando el proyecto pasa a ejecución.'}
        actions={
          <>
            {habilitada && vista.permisos.areas.length > 0 && <Button size="sm" onClick={() => setD({ tipo: 'noPrevisto' })}><Plus /> Gasto no previsto</Button>}
            {habilitada && vista.permisos.cerrar && <Button variant="primary" size="sm" loading={cerrar.isPending} onClick={() => cerrar.mutate()}><Lock /> Cerrar indirectos</Button>}
            {cerrado && vista.permisos.cerrar && <Button size="sm" onClick={() => setD({ tipo: 'reabrir' })}><LockOpen /> Reabrir</Button>}
          </>
        }
      />
      {cerrado && vista.etapa.cierre.fechaCierre && <Aviso className="m-4" icono={Lock}>Cerrados el {fecha(vista.etapa.cierre.fechaCierre)}. Una reapertura requiere motivo y queda auditada.</Aviso>}
      {activos.length ? (
        <PorArea
          gastos={activos}
          render={(g) => (
            <DetalleGasto
              key={g.id}
              g={g}
              acciones={
                habilitada &&
                puede(g) && (
                  <>
                    {g.estado !== 'NO_EJECUTADO' && <Button size="sm" variant="soft" onClick={() => setD({ tipo: 'real', gasto: g })}>{g.real ? 'Corregir real' : 'Registrar real'}</Button>}
                    {g.origen === 'ESTIMADO' && !g.real && g.estado !== 'NO_EJECUTADO' && <Button size="sm" variant="ghost" onClick={() => setD({ tipo: 'noEjecutado', gasto: g })}>No ejecutado</Button>}
                    <SubirComprobante g={g} onListo={refrescar} />
                  </>
                )
              }
            />
          )}
        />
      ) : (
        <Vacio titulo="Sin gastos" descripcion="No hay gastos indirectos registrados en el proyecto." />
      )}
      <Dialogos vista={vista} d={d} cerrar={() => setD(null)} />
    </Card>
  );
}

// ------------------------------------------------------------------------------------------------ Comparación
function VistaComparacion({ idProyecto }: { idProyecto: number }) {
  const { data: c } = useQuery({ queryKey: ['indirectos-comparacion', idProyecto], queryFn: () => get<Comparacion>(`/proyectos/${idProyecto}/indirectos/comparacion`) });
  if (!c) return <Skeleton className="h-48 w-full rounded-xl" />;
  const i = c.indicadores;
  const e = c.efectoEnResultado;
  return (
    <div className="space-y-4" data-testid="comparacion-indirectos">
      {c.congelado && <Aviso icono={Lock}>Comparación congelada al cierre del {fecha(c.fechaCierre ?? null)}.</Aviso>}
      <Card className="overflow-hidden">
        <CardHeader title="Estimado vs. real por área" description="Desviación = real − estimado; % = desviación ÷ estimado × 100." />
        <table className="w-full text-[13px]">
          <thead className="bg-subtle text-xs text-muted-foreground"><tr><th className="px-4 py-2 text-left font-medium">Área</th><th className="px-4 text-right font-medium">Estimado</th><th className="px-4 text-right font-medium">Real</th><th className="px-4 text-right font-medium">Variación</th></tr></thead>
          <tbody>
            {c.totales.areas.map((a) => (
              <tr key={a.area} className="border-t">
                <td className="px-4 py-2">{ei(a.area)}</td>
                <td className="px-4 text-right"><Monto valor={a.estimado} moneda={GS} /></td>
                <td className="px-4 text-right">{c.totales.conReal ? <Monto valor={a.real} moneda={GS} /> : '—'}</td>
                <td className="px-4 text-right"><VariacionTexto d={a.desviacion} /></td>
              </tr>
            ))}
            <tr className="border-t bg-subtle font-semibold">
              <td className="px-4 py-2">Total</td>
              <td className="px-4 text-right"><Monto valor={c.totales.estimado} moneda={GS} /></td>
              <td className="px-4 text-right">{c.totales.conReal ? <Monto valor={c.totales.real} moneda={GS} /> : '—'}</td>
              <td className="px-4 text-right"><VariacionTexto d={c.totales.desviacion} /></td>
            </tr>
          </tbody>
        </table>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Indicadores" />
          <div className="p-4">
            <DataList
              items={[
                ['% de desviación', i.porcentajeDesviacion !== null ? formatPorcentaje(i.porcentajeDesviacion) : '—'],
                ['Mayor desviación', i.categoriaMayorDesviacion ? <span key="m">{i.categoriaMayorDesviacion.nombre} · <VariacionTexto d={i.categoriaMayorDesviacion.desviacion} /></span> : '—'],
                ['Recursos con más horas', i.recursosMayorConsumo.length ? i.recursosMayorConsumo.map((r) => `${r.recurso} (${r.horasReales} h reales / ${r.horasEstimadas} h est.)`).join(' · ') : '—'],
                ['Gastos no previstos', i.noPrevistos.length ? i.noPrevistos.map((x) => `${x.descripcion}: ${formatMonto(x.real, GS)}`).join(' · ') : 'Ninguno'],
                ['Gastos no ejecutados', i.noEjecutados.length ? i.noEjecutados.map((x) => `${x.descripcion}: ${formatMonto(x.estimado, GS)}`).join(' · ') : 'Ninguno'],
              ]}
            />
          </div>
        </Card>
        <Card>
          <CardHeader title="Efecto en el resultado" description={e ? `Referencia: análisis ${e.analisis.codigo} (${ei(e.analisis.estado).toLowerCase()})` : 'Sin análisis financiero calculado'} />
          {e && (
            <div className="p-4">
              <DataList
                items={[
                  ['Participación en el costo total', `${e.participacionEstimada ? formatPorcentaje(e.participacionEstimada) : '—'} estimada · ${e.participacionReal ? formatPorcentaje(e.participacionReal) : '—'} real`],
                  ['Utilidad antes de impuestos', <span key="u">{formatMonto(e.utilidadAntesImpuestosProyectada, GS)} → {formatMonto(e.utilidadAntesImpuestosFinal, GS)}</span>],
                  ['Utilidad neta (aprox.)', <span key="n">{formatMonto(e.utilidadNetaProyectada, GS)} → {formatMonto(e.utilidadNetaFinal, GS)}</span>],
                  ['Diferencia de utilidad', <Monto key="d" valor={e.diferenciaUtilidad} moneda={GS} className={Number(e.diferenciaUtilidad) < 0 ? 'text-destructive' : 'text-success'} />],
                ]}
              />
              <p className="mt-2 text-xs text-muted-foreground">La utilidad neta final es una aproximación: la desviación modifica la base imponible a la tasa de renta del análisis.</p>
            </div>
          )}
        </Card>
      </div>
      <Card className="overflow-hidden">
        <CardHeader title="Detalle por gasto" />
        <table className="w-full text-[13px]">
          <thead className="bg-subtle text-xs text-muted-foreground"><tr><th className="px-4 py-2 text-left font-medium">Gasto</th><th className="px-4 text-left font-medium">Categoría</th><th className="px-4 text-right font-medium">Estimado</th><th className="px-4 text-right font-medium">Real</th><th className="px-4 text-right font-medium">Variación</th></tr></thead>
          <tbody>
            {c.gastos.map((g) => (
              <tr key={g.id} className="border-t">
                <td className="px-4 py-2">{g.descripcion}{g.justificacion && <span className="block text-xs text-muted-foreground">{g.justificacion}</span>}</td>
                <td className="px-4">{g.categoria}</td>
                <td className="px-4 text-right"><Monto valor={g.estimado} moneda={GS} /></td>
                <td className="px-4 text-right">{g.real !== null ? <Monto valor={g.real} moneda={GS} /> : '—'}</td>
                <td className="px-4 text-right"><VariacionTexto d={g.desviacion} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
