'use client';
import { etiqueta, TipoEscenario } from '@erp/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Aviso } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { ApiError, get, mensajeError, post } from '@/lib/api';
import type { Pagina } from '@/lib/tipos';
import type { Analisis } from './tipos';

interface PlanillaOpc {
  id: number;
  codigoPlanilla: string;
  version: number;
  nombre: string;
  estado: string;
  tipoCambio: string;
  costoTotal: string;
}

export function NuevoAnalisis({ abierto, onAbierto, idProyecto: inicial }: { abierto: boolean; onAbierto: (v: boolean) => void; idProyecto?: number }) {
  const router = useRouter();
  const proyectos = useQuery({ queryKey: ['proyectos', 'opc'], queryFn: () => get<{ id: number; codigoProyecto: string; nombre: string }[]>('/proyectos/opciones'), enabled: abierto }).data ?? [];
  const [idProyecto, setIdProyecto] = useState<number | undefined>(inicial);
  useEffect(() => {
    if (abierto) setIdProyecto(inicial);
  }, [abierto, inicial]);
  const costeo = useQuery({
    queryKey: ['costeo-proyecto', idProyecto],
    queryFn: () => get<{ series: { versiones: PlanillaOpc[] }[] }>(`/proyectos/${idProyecto}/costeo`),
    enabled: abierto && !!idProyecto,
  }).data;
  const planillas = (costeo?.series ?? []).flatMap((s) => s.versiones).filter((p) => p.estado !== 'ANULADA');
  const [f, setF] = useState({ idPlanilla: '', nombreEscenario: 'Escenario esperado', tipoEscenario: 'ESPERADO', modoCalculo: 'UTILIDAD_DESEADA', presupuestoCliente: '', presupuestoIncluyeIva: true, moneda: 'PYG' });
  useEffect(() => {
    if (planillas.length && !planillas.some((p) => String(p.id) === f.idPlanilla)) setF((x) => ({ ...x, idPlanilla: String((planillas.find((p) => p.estado === 'APROBADA') ?? planillas[0]).id) }));
  }, [planillas, f.idPlanilla]);
  const m = useMutation({
    mutationFn: () =>
      post<Analisis>(`/proyectos/${idProyecto}/analisis`, {
        ...f,
        idPlanilla: Number(f.idPlanilla),
        presupuestoCliente: f.modoCalculo === 'PRESUPUESTO_CLIENTE' ? f.presupuestoCliente : null,
      }),
    onSuccess: (a) => {
      toast.success(`Análisis ${a.codigoAnalisis} creado`);
      if (a.errorCalculo) toast.warning(a.errorCalculo);
      onAbierto(false);
      router.push(`/finanzas/${a.id}`);
    },
  });
  const errores = m.error instanceof ApiError && Array.isArray(m.error.detalles) ? Object.fromEntries((m.error.detalles as { campo: string; mensaje: string }[]).map((d) => [d.campo, d.mensaje])) : {};
  const set = (k: string, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Dialog open={abierto} onOpenChange={onAbierto}>
      <DialogContent lado title="Nuevo análisis financiero" description="Toma el costo de ejecución de una planilla y aplica la configuración financiera vigente del proyecto.">
        <div className="space-y-4 px-5 py-5">
          <Field label="Proyecto" required>
            <Select value={idProyecto ?? ''} onChange={(e) => setIdProyecto(Number(e.target.value) || undefined)}>
              <option value="">Seleccione…</option>
              {proyectos.map((p) => <option key={p.id} value={p.id}>{p.codigoProyecto} · {p.nombre}</option>)}
            </Select>
          </Field>
          <Field label="Planilla de costos de referencia" required error={errores.idPlanilla}>
            <Select value={f.idPlanilla} onChange={(e) => set('idPlanilla', e.target.value)} disabled={!planillas.length}>
              {planillas.map((p) => <option key={p.id} value={p.id}>{p.codigoPlanilla} v{p.version} · {p.nombre} ({etiqueta(p.estado).toLowerCase()})</option>)}
            </Select>
          </Field>
          {idProyecto && costeo && !planillas.length && <Aviso tono="warning">El proyecto no tiene planillas de costos: cree una antes del análisis.</Aviso>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nombre del escenario" required error={errores.nombreEscenario}><Input value={f.nombreEscenario} onChange={(e) => set('nombreEscenario', e.target.value)} /></Field>
            <Field label="Tipo de escenario">
              <Select value={f.tipoEscenario} onChange={(e) => set('tipoEscenario', e.target.value)}>{TipoEscenario.map((t) => <option key={t} value={t}>{etiqueta(t)}</option>)}</Select>
            </Field>
          </div>
          <Field label="Modo">
            <Select value={f.modoCalculo} onChange={(e) => set('modoCalculo', e.target.value)}>
              <option value="UTILIDAD_DESEADA">Calcular el precio por utilidad deseada</option>
              <option value="PRESUPUESTO_CLIENTE">Analizar el presupuesto del cliente</option>
            </Select>
          </Field>
          {f.modoCalculo === 'PRESUPUESTO_CLIENTE' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Presupuesto del cliente" required error={errores.presupuestoCliente}><Input className="num text-right" value={f.presupuestoCliente} onChange={(e) => set('presupuestoCliente', e.target.value)} /></Field>
              <Field label="El presupuesto">
                <Select value={f.presupuestoIncluyeIva ? 'si' : 'no'} onChange={(e) => set('presupuestoIncluyeIva', e.target.value === 'si')}>
                  <option value="si">incluye IVA</option>
                  <option value="no">no incluye IVA</option>
                </Select>
              </Field>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Moneda del análisis">
              <Select value={f.moneda} onChange={(e) => set('moneda', e.target.value)}>
                <option value="PYG">Guaraníes (PYG)</option>
                <option value="USD">Dólares (USD)</option>
              </Select>
            </Field>
            <Field label="Tipo de cambio" hint="Se usa el de la versión de planilla elegida, para que el costo coincida con el consolidado."><Input className="num text-right" value={planillas.find((p) => String(p.id) === f.idPlanilla)?.tipoCambio ?? '—'} readOnly disabled /></Field>
          </div>
          {m.error && !Object.keys(errores).length && <p className="text-xs text-destructive" role="alert">{mensajeError(m.error)}</p>}
        </div>
        <DialogFooter className="mt-auto">
          <Button onClick={() => onAbierto(false)}>Cancelar</Button>
          <Button variant="primary" disabled={!idProyecto || !f.idPlanilla || m.isPending} loading={m.isPending} onClick={() => m.mutate()}>Crear análisis</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export type { Pagina };
