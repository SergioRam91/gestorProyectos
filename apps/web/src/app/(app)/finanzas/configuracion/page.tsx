'use client';
import { etiqueta, formatPorcentaje, ModalidadPoliza } from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EstadoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, Skeleton } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/input';
import { Aviso, PageHeader } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlay';
import { FormConfiguracion } from '@/features/finanzas/form-configuracion';
import type { ConfiguracionFin, TipoPoliza } from '@/features/finanzas/tipos';
import { get, mensajeError, patch, post } from '@/lib/api';
import { usePermiso } from '@/lib/sesion';
import { fecha, hoyLocal } from '@/lib/utils';

interface Parametro {
  id: number;
  codigo: string;
  nombre: string;
  tasa: string;
  baseCalculo: string;
  vigenciaDesde: string;
  vigenciaHasta: string | null;
  observaciones: string | null;
}

function TiposPoliza({ puede }: { puede: boolean }) {
  const qc = useQueryClient();
  const tipos = useQuery({ queryKey: ['tipos-poliza', 'todos'], queryFn: () => get<TipoPoliza[]>('/finanzas/tipos-poliza?todos=true') }).data ?? [];
  const [nuevo, setNuevo] = useState(false);
  const [f, setF] = useState({ codigo: '', nombre: '', modalidadSugerida: 'PCT_PRECIO_BRUTO', baseAseguradaSugerida: '', tarifaSugerida: '' });
  const crear = useMutation({
    mutationFn: () => post('/finanzas/tipos-poliza', { ...f, baseAseguradaSugerida: f.baseAseguradaSugerida || null, tarifaSugerida: f.tarifaSugerida || null }),
    onSuccess: () => { toast.success('Tipo de póliza creado'); setNuevo(false); qc.invalidateQueries({ queryKey: ['tipos-poliza'] }); },
    onError: (e) => toast.error(mensajeError(e)),
  });
  const estado = useMutation({
    mutationFn: (t: TipoPoliza) => patch(`/finanzas/tipos-poliza/${t.id}`, { estado: t.estado === 'ACTIVO' ? 'INACTIVO' : 'ACTIVO' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tipos-poliza'] }),
  });
  return (
    <Card>
      <CardHeader title="Tipos de póliza" description="Catálogo extensible. La modalidad y los porcentajes son sugerencias: cada póliza del análisis los puede cambiar." actions={puede && <Button size="sm" variant="primary" onClick={() => setNuevo(true)}><Plus /> Nuevo tipo</Button>} />
      <table className="w-full text-[13px]">
        <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="px-4 py-2 font-medium">Tipo</th><th className="px-2 font-medium">Modalidad sugerida</th><th className="px-2 text-right font-medium">Base aseg.</th><th className="px-2 text-right font-medium">Tarifa</th><th className="px-4 font-medium">Estado</th></tr></thead>
        <tbody>
          {tipos.map((t) => (
            <tr key={t.id} className="border-b last:border-0">
              <td className="px-4 py-2">{t.nombre}<p className="num text-xs text-muted-foreground">{t.codigo}</p></td>
              <td className="px-2 text-xs">{etiqueta(t.modalidadSugerida)}</td>
              <td className="num px-2 text-right">{t.baseAseguradaSugerida ? formatPorcentaje(t.baseAseguradaSugerida) : '—'}</td>
              <td className="num px-2 text-right">{t.tarifaSugerida ? formatPorcentaje(t.tarifaSugerida) : '—'}</td>
              <td className="px-4">{puede ? <button onClick={() => estado.mutate(t)} aria-label={`Cambiar estado de ${t.nombre}`}><EstadoBadge estado={t.estado} /></button> : <EstadoBadge estado={t.estado} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Dialog open={nuevo} onOpenChange={setNuevo}>
        <DialogContent title="Nuevo tipo de póliza">
          <div className="space-y-3 px-5 py-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Código" required><Input className="uppercase" value={f.codigo} onChange={(e) => setF({ ...f, codigo: e.target.value })} /></Field>
              <Field label="Nombre" required><Input value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} /></Field>
            </div>
            <Field label="Modalidad sugerida"><Select value={f.modalidadSugerida} onChange={(e) => setF({ ...f, modalidadSugerida: e.target.value })}>{ModalidadPoliza.map((m) => <option key={m} value={m}>{etiqueta(m)}</option>)}</Select></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Base asegurada sugerida (%)"><Input className="num" value={f.baseAseguradaSugerida} onChange={(e) => setF({ ...f, baseAseguradaSugerida: e.target.value })} /></Field>
              <Field label="Tarifa sugerida (%)"><Input className="num" value={f.tarifaSugerida} onChange={(e) => setF({ ...f, tarifaSugerida: e.target.value })} /></Field>
            </div>
          </div>
          <DialogFooter><Button onClick={() => setNuevo(false)}>Cancelar</Button><Button variant="primary" loading={crear.isPending} onClick={() => crear.mutate()}>Crear</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function ParametrosFiscales({ puede }: { puede: boolean }) {
  const qc = useQueryClient();
  const datos = useQuery({ queryKey: ['parametros-fiscales'], queryFn: () => get<Parametro[]>('/finanzas/parametros-fiscales') }).data ?? [];
  const [sel, setSel] = useState<Parametro | null>(null);
  const [tasa, setTasa] = useState('');
  const [desde, setDesde] = useState(hoyLocal());
  const m = useMutation({
    mutationFn: () => post('/finanzas/parametros-fiscales', { codigo: sel!.codigo, nombre: sel!.nombre, baseCalculo: sel!.baseCalculo, tasa, vigenciaDesde: desde, observaciones: null }),
    onSuccess: () => { toast.success('Nueva vigencia registrada'); setSel(null); qc.invalidateQueries({ queryKey: ['parametros-fiscales'] }); },
    onError: (e) => toast.error(mensajeError(e)),
  });
  return (
    <Card>
      <CardHeader title="Parámetros fiscales de referencia" description="Tasas oficiales con vigencia. Son referencia: cada proyecto y escenario define sus propios porcentajes." />
      <table className="w-full text-[13px]">
        <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="px-4 py-2 font-medium">Parámetro</th><th className="px-2 text-right font-medium">Tasa</th><th className="px-2 font-medium">Base</th><th className="px-2 font-medium">Vigencia</th><th className="w-32" /></tr></thead>
        <tbody>
          {datos.map((p) => (
            <tr key={p.id} className={p.vigenciaHasta ? 'border-b text-muted-foreground' : 'border-b'}>
              <td className="px-4 py-2">{p.nombre}<p className="num text-xs text-muted-foreground">{p.codigo}</p></td>
              <td className="num px-2 text-right">{formatPorcentaje(p.tasa)}</td>
              <td className="px-2 text-xs">{p.baseCalculo}</td>
              <td className="px-2 text-xs">{fecha(p.vigenciaDesde)} → {p.vigenciaHasta ? fecha(p.vigenciaHasta) : 'vigente'}</td>
              <td className="px-4 text-right">{puede && !p.vigenciaHasta && <Button size="sm" onClick={() => { setSel(p); setTasa(p.tasa); }}>Nueva vigencia</Button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Dialog open={!!sel} onOpenChange={(o) => !o && setSel(null)}>
        <DialogContent title={`Nueva vigencia: ${sel?.nombre ?? ''}`} description="La vigencia actual se cierra el día anterior. El historial se conserva.">
          <div className="grid gap-3 px-5 py-5 sm:grid-cols-2">
            <Field label="Tasa (%)"><Input className="num" value={tasa} onChange={(e) => setTasa(e.target.value)} /></Field>
            <Field label="Vigente desde"><Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></Field>
          </div>
          <DialogFooter><Button onClick={() => setSel(null)}>Cancelar</Button><Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}>Registrar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export default function ConfiguracionFinanciera() {
  const qc = useQueryClient();
  const puede = usePermiso('finanzas.configuracion.administrar');
  const { data } = useQuery({ queryKey: ['config-fin', 'predeterminada'], queryFn: () => get<{ vigente: ConfiguracionFin; historial: ConfiguracionFin[] }>('/finanzas/configuracion') });
  const guardar = useMutation({
    mutationFn: (v: Record<string, unknown>) => post('/finanzas/configuracion', v),
    onSuccess: () => { toast.success('Nueva configuración predeterminada registrada (los análisis existentes no cambian)'); qc.invalidateQueries({ queryKey: ['config-fin'] }); },
  });
  return (
    <>
      <PageHeader migas={[{ label: 'Análisis financiero', href: '/finanzas' }, { label: 'Configuración' }]} title="Configuración financiera" description="Valores predeterminados para facilitar la carga. Cada proyecto puede sobrescribirlos y cada análisis guarda su propia copia." />
      <Tabs defaultValue="predeterminada">
        <TabsList className="mb-4">
          <TabsTrigger value="predeterminada">Predeterminada</TabsTrigger>
          <TabsTrigger value="polizas">Tipos de póliza</TabsTrigger>
          <TabsTrigger value="fiscales">Parámetros fiscales</TabsTrigger>
          <TabsTrigger value="historial">Historial</TabsTrigger>
        </TabsList>
        <TabsContent value="predeterminada">
          {!data ? <Skeleton className="h-96" /> : (
            <>
              {!puede && <Aviso tono="info" className="mb-4">Solo lectura: se requiere el permiso de administración de la configuración financiera.</Aviso>}
              <FormConfiguracion configuracion={data.vigente} soloLectura={!puede} onGuardar={(v) => guardar.mutate(v)} guardando={guardar.isPending} error={guardar.error} textoGuardar="Registrar nueva configuración" />
            </>
          )}
        </TabsContent>
        <TabsContent value="polizas"><TiposPoliza puede={puede} /></TabsContent>
        <TabsContent value="fiscales"><ParametrosFiscales puede={puede} /></TabsContent>
        <TabsContent value="historial">
          <Card>
            <CardHeader title="Historial de la configuración predeterminada" description="Cada cambio es una nueva vigencia; nunca se sobrescribe." />
            <table className="w-full text-[13px]">
              <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="px-4 py-2 font-medium">Vigente desde</th><th className="px-2 text-right font-medium">Adm. int.</th><th className="px-2 text-right font-medium">Adm. ext.</th><th className="px-2 text-right font-medium">Utilidad</th><th className="px-2 text-right font-medium">IVA</th><th className="px-2 text-right font-medium">Renta</th><th className="px-4 font-medium">Registrado por</th></tr></thead>
              <tbody>
                {data?.historial.map((c) => (
                  <tr key={c.id} className="border-b last:border-0">
                    <td className="px-4 py-2">{fecha(c.fechaVigencia, true)}</td>
                    <td className="num px-2 text-right">{formatPorcentaje(c.porcentajeAdminInterno)}</td>
                    <td className="num px-2 text-right">{formatPorcentaje(c.porcentajeAdminExterno)}</td>
                    <td className="num px-2 text-right">{c.porcentajeUtilidadDeseada ? formatPorcentaje(c.porcentajeUtilidadDeseada) : '—'}</td>
                    <td className="num px-2 text-right">{formatPorcentaje(c.tasaIva)}</td>
                    <td className="num px-2 text-right">{c.rentaAplica ? formatPorcentaje(c.tasaRenta) : 'no aplica'}</td>
                    <td className="px-4 text-xs">{c.creador ? `${c.creador.nombre} ${c.creador.apellido}` : 'Sistema (migración)'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>
      </Tabs>
    </>
  );
}
