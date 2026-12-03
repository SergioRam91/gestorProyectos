'use client';
import { etiqueta, formatPorcentaje } from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Calculator, CheckCircle2, Copy, GitBranch, History, Lock, MoreHorizontal, PieChart, RefreshCcw, Scale, Settings2, ShieldCheck, SlidersHorizontal, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useState } from 'react';
import { toast } from 'sonner';
import { EstadoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, Skeleton } from '@/components/ui/card';
import { Field, Textarea } from '@/components/ui/input';
import { Aviso, Codigo, Confirmar, Monto, PageHeader } from '@/components/ui/misc';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlay';
import { FormConfiguracion } from '@/features/finanzas/form-configuracion';
import { GestionPolizas } from '@/features/finanzas/polizas';
import { AnalisisRentabilidad, ResumenFinanciero } from '@/features/finanzas/rentabilidad';
import { Comparacion, FormacionPrecio, Simulador } from '@/features/finanzas/simulador';
import { soloParametros, type Analisis } from '@/features/finanzas/tipos';
import { get, mensajeError, patch, post } from '@/lib/api';
import { usePerfil } from '@/lib/sesion';
import { fecha } from '@/lib/utils';

/** Base del análisis: costo consolidado del proyecto (nunca por componente) y su calidad. */
function BaseCostos({ analisis: a }: { analisis: Analisis }) {
  const c = a.calidadCosto;
  if (!c) return null;
  const tc = Number(a.tipoCambio);
  const conv = (usd: string | number) => (a.moneda === 'USD' ? String(usd) : (Number(usd) * tc).toFixed(4));
  const grupos: [string, string][] = [
    ['Bienes', conv(a.planilla.costoGrupoComponentes)],
    ['Servicios', conv(a.planilla.costoGrupoServicios)],
    ['Otros costos directos', conv(a.planilla.costoGrupoOtros)],
  ];
  return (
    <Card className="mb-4">
      <CardHeader
        title="Costos del proyecto"
        description={<>Costo consolidado de la planilla <Link className="text-primary hover:underline" href={`/planillas/${a.planilla.id}`}>{a.planilla.codigoPlanilla} v{a.planilla.version}</Link> ({a.planilla.estado.toLowerCase()}). El análisis es solo del proyecto: no hay rentabilidad por componente.</>}
      />
      <div className="grid gap-4 p-4 md:grid-cols-3">
        <dl className="space-y-1.5 text-[13px]">
          {grupos.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-2"><dt className="text-muted-foreground">{k}</dt><dd><Monto valor={v} moneda={a.moneda} /></dd></div>
          ))}
        </dl>
        <dl className="space-y-1.5 text-[13px]">
          <div className="flex justify-between gap-2 font-medium"><dt>Costo bruto (con IVA)</dt><dd><Monto valor={c.costoBruto} moneda={a.moneda} /></dd></div>
          <div className="flex justify-between gap-2 text-success"><dt>− Crédito fiscal reconocido</dt><dd><Monto valor={c.creditoFiscal} moneda={a.moneda} /></dd></div>
          <div className="flex justify-between gap-2 border-t pt-1.5 font-semibold"><dt>Costo económico total</dt><dd><Monto valor={c.costoEconomico} moneda={a.moneda} /></dd></div>
        </dl>
        <dl className="space-y-1.5 text-[13px]">
          {([['Confirmado', c.confirmado, c.porcentajeConfirmado, 'text-success'], ['Estimado', c.estimado, c.porcentajeEstimado, 'text-warning'], ['Pendiente de confirmación', c.pendiente, c.porcentajePendiente, 'text-destructive']] as const).map(([k, v, p, tono]) => (
            <div key={k} className="flex justify-between gap-2"><dt className={tono}>{k}</dt><dd><Monto valor={v} moneda={a.moneda} /> <span className="num text-xs text-muted-foreground">{formatPorcentaje(p)}</span></dd></div>
          ))}
        </dl>
      </div>
    </Card>
  );
}

