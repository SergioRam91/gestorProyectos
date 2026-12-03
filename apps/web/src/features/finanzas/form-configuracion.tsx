'use client';
import { BaseRenta, BaseRetencionDncp, BaseRetencionIva, CriterioUtilidad, etiqueta, TratamientoCredito, TratamientoDncp } from '@erp/shared';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { type ConfiguracionFin, soloParametros } from './tipos';

type Valores = Record<string, unknown>;

/** Base de cálculo visible junto a cada porcentaje (requerimiento: "mostrar claramente la base"). */
function Base({ children }: { children: React.ReactNode }) {
  return <span className="mt-1 inline-block rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-primary-soft-foreground">Base: {children}</span>;
}

/**
 * Configuración financiera (Pantalla 2). Se usa para la configuración predeterminada, la del proyecto y la
 * copia propia de cada análisis. Las bases de la administración son invariables y se muestran fijas.
 */
export function FormConfiguracion({
  configuracion,
  soloLectura,
  textoGuardar = 'Guardar configuración',
  onGuardar,
  guardando,
  error,
  compacto,
}: {
  configuracion: ConfiguracionFin;
  soloLectura?: boolean;
  textoGuardar?: string;
  onGuardar?: (v: Valores) => void;
  guardando?: boolean;
  error?: unknown;
  compacto?: boolean;
}) {
  const [v, setV] = useState<Valores>(soloParametros(configuracion));
  useEffect(() => setV(soloParametros(configuracion)), [configuracion]);
  const set = (k: string, x: unknown) => setV((p) => ({ ...p, [k]: x }));
  const txt = (k: string) => (v[k] === null || v[k] === undefined ? '' : String(v[k]));
  const errores = error instanceof ApiError && Array.isArray(error.detalles) ? Object.fromEntries((error.detalles as { campo: string; mensaje: string }[]).map((d) => [d.campo, d.mensaje])) : {};
  const pctInput = (k: string, label: string, base?: React.ReactNode, activoKey?: string) => (
    <Field label={label} error={errores[k]} hint={base ? <Base>{base}</Base> : undefined}>
      <div className="flex items-center gap-2">
        <Input className="num text-right" inputMode="decimal" value={txt(k)} disabled={soloLectura || (activoKey ? !v[activoKey] : false)} onChange={(e) => set(k, e.target.value)} aria-label={label} />
        <span className="text-xs text-muted-foreground">%</span>
      </div>
    </Field>
  );
  const aplica = (k: string, label: string) => (
    <label className="flex items-center gap-2 text-[13px]">
      <Checkbox checked={!!v[k]} disabled={soloLectura} onChange={(e) => set(k, e.target.checked)} /> {label}
    </label>
  );
  const select = (k: string, label: string, opciones: readonly string[], disabled = false) => (
    <Field label={label} error={errores[k]}>
      <Select value={txt(k)} disabled={soloLectura || disabled} onChange={(e) => set(k, e.target.value)}>
        {opciones.map((o) => <option key={o} value={o}>{etiqueta(o)}</option>)}
      </Select>
    </Field>
  );
  const absoluta = v.criterioUtilidad === 'UTILIDAD_ABSOLUTA';
  const grid = cn('grid gap-4', compacto ? 'sm:grid-cols-2' : 'sm:grid-cols-2 xl:grid-cols-4');
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Administración" description="Porcentajes independientes. Las bases son fijas por regla del negocio." />
        <div className={cn(grid, 'p-4')}>
          <div className="space-y-2">
            {aplica('adminInternoActivo', 'Aplica administración interna')}
            {pctInput('porcentajeAdminInterno', 'Administración interna', 'precio de venta BRUTO (con IVA)', 'adminInternoActivo')}
          </div>
          <div className="space-y-2">
            {aplica('adminExternoActivo', 'Aplica administración externa')}
            {pctInput('porcentajeAdminExterno', 'Administración externa', 'precio de venta NETO (sin IVA)', 'adminExternoActivo')}
          </div>
        </div>
      </Card>
      <Card>
        <CardHeader title="Utilidad deseada" />
        <div className={cn(grid, 'p-4')}>
          {select('criterioUtilidad', 'Criterio de rentabilidad', CriterioUtilidad)}
          {absoluta ? (
            <Field label="Utilidad absoluta deseada" error={errores.utilidadAbsolutaDeseada}>
              <Input className="num text-right" inputMode="decimal" value={txt('utilidadAbsolutaDeseada')} disabled={soloLectura} onChange={(e) => set('utilidadAbsolutaDeseada', e.target.value)} />
            </Field>
          ) : (
            pctInput(
              'porcentajeUtilidadDeseada',
              'Utilidad deseada (después de impuestos)',
              v.criterioUtilidad === 'NETO_SOBRE_PRECIO_BRUTO' ? 'precio de venta bruto' : v.criterioUtilidad === 'SOBRE_COSTO_ECONOMICO' ? 'costo económico' : 'precio de venta neto',
            )
          )}
        </div>
      </Card>
      <Card>
        <CardHeader title="IVA y crédito fiscal proyectado" description="El crédito fiscal no se carga en la adquisición: se proyecta aquí a partir del IVA contenido en las adquisiciones de la planilla. No se asume que todo el IVA sea acreditable." />
        <div className={cn(grid, 'p-4')}>
          {pctInput('tasaIva', 'Tasa de IVA de la venta', 'PV bruto = PV neto × (1 + tasa)')}
          {select('tratamientoCredito', 'Determinación del crédito fiscal', TratamientoCredito)}
          {v.tratamientoCredito === 'PORCENTAJE_UNIFORME' && pctInput('porcentajeCreditoUniforme', '% del IVA contenido proyectado como crédito', 'IVA contenido en las adquisiciones')}
        </div>
      </Card>
      <Card>
        <CardHeader title="Impuestos y retenciones" description="Las retenciones recuperables afectan el efectivo disponible, no la utilidad. Ninguna tasa se aplica por defecto: active solo las que correspondan." />
        <div className="space-y-5 p-4">
          <div className={grid}>
            <div className="space-y-2">{aplica('rentaAplica', 'Aplica impuesto a la renta')}{pctInput('tasaRenta', 'Impuesto a la renta', etiqueta(String(v.baseRenta)), 'rentaAplica')}</div>
            {select('baseRenta', 'Base del impuesto a la renta', BaseRenta, !v.rentaAplica)}
            {v.baseRenta === 'MONTO_MANUAL' && (
              <Field label="Monto base (renta)" error={errores.montoBaseRenta}><Input className="num text-right" value={txt('montoBaseRenta')} disabled={soloLectura} onChange={(e) => set('montoBaseRenta', e.target.value)} /></Field>
            )}
            <Field label="Ajuste fiscal (suma a la base)" error={errores.ajusteFiscalRenta}>
              <Input className="num text-right" inputMode="decimal" value={txt('ajusteFiscalRenta')} disabled={soloLectura || !v.rentaAplica} onChange={(e) => set('ajusteFiscalRenta', e.target.value)} />
            </Field>
            <Field label="Deducciones aplicables (restan de la base)" error={errores.deduccionesRenta}>
              <Input className="num text-right" inputMode="decimal" value={txt('deduccionesRenta')} disabled={soloLectura || !v.rentaAplica} onChange={(e) => set('deduccionesRenta', e.target.value)} />
            </Field>
          </div>
          <div className={grid}>
            <div className="space-y-2">{aplica('retencionRentaAplica', 'Aplica retención de renta')}{pctInput('porcentajeRetencionRenta', 'Retención de renta', etiqueta(String(v.baseRetencionRenta)), 'retencionRentaAplica')}</div>
            {select('baseRetencionRenta', 'Base de la retención de renta', BaseRetencionDncp, !v.retencionRentaAplica)}
            {v.baseRetencionRenta === 'MONTO_MANUAL' && (
              <Field label="Monto base (retención de renta)" error={errores.montoBaseRetencionRenta}><Input className="num text-right" value={txt('montoBaseRetencionRenta')} disabled={soloLectura} onChange={(e) => set('montoBaseRetencionRenta', e.target.value)} /></Field>
            )}
            <p className="self-end text-xs text-muted-foreground">Se imputa al impuesto a la renta proyectado; el excedente queda como saldo a favor (no es gasto).</p>
          </div>
          <div className={grid}>
            <div className="space-y-2">{aplica('retencionIvaAplica', 'Aplica retención de IVA')}{pctInput('porcentajeRetencionIva', 'Retención de IVA', etiqueta(String(v.baseRetencionIva)), 'retencionIvaAplica')}</div>
            {select('baseRetencionIva', 'Base de la retención de IVA', BaseRetencionIva, !v.retencionIvaAplica)}
            {v.baseRetencionIva === 'MONTO_MANUAL' && (
              <Field label="Monto base (retención IVA)" error={errores.montoBaseRetencionIva}><Input className="num text-right" value={txt('montoBaseRetencionIva')} disabled={soloLectura} onChange={(e) => set('montoBaseRetencionIva', e.target.value)} /></Field>
            )}
            <Field label="Condición de aplicación">
              <Input value={txt('condicionRetencionIva')} disabled={soloLectura || !v.retencionIvaAplica} placeholder="Ej. cliente agente de retención" onChange={(e) => set('condicionRetencionIva', e.target.value)} />
            </Field>
          </div>
          <div className={grid}>
            <div className="space-y-2">{aplica('retencionDncpAplica', 'Aplica retención DNCP')}{pctInput('porcentajeRetencionDncp', 'Retención DNCP', etiqueta(String(v.baseRetencionDncp)), 'retencionDncpAplica')}</div>
            {select('baseRetencionDncp', 'Base de la retención DNCP', BaseRetencionDncp, !v.retencionDncpAplica)}
            {v.baseRetencionDncp === 'MONTO_MANUAL' && (
              <Field label="Monto base (DNCP)" error={errores.montoBaseRetencionDncp}><Input className="num text-right" value={txt('montoBaseRetencionDncp')} disabled={soloLectura} onChange={(e) => set('montoBaseRetencionDncp', e.target.value)} /></Field>
            )}
            {select('tratamientoDncp', 'Tratamiento de la retención DNCP', TratamientoDncp, !v.retencionDncpAplica)}
          </div>
        </div>
      </Card>
      {!soloLectura && onGuardar && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <Field label="Observaciones" className="min-w-[240px] flex-1">
            <Textarea className="min-h-10" value={txt('observaciones')} onChange={(e) => set('observaciones', e.target.value)} />
          </Field>
          <Button variant="primary" loading={guardando} onClick={() => onGuardar(v)}>{textoGuardar}</Button>
        </div>
      )}
      {error instanceof ApiError && !Object.keys(errores).length && <p className="text-xs text-destructive" role="alert">{error.message}</p>}
    </div>
  );
}
