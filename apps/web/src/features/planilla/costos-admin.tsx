'use client';
import { etiqueta, formatPorcentaje } from '@erp/shared';
import { Card, CardHeader } from '@/components/ui/card';
import { Aviso, Monto } from '@/components/ui/misc';
import type { Planilla } from '@/lib/tipos';

/**
 * Reingeniería 2026-12: los costos administrativos y las pólizas ya no forman parte de la planilla
 * (se calculan en el Análisis financiero sobre el precio de venta). Este componente solo muestra,
 * en modo lectura, los costos administrativos HISTÓRICOS de planillas del modelo anterior.
 */
export function CostosAdministrativosHistoricos({ planilla: p }: { planilla: Planilla }) {
  return (
    <div className="space-y-4">
      <Aviso tono="warning">
        Registro histórico del modelo anterior: estos importes se calcularon sobre el costo y se sumaron al total. Hoy la administración interna se calcula sobre el precio de venta bruto, la externa sobre el precio neto y las pólizas por separado, en el Análisis financiero.
      </Aviso>
      <Card>
        <CardHeader title="Costos administrativos (modelo anterior)" />
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="px-4 py-2 font-medium">Descripción</th>
              <th className="px-2 font-medium">Categoría</th>
              <th className="px-2 font-medium">Cálculo</th>
              <th className="px-4 text-right font-medium">Importe USD</th>
            </tr>
          </thead>
          <tbody>
            {p.costosAdmin.map((a) => (
              <tr key={a.id} className="border-b last:border-0">
                <td className="px-4 py-2">{a.descripcion}</td>
                <td className="px-2 text-muted-foreground">{etiqueta(a.categoria)}</td>
                <td className="px-2 text-xs text-muted-foreground">
                  {a.tipoCalculo === 'PORCENTAJE' ? `${formatPorcentaje(a.porcentaje)} s/ ${a.baseCalculo?.nombre ?? '—'}` : etiqueta(a.tipoCalculo)}
                </td>
                <td className="px-4 text-right"><Monto valor={a.importe} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