export default function AnalisisFinanciero({ params }: { params: Promise<{ id: string }> }) {
  const { id: idStr } = use(params);
  const id = Number(idStr);
  const router = useRouter();
  const qc = useQueryClient();
  const perfil = usePerfil().data;
  const [confAprobar, setConfAprobar] = useState(false);
  const [anular, setAnular] = useState(false);
  const [motivo, setMotivo] = useState('');
  const { data: a, isLoading } = useQuery({ queryKey: ['analisis', id], queryFn: () => get<Analisis>(`/analisis/${id}`) });
  const actualizar = (r: Analisis) => {
    qc.setQueryData(['analisis', id], (prev: Analisis | undefined) => ({ ...prev, ...r }));
    qc.invalidateQueries({ queryKey: ['comparacion'] });
    qc.invalidateQueries({ queryKey: ['analisis', 'lista'] });
  };
  const accion = (ruta: string, exito: string, body?: () => object) =>
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useMutation({
      mutationFn: () => post<Analisis>(`/analisis/${id}/${ruta}`, body?.()),
      onSuccess: (r) => {
        toast.success(exito);
        if (r.id !== id) router.push(`/finanzas/${r.id}`);
        else actualizar(r);
      },
      onError: (e) => toast.error(mensajeError(e)),
    });
  const recalcular = accion('recalcular', 'Análisis recalculado con los costos vigentes');
  const aprobar = accion('aprobar', 'Análisis aprobado');
  const anularM = accion('anular', 'Análisis anulado', () => ({ motivo }));
  const version = accion('nueva-version', 'Nueva versión creada');
  const duplicar = accion('duplicar', 'Escenario duplicado', () => ({}));
  const proyectar = accion('proyectar-version-vigente', 'Nuevo escenario proyectado con la versión vigente de los costos');
  const configurar = useMutation({
    mutationFn: (v: Record<string, unknown>) => patch<Analisis>(`/analisis/${id}/configuracion`, { ...v, revision: a?.revision }),
    onSuccess: (r) => {
      actualizar(r);
      toast.success(r.errorCalculo ? 'Configuración guardada, pero el escenario no tiene solución' : 'Configuración guardada y análisis recalculado');
    },
  });
  const aProyecto = useMutation({
    mutationFn: () => post(`/proyectos/${a!.idProyecto}/configuracion-financiera`, soloParametros(a!.configuracion!)),
    onSuccess: () => toast.success('Configuración guardada como predeterminada del proyecto (los análisis existentes no cambian)'),
    onError: (e) => toast.error(mensajeError(e)),
  });

  if (isLoading || !a) return <div className="space-y-4"><Skeleton className="h-16 w-1/2" /><Skeleton className="h-96 w-full rounded-xl" /></div>;
  const permisos = perfil?.permisos ?? [];
  const todos = (p: string) => permisos.includes('*') || permisos.includes(p);
  const borrador = a.estado === 'BORRADOR';
  const editable = borrador && todos('finanzas.analisis.editar');
  const r = a.resultado?.detalle.resultado ?? null;

  return (
    <>
      <PageHeader
        migas={[{ label: 'Análisis financiero', href: '/finanzas' }, { label: a.proyecto.codigoProyecto, href: `/proyectos/${a.proyecto.id}` }, { label: `${a.codigoAnalisis} v${a.version}` }]}
        title={<span className="flex flex-wrap items-center gap-3">{a.nombreEscenario} <EstadoBadge estado={a.estado} /></span>}
        meta={
          <>
            <Codigo className="text-foreground">{a.codigoAnalisis} v{a.version}</Codigo>
            <span>{etiqueta(a.tipoEscenario)} · {etiqueta(a.modoCalculo)}</span>
            <span>Planilla <Link className="hover:text-primary" href={`/planillas/${a.planilla.id}`}>{a.planilla.codigoPlanilla} v{a.planilla.version}</Link> ({etiqueta(a.planilla.estado).toLowerCase()})</span>
            <span>{a.moneda} · TC {a.tipoCambio}</span>
            {a.calculadoEn && <span>Calculado {fecha(a.calculadoEn, true)}</span>}
          </>
        }
        actions={
          <>
            {borrador && todos('finanzas.analisis.aprobar') && <Button variant="primary" onClick={() => setConfAprobar(true)}><CheckCircle2 /> Aprobar</Button>}
            {!borrador && a.estado !== 'ANULADO' && todos('finanzas.analisis.editar') && (
              <Button variant="primary" loading={version.isPending} onClick={() => version.mutate()}><GitBranch /> Nueva versión</Button>
            )}
            <Menu>
              <MenuTrigger asChild><Button size="icon" aria-label="Más acciones"><MoreHorizontal /></Button></MenuTrigger>
              <MenuContent>
                {editable && <MenuItem onSelect={() => recalcular.mutate()}><RefreshCcw /> Recalcular con costos vigentes</MenuItem>}
                {todos('finanzas.analisis.editar') && <MenuItem onSelect={() => duplicar.mutate()}><Copy /> Duplicar como escenario</MenuItem>}
                {a.configuracion && todos('finanzas.analisis.editar') && <MenuItem onSelect={() => aProyecto.mutate()}><Settings2 /> Usar esta configuración en el proyecto</MenuItem>}
                {(a.versiones?.length ?? 0) > 1 && (
                  <>
                    <MenuSeparator />
                    <MenuLabel>Versiones</MenuLabel>
                    {a.versiones!.map((v) => (
                      <MenuItem key={v.id} onSelect={() => router.push(`/finanzas/${v.id}`)}><History /> v{v.version} · {etiqueta(v.estado)}</MenuItem>
                    ))}
                  </>
                )}
                {a.estado !== 'ANULADO' && a.estado !== 'REEMPLAZADO' && todos('finanzas.analisis.aprobar') && (
                  <>
                    <MenuSeparator />
                    <MenuItem peligro onSelect={() => setAnular(true)}><XCircle /> Anular</MenuItem>
                  </>
                )}
              </MenuContent>
            </Menu>
          </>
        }
      />

      {!borrador && (
        <Aviso tono={a.estado === 'ANULADO' ? 'danger' : 'info'} icono={Lock} className="mb-4">
          {a.estado === 'APROBADO' && <>Aprobado por {a.aprobador?.nombre} {a.aprobador?.apellido} el {fecha(a.fechaAprobacion, true)}. No se modifica: use el simulador o genere una nueva versión.</>}
          {a.estado === 'REEMPLAZADO' && 'Esta versión fue reemplazada por una aprobación posterior y se conserva como historial.'}
          {a.estado === 'ANULADO' && <>Anulado. Motivo: {a.motivoAnulacion}</>}
        </Aviso>
      )}
      {a.errorCalculo && <Aviso tono="danger" className="mb-4">{a.errorCalculo}</Aviso>}
      {borrador && a.costosDesactualizados && (
        <Aviso tono="warning" className="mb-4">
          La planilla de referencia cambió desde el último cálculo.{' '}
          {editable && <button className="font-medium underline" onClick={() => recalcular.mutate()}>Recalcular ahora</button>}
        </Aviso>
      )}
      {a.vinculoPlanilla?.estado === 'DESACTUALIZADO' && (
        <Aviso tono="warning" icono={History} className="mb-4">
          <p className="font-medium">Escenario vinculado a una versión anterior de los costos ({a.vinculoPlanilla.planilla.codigo} v{a.vinculoPlanilla.planilla.version}). Sus resultados se conservan como históricos.</p>
          <ul className="mt-1 list-disc pl-5 text-xs">{a.vinculoPlanilla.motivos.map((m) => <li key={m}>{m}</li>)}</ul>
          {a.vinculoPlanilla.planillaVigente && todos('finanzas.analisis.editar') && (
            <Button size="sm" className="mt-2" loading={proyectar.isPending} onClick={() => proyectar.mutate()}>
              Proyectar un escenario nuevo con {a.vinculoPlanilla.planillaVigente.codigo} v{a.vinculoPlanilla.planillaVigente.version}
            </Button>
          )}
        </Aviso>
      )}
      {a.planilla.estado !== 'APROBADA' && borrador && <Aviso tono="info" className="mb-4">Para aprobar el análisis, la planilla {a.planilla.codigoPlanilla} v{a.planilla.version} debe estar aprobada.</Aviso>}

      <Tabs defaultValue="resumen">
        <TabsList className="mb-4 flex-wrap">
          <TabsTrigger value="resumen"><PieChart /> Resumen</TabsTrigger>
          <TabsTrigger value="configuracion"><Settings2 /> Configuración</TabsTrigger>
          <TabsTrigger value="polizas"><ShieldCheck /> Pólizas <span className="num text-xs text-muted-foreground">{a.polizas.length}</span></TabsTrigger>
          <TabsTrigger value="precio"><Calculator /> Formación del precio</TabsTrigger>
          <TabsTrigger value="rentabilidad"><BarChart3 /> Rentabilidad</TabsTrigger>
          <TabsTrigger value="simulador"><SlidersHorizontal /> Simulador</TabsTrigger>
          <TabsTrigger value="comparacion"><Scale /> Comparación</TabsTrigger>
        </TabsList>
        <TabsContent value="resumen">
          <BaseCostos analisis={a} />
          {r ? <ResumenFinanciero r={r} moneda={a.moneda} /> : <Aviso tono="warning">Sin resultado: ajuste la configuración o la formación del precio.</Aviso>}
        </TabsContent>
        <TabsContent value="configuracion">
          {a.configuracion && (
            <FormConfiguracion configuracion={a.configuracion} soloLectura={!editable} onGuardar={(v) => configurar.mutate(v)} guardando={configurar.isPending} error={configurar.error} textoGuardar="Guardar y recalcular" />
          )}
        </TabsContent>
        <TabsContent value="polizas"><GestionPolizas analisis={a} editable={editable} /></TabsContent>
        <TabsContent value="precio">{a.configuracion && <FormacionPrecio analisis={a} editable={editable} />}</TabsContent>
        <TabsContent value="rentabilidad">{r ? <AnalisisRentabilidad r={r} moneda={a.moneda} /> : <Aviso tono="warning">Sin resultado.</Aviso>}</TabsContent>
        <TabsContent value="simulador">{a.configuracion && <Simulador analisis={a} puedeGuardar={todos('finanzas.analisis.editar')} />}</TabsContent>
        <TabsContent value="comparacion"><Comparacion analisis={a} /></TabsContent>
      </Tabs>

      <Confirmar
        abierto={confAprobar}
        onAbierto={setConfAprobar}
        titulo={`Aprobar ${a.codigoAnalisis} v${a.version}`}
        descripcion={<>Se recalcula con los costos vigentes y queda congelado: precio bruto <b><Monto valor={a.precioVentaBruto} moneda={a.moneda} /></b>, utilidad neta <b><Monto valor={a.utilidadCalculada} moneda={a.moneda} /></b>.</>}
        textoConfirmar="Aprobar análisis"
        cargando={aprobar.isPending}
        onConfirmar={() => aprobar.mutate(undefined, { onSettled: () => setConfAprobar(false) })}
      />
      <Confirmar
        abierto={anular}
        onAbierto={setAnular}
        peligro
        titulo={`Anular ${a.codigoAnalisis} v${a.version}`}
        descripcion="Se conserva como historial pero deja de considerarse."
        textoConfirmar="Anular"
        cargando={anularM.isPending}
        onConfirmar={() => anularM.mutate(undefined, { onSuccess: () => { setAnular(false); setMotivo(''); } })}
      >
        <Field label="Motivo" required><Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus /></Field>
      </Confirmar>
    </>
  );
}
