'use client';
/**
 * Catálogo centralizado de recursos (humanos, operativos, técnicos y materiales). Lo usan la página Catálogo › Recursos
 * y la pestaña de recursos del catálogo de gastos indirectos (filtrada a humanos): una sola interfaz y un solo catálogo.
 * Los costos son de solo inserción: cada cambio registra una nueva vigencia.
 */
import { CondicionIva, etiqueta, formatMonto, RubroCosto, TipoRecurso } from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, Skeleton } from '@/components/ui/card';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Aviso, Codigo, Vacio } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { useMaestro } from '@/features/opciones';
import { get, mensajeError, patch, post, qs } from '@/lib/api';
import { fecha } from '@/lib/utils';

export interface CostoRecursoCat {
  id?: number;
  vigenteDesde?: string;
  vigenteHasta?: string | null;
  moneda: string;
  costoUnitario: string;
  costoHora?: string;
  costoLaboralMensual?: string | null;
  horasProductivas?: string | null;
  observaciones?: string | null;
  origen: 'RECURSO' | 'COMPONENTE';
}

export interface RecursoCat {
  id: number;
  codigo: string;
  nombre: string;
  tipo: TipoRecurso;
  puesto: string | null;
  estado: string;
  revisionPendiente: boolean;
  rubroCosto: string;
  condicionIva: string;
  tasaIva: string;
  observaciones: string | null;
  unidadMedida: { id: number; nombre: string; abreviatura: string } | null;
  departamento: { id: number; nombre: string } | null;
  componente: { id: number; codigoComponente: string; descripcion: string; tipoComponente: string } | null;
  serviciosQueLoUsan: number;
  tieneCostoVigente: boolean;
  costoDelComponente: boolean;
  costoVigente: CostoRecursoCat | null;
  historialCostos: CostoRecursoCat[] | null;
}

const vacio = (v: string) => (v.trim() === '' ? undefined : v.trim());
const unidadDe = (r: RecursoCat) => r.unidadMedida?.abreviatura ?? (r.tipo === 'HUMANO' ? 'h' : 'u');

/** Recursos del catálogo (filtro opcional por tipo). `base` = /recursos o /indirectos/recursos (mismo servicio). */
export function useRecursos(f: { tipo?: TipoRecurso; todos?: boolean } = {}, base = '/recursos') {
  return useQuery({ queryKey: ['recursos', base, f.tipo ?? '', !!f.todos], queryFn: () => get<RecursoCat[]>(`${base}${qs({ tipo: f.tipo, todos: f.todos ? 'true' : undefined })}`), staleTime: 30_000 });
}

function useInvalidar() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['recursos'] });
    qc.invalidateQueries({ queryKey: ['indirectos-recursos'] });
  };
}

function EditorRecurso({ r, base, tipoFijo, onCerrar }: { r: RecursoCat | null; base: string; tipoFijo?: TipoRecurso; onCerrar: () => void }) {
  const invalidar = useInvalidar();
  const unidades = useMaestro<{ id: number; nombre: string; abreviatura: string }>('unidades').data;
  const { data: deps } = useQuery({ queryKey: ['indirectos-departamentos'], queryFn: () => get<{ id: number; nombre: string }[]>('/indirectos/departamentos'), retry: false });
  const [v, setV] = useState({
    codigo: r?.codigo ?? '',
    tipo: (r?.tipo ?? tipoFijo ?? 'HUMANO') as TipoRecurso,
    nombre: r?.nombre ?? '',
    idUnidadMedida: r?.unidadMedida ? String(r.unidadMedida.id) : '',
    rubroCosto: r?.rubroCosto ?? '',
    condicionIva: r?.condicionIva ?? '',
    tasaIva: r?.tasaIva ?? '',
    puesto: r?.puesto ?? '',
    idDepartamento: r?.departamento ? String(r.departamento.id) : '',
    idComponente: r?.componente ? String(r.componente.id) : '',
    observaciones: r?.observaciones ?? '',
    estado: r?.estado ?? 'ACTIVO',
  });
  const set = (k: string, x: string) => setV((p) => ({ ...p, [k]: x }));
  const datos = () => ({
    ...(r ? {} : { codigo: vacio(v.codigo.toUpperCase()), tipo: v.tipo }),
    ...(r && r.tipo !== v.tipo ? { tipo: v.tipo } : {}),
    nombre: v.nombre,
    idUnidadMedida: v.idUnidadMedida ? Number(v.idUnidadMedida) : null,
    rubroCosto: v.rubroCosto || undefined,
    condicionIva: v.condicionIva || undefined,
    tasaIva: v.condicionIva === 'GRAVADO' ? vacio(v.tasaIva) : v.condicionIva ? '0' : undefined,
    puesto: vacio(v.puesto) ?? null,
    idDepartamento: v.idDepartamento ? Number(v.idDepartamento) : null,
    idComponente: v.idComponente ? Number(v.idComponente) : null,
    observaciones: vacio(v.observaciones) ?? null,
    estado: v.estado,
  });
  const m = useMutation({
    mutationFn: () => (r ? patch(`${base}/${r.id}`, datos()) : post(base, datos())),
    onSuccess: () => {
      invalidar();
      toast.success('Recurso guardado');
      onCerrar();
    },
    onError: (e) => toast.error(mensajeError(e)),
  });
  const humano = v.tipo === 'HUMANO';
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent
        title={r ? `Recurso ${r.codigo}` : 'Nuevo recurso'}
        description={humano ? 'Recurso humano: su costo por hora se obtiene del costo laboral mensual ÷ horas productivas (dato confidencial).' : 'Costo unitario por su unidad, con vigencia. Un material puede referenciar un componente del catálogo: toma su costo sin duplicarlo.'}
        className="max-w-2xl"
      >
        <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
          <Field label="Tipo de recurso">
            <Select value={v.tipo} disabled={!!tipoFijo} onChange={(e) => set('tipo', e.target.value)}>
              {TipoRecurso.map((t) => <option key={t} value={t}>{etiqueta(t)}</option>)}
            </Select>
          </Field>
          <Field label="Código" hint={r ? undefined : 'Vacío: se asigna automáticamente'}><Input value={v.codigo} disabled={!!r} onChange={(e) => set('codigo', e.target.value.toUpperCase())} /></Field>
          <Field label="Nombre" required className="sm:col-span-2"><Input value={v.nombre} onChange={(e) => set('nombre', e.target.value)} /></Field>
          <Field label="Unidad de costo" hint={humano ? 'Predeterminada: hora' : 'Predeterminada: unidad'}>
            <Select value={v.idUnidadMedida} onChange={(e) => set('idUnidadMedida', e.target.value)}>
              <option value="">Predeterminada</option>
              {unidades?.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
            </Select>
          </Field>
          <Field label="Rubro de costo">
            <Select value={v.rubroCosto} onChange={(e) => set('rubroCosto', e.target.value)}>
              <option value="">Según el tipo</option>
              {RubroCosto.map((x) => <option key={x} value={x}>{etiqueta(x)}</option>)}
            </Select>
          </Field>
          <Field label="Condición de IVA de la compra" hint="Se usa en la planilla para el IVA contenido del costo">
            <Select value={v.condicionIva} onChange={(e) => set('condicionIva', e.target.value)}>
              <option value="">{humano ? 'No gravado (predeterminado)' : 'Gravado 10 % (predeterminado)'}</option>
              {CondicionIva.map((x) => <option key={x} value={x}>{etiqueta(x)}</option>)}
            </Select>
          </Field>
          {v.condicionIva === 'GRAVADO' && <Field label="Tasa de IVA %"><Input className="num text-right" inputMode="decimal" value={v.tasaIva} onChange={(e) => set('tasaIva', e.target.value)} /></Field>}
          {humano && <Field label="Puesto"><Input value={v.puesto} onChange={(e) => set('puesto', e.target.value)} /></Field>}
          {humano && deps && (
            <Field label="Departamento">
              <Select value={v.idDepartamento} onChange={(e) => set('idDepartamento', e.target.value)}><option value="">—</option>{deps.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}</Select>
            </Field>
          )}
          <Field
            label={humano ? 'Id del componente de mano de obra' : 'Id del componente de referencia'}
            hint={r?.componente ? `${r.componente.codigoComponente} · ${r.componente.descripcion}` : humano ? 'Opcional: servicio de mano de obra (controla la duplicación)' : v.tipo === 'MATERIAL' ? 'Opcional: bien del catálogo cuyo costo se usa' : 'Opcional'}
          >
            <Input className="num" inputMode="numeric" value={v.idComponente} onChange={(e) => set('idComponente', e.target.value)} />
          </Field>
          <Field label="Estado"><Select value={v.estado} onChange={(e) => set('estado', e.target.value)}><option value="ACTIVO">Activo</option><option value="INACTIVO">Inactivo</option></Select></Field>
          <Field label="Observaciones" className="sm:col-span-2"><Textarea rows={2} value={v.observaciones} onChange={(e) => set('observaciones', e.target.value)} /></Field>
          {r?.revisionPendiente && <Aviso tono="warning" className="sm:col-span-2">Recurso creado por la migración a partir de un componente usado como recurso. Revise el tipo, la unidad y el costo; al guardar se marca como revisado.</Aviso>}
        </div>
        <DialogFooter><Button onClick={onCerrar}>Cancelar</Button><Button variant="primary" loading={m.isPending} disabled={!v.nombre.trim()} onClick={() => m.mutate()}>Guardar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditorCosto({ r, base, onCerrar }: { r: RecursoCat; base: string; onCerrar: () => void }) {
  const invalidar = useInvalidar();
  const humano = r.tipo === 'HUMANO';
  const [v, setV] = useState({ vigenteDesde: new Date().toISOString().slice(0, 10), moneda: r.costoVigente?.moneda ?? 'PYG', salario: '', cargas: '', otros: '', horasProductivas: '160', costoUnitario: '', observaciones: '' });
  const set = (k: string, x: string) => setV((p) => ({ ...p, [k]: x }));
  const total = [v.salario, v.cargas, v.otros].reduce((t, x) => t + Number(x || 0), 0);
  const m = useMutation({
    mutationFn: () =>
      post(`${base}/${r.id}/costos`, {
        vigenteDesde: v.vigenteDesde,
        moneda: v.moneda,
        ...(humano
          ? {
              costoLaboralMensual: String(total),
              horasProductivas: v.horasProductivas,
              desglose: [
                { concepto: 'Salario', importe: v.salario || '0' },
                { concepto: 'Cargas sociales y beneficios', importe: v.cargas || '0' },
                { concepto: 'Otros costos laborales', importe: v.otros || '0' },
              ].filter((x) => Number(x.importe) > 0),
            }
          : { costoUnitario: v.costoUnitario }),
        observaciones: vacio(v.observaciones),
      }),
    onSuccess: (res) => {
      invalidar();
      const n = (res as { propagacion?: { servicios?: number }[] })?.propagacion?.reduce((t, x) => t + (x?.servicios ?? 0), 0);
      toast.success(`Costo registrado: la vigencia anterior se cerró${n ? ` · ${n} servicio(s) recalculado(s)` : ''}`);
      onCerrar();
    },
    onError: (e) => toast.error(mensajeError(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent
        title={`${humano ? 'Costo laboral' : 'Costo unitario'}: ${r.nombre}`}
        description={humano ? 'Dato confidencial. Costo por hora = costo laboral mensual total ÷ horas productivas. Las planillas y estimaciones existentes conservan el costo que usaron.' : `Costo por ${r.unidadMedida?.nombre.toLowerCase() ?? 'unidad'}. Las planillas existentes conservan el costo que usaron; los servicios que usan el recurso se recalculan.`}
      >
        <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
          <Field label="Vigente desde" required><Input type="date" value={v.vigenteDesde} onChange={(e) => set('vigenteDesde', e.target.value)} /></Field>
          <Field label="Moneda"><Select value={v.moneda} onChange={(e) => set('moneda', e.target.value)}><option value="PYG">PYG</option><option value="USD">USD</option></Select></Field>
          {humano ? (
            <>
              <Field label="Salario"><Input className="num text-right" inputMode="decimal" value={v.salario} onChange={(e) => set('salario', e.target.value)} /></Field>
              <Field label="Cargas sociales y beneficios"><Input className="num text-right" inputMode="decimal" value={v.cargas} onChange={(e) => set('cargas', e.target.value)} /></Field>
              <Field label="Otros costos laborales"><Input className="num text-right" inputMode="decimal" value={v.otros} onChange={(e) => set('otros', e.target.value)} /></Field>
              <Field label="Horas productivas por mes" required><Input className="num text-right" inputMode="decimal" value={v.horasProductivas} onChange={(e) => set('horasProductivas', e.target.value)} /></Field>
              <p className="text-[13px] sm:col-span-2">Costo mensual {formatMonto(total, v.moneda)} · costo por hora {Number(v.horasProductivas) > 0 ? formatMonto(total / Number(v.horasProductivas), v.moneda) : '—'}</p>
            </>
          ) : (
            <Field label={`Costo por ${unidadDe(r)}`} required><Input className="num text-right" inputMode="decimal" value={v.costoUnitario} onChange={(e) => set('costoUnitario', e.target.value)} /></Field>
          )}
          <Field label="Observaciones" className="sm:col-span-2"><Textarea rows={2} value={v.observaciones} onChange={(e) => set('observaciones', e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button onClick={onCerrar}>Cancelar</Button>
          <Button variant="primary" loading={m.isPending} disabled={humano ? total <= 0 || !(Number(v.horasProductivas) > 0) : !(Number(v.costoUnitario) > 0)} onClick={() => m.mutate()}>Registrar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CostoVigente({ r }: { r: RecursoCat }) {
  if (r.costoVigente) {
    return (
      <span className="num whitespace-nowrap">
        {formatMonto(r.costoVigente.costoUnitario, r.costoVigente.moneda)} / {unidadDe(r)}
        {r.costoVigente.origen === 'COMPONENTE' && <span className="ml-1 text-xs text-muted-foreground">(del componente)</span>}
      </span>
    );
  }
  return <Badge tone={r.tieneCostoVigente ? 'success' : 'warning'}>{r.tieneCostoVigente ? 'Con costo vigente' : 'Sin costo vigente'}</Badge>;
}

/**
 * Lista del catálogo de recursos con alta, edición y registro de costos.
 * - `tipoFijo`: limita a un tipo (p. ej. HUMANO en gastos indirectos).
 * - `puedeAdministrar`: alta/edición y costos no laborales; `verCostoLaboral`: costo de los recursos humanos.
 */
export function CatalogoRecursos({ base = '/recursos', tipoFijo, puedeAdministrar, verCostoLaboral }: { base?: string; tipoFijo?: TipoRecurso; puedeAdministrar: boolean; verCostoLaboral: boolean }) {
  const [tipo, setTipo] = useState<TipoRecurso | ''>(tipoFijo ?? '');
  const [q, setQ] = useState('');
  const { data } = useRecursos({ tipo: tipo || undefined, todos: true }, base);
  const [ed, setEd] = useState<RecursoCat | null | undefined>(undefined);
  const [costo, setCosto] = useState<RecursoCat | null>(null);
  const lista = (data ?? []).filter((r) => !q || `${r.codigo} ${r.nombre}`.toLowerCase().includes(q.toLowerCase()));
  const pendientes = (data ?? []).filter((r) => r.revisionPendiente).length;
  const puedeCosto = (r: RecursoCat) => (r.tipo === 'HUMANO' ? verCostoLaboral : puedeAdministrar && !(r.tipo === 'MATERIAL' && r.componente));
  return (
    <Card>
      <CardHeader
        title={tipoFijo === 'HUMANO' ? 'Recursos humanos' : 'Recursos'}
        description={
          tipoFijo === 'HUMANO'
            ? 'Catálogo único de recursos (también en Catálogo › Recursos). Historial de costos laborales con vigencia: nunca se modifica, se registra una nueva vigencia.'
            : 'Recursos que componen los servicios y las líneas de recurso de las planillas. Los costos tienen vigencia: un cambio no altera planillas existentes.'
        }
        actions={puedeAdministrar && <Button variant="primary" size="sm" onClick={() => setEd(null)}><Plus /> Nuevo recurso</Button>}
      />
      <div className="flex flex-wrap gap-2 border-b px-4 py-3">
        <div className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por código o nombre" className="pl-8" aria-label="Buscar recurso" />
        </div>
        {!tipoFijo && (
          <Select value={tipo} onChange={(e) => setTipo(e.target.value as TipoRecurso | '')} className="w-56" aria-label="Tipo de recurso">
            <option value="">Todos los tipos</option>
            {TipoRecurso.map((t) => <option key={t} value={t}>{etiqueta(t)}</option>)}
          </Select>
        )}
      </div>
      {pendientes > 0 && (
        <Aviso tono="warning" icono={AlertTriangle} className="m-4">
          {pendientes} recurso(s) creados por la migración a partir de componentes usados como recursos: revise tipo, unidad y costo.
        </Aviso>
      )}
      {!data ? (
        <Skeleton className="m-4 h-40" />
      ) : lista.length ? (
        <div className="divide-y">
          {lista.map((r) => (
            <div key={r.id} className="px-4 py-3 text-[13px]" data-recurso={r.codigo}>
              <div className="flex flex-wrap items-center gap-3">
                <span className="flex-1 font-medium">
                  <Codigo className="mr-2 text-foreground">{r.codigo}</Codigo>
                  {r.nombre}
                  {r.puesto && <span className="font-normal text-muted-foreground"> · {r.puesto}</span>}
                  {r.departamento && <span className="font-normal text-muted-foreground"> · {r.departamento.nombre}</span>}
                </span>
                {!tipoFijo && <Badge tone={r.tipo === 'HUMANO' ? 'primary' : 'neutral'}>{etiqueta(r.tipo)}</Badge>}
                {r.componente && (
                  <Link href={`/catalogo/componentes/${r.componente.id}`}>
                    <Badge tone="info">{r.tipo === 'HUMANO' ? 'MO' : 'Ref.'} {r.componente.codigoComponente}</Badge>
                  </Link>
                )}
                {r.serviciosQueLoUsan > 0 && <span className="text-xs text-muted-foreground">en {r.serviciosQueLoUsan} servicio(s)</span>}
                {r.revisionPendiente && <Badge tone="warning">Revisión pendiente</Badge>}
                {r.estado !== 'ACTIVO' && <Badge tone="outline">Inactivo</Badge>}
                <CostoVigente r={r} />
                {puedeAdministrar && <Button size="sm" variant="ghost" onClick={() => setEd(r)}>Editar</Button>}
                {puedeCosto(r) && <Button size="sm" onClick={() => setCosto(r)}>Nuevo costo</Button>}
              </div>
              {r.historialCostos && r.historialCostos.length > 0 && (
                <ul className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
                  {r.historialCostos.map((c) => (
                    <li key={c.id}>
                      {fecha(c.vigenteDesde!)} → {c.vigenteHasta ? fecha(c.vigenteHasta) : 'vigente'}:{' '}
                      {c.costoLaboralMensual ? `${formatMonto(c.costoLaboralMensual, c.moneda)} / ${c.horasProductivas} h = ` : ''}
                      {formatMonto(c.costoUnitario, c.moneda)} por {unidadDe(r)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      ) : (
        <Vacio titulo="Sin recursos" descripcion="Registre horas de ingeniería, técnicos, viáticos, transporte, herramientas o materiales." />
      )}
      {ed !== undefined && <EditorRecurso r={ed} base={base} tipoFijo={tipoFijo} onCerrar={() => setEd(undefined)} />}
      {costo && <EditorCosto r={costo} base={base} onCerrar={() => setCosto(null)} />}
    </Card>
  );
}

/** Selector de recursos activos del catálogo (para servicios y planillas). */
export function SelectorRecurso({ excluir = [], onElegir }: { excluir?: number[]; onElegir: (r: RecursoCat) => void }) {
  const [tipo, setTipo] = useState<TipoRecurso | ''>('');
  const [q, setQ] = useState('');
  const { data } = useRecursos({ tipo: tipo || undefined });
  const lista = (data ?? []).filter((r) => !excluir.includes(r.id) && (!q || `${r.codigo} ${r.nombre}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex flex-wrap gap-2 border-b px-5 py-3">
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar recurso" className="min-w-52 flex-1" aria-label="Buscar recurso" />
        <Select value={tipo} onChange={(e) => setTipo(e.target.value as TipoRecurso | '')} className="w-52" aria-label="Tipo de recurso">
          <option value="">Todos los tipos</option>
          {TipoRecurso.map((t) => <option key={t} value={t}>{etiqueta(t)}</option>)}
        </Select>
      </div>
      <div className="max-h-96 divide-y overflow-y-auto">
        {lista.map((r) => (
          <button key={r.id} type="button" className="flex w-full items-center gap-3 px-5 py-2.5 text-left text-[13px] hover:bg-subtle disabled:opacity-50" disabled={!r.tieneCostoVigente} onClick={() => onElegir(r)}>
            <Codigo className="text-foreground">{r.codigo}</Codigo>
            <span className="flex-1">{r.nombre}</span>
            <Badge>{etiqueta(r.tipo)}</Badge>
            {r.costoVigente ? <span className="num text-muted-foreground">{formatMonto(r.costoVigente.costoUnitario, r.costoVigente.moneda)} / {unidadDe(r)}</span> : <Badge tone={r.tieneCostoVigente ? 'success' : 'warning'}>{r.tieneCostoVigente ? 'Costo vigente' : 'Sin costo vigente'}</Badge>}
          </button>
        ))}
        {data && !lista.length && <Vacio titulo="Sin resultados" descripcion="Registre el recurso en Catálogo › Recursos." />}
      </div>
    </div>
  );
}
