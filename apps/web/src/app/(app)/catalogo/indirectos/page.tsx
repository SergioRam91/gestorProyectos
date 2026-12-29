'use client';
import { AreaIndirecto, BaseDistribucionIndirecto, CoberturaAdministracion, CondicionTributariaIndirecto, etiquetaIndirecto, formatMonto, formatPorcentaje, MetodoAsignacionIndirecto } from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, Skeleton } from '@/components/ui/card';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Aviso, Codigo, Monto, PageHeader } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlay';
import { VariacionTexto } from '@/features/indirectos/seccion-proyecto';
import { useCatalogoIndirectos, useRecursosIndirectos } from '@/features/indirectos/editor-gasto';
import type { Categoria, Concepto, Consolidado, FilaConsolidado, Politica, Recurso } from '@/features/indirectos/tipos';
import { get, mensajeError, patch, post, qs } from '@/lib/api';
import { usePermiso } from '@/lib/sesion';
import { fecha } from '@/lib/utils';

const ei = etiquetaIndirecto;
const vacio = (v: string) => (v.trim() === '' ? undefined : v.trim());

/** Formulario genérico de diálogo: guarda con la mutación dada e invalida las consultas del catálogo. */
function useGuardar(claves: string[][], onCerrar: () => void, ok: string) {
  const qc = useQueryClient();
  return (fn: () => Promise<unknown>) => ({
    mutationFn: fn,
    onSuccess: () => {
      claves.forEach((k) => qc.invalidateQueries({ queryKey: k }));
      toast.success(ok);
      onCerrar();
    },
    onError: (e: unknown) => toast.error(mensajeError(e)),
  });
}

// ----------------------------------------------------------------------------------------- categorías y conceptos
function EditorCategoria({ c, onCerrar }: { c: Categoria | null; onCerrar: () => void }) {
  const [v, setV] = useState({ codigo: c?.codigo ?? '', nombre: c?.nombre ?? '', area: c?.area ?? 'ADMINISTRACION', cobertura: c?.cobertura ?? 'NINGUNA', descripcion: c?.descripcion ?? '', estado: c?.estado ?? 'ACTIVO' });
  const set = (k: string, x: string) => setV((p) => ({ ...p, [k]: x }));
  const m = useMutation(useGuardar([['indirectos-catalogo']], onCerrar, 'Categoría guardada')(() => (c ? patch(`/indirectos/categorias/${c.id}`, { ...v, descripcion: vacio(v.descripcion) }) : post('/indirectos/categorias', { ...v, descripcion: vacio(v.descripcion) }))));
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent title={c ? `Categoría ${c.nombre}` : 'Nueva categoría'} description="La cobertura indica si el porcentaje de administración interna o externa ya cubre estos gastos: en ese caso se registran pero no se suman al análisis.">
        <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
          <Field label="Código" required><Input value={v.codigo} disabled={!!c} onChange={(e) => set('codigo', e.target.value)} /></Field>
          <Field label="Área"><Select value={v.area} disabled={!!c} onChange={(e) => set('area', e.target.value)}>{AreaIndirecto.map((a) => <option key={a} value={a}>{ei(a)}</option>)}</Select></Field>
          <Field label="Nombre" required className="sm:col-span-2"><Input value={v.nombre} onChange={(e) => set('nombre', e.target.value)} /></Field>
          <Field label="Cobertura por la administración"><Select value={v.cobertura} onChange={(e) => set('cobertura', e.target.value)}>{CoberturaAdministracion.map((a) => <option key={a} value={a}>{ei(a)}</option>)}</Select></Field>
          <Field label="Estado"><Select value={v.estado} onChange={(e) => set('estado', e.target.value)}><option value="ACTIVO">Activo</option><option value="INACTIVO">Inactivo</option></Select></Field>
          <Field label="Descripción" className="sm:col-span-2"><Textarea rows={2} value={v.descripcion} onChange={(e) => set('descripcion', e.target.value)} /></Field>
        </div>
        <DialogFooter><Button onClick={onCerrar}>Cancelar</Button><Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}>Guardar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditorConcepto({ idCategoria, c, onCerrar }: { idCategoria: number; c: Concepto | null; onCerrar: () => void }) {
  const [v, setV] = useState({ codigo: c?.codigo ?? '', nombre: c?.nombre ?? '', metodo: c?.metodo ?? 'DIRECTO', tipoGasto: c?.tipoGasto ?? 'ESPECIFICO', condicionDefecto: c?.condicionDefecto ?? 'IVA_INCLUIDO', tasaIvaDefecto: c?.tasaIvaDefecto ?? '', descripcion: c?.descripcion ?? '', estado: c?.estado ?? 'ACTIVO' });
  const set = (k: string, x: string) => setV((p) => ({ ...p, [k]: x }));
  const datos = () => ({ ...v, idCategoria, tasaIvaDefecto: vacio(v.tasaIvaDefecto), descripcion: vacio(v.descripcion) });
  const m = useMutation(useGuardar([['indirectos-catalogo']], onCerrar, 'Concepto guardado')(() => (c ? patch(`/indirectos/conceptos/${c.id}`, datos()) : post('/indirectos/conceptos', datos()))));
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent title={c ? `Concepto ${c.codigo}` : 'Nuevo concepto'}>
        <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
          <Field label="Código" required><Input value={v.codigo} disabled={!!c} onChange={(e) => set('codigo', e.target.value)} /></Field>
          <Field label="Método de asignación"><Select value={v.metodo} onChange={(e) => set('metodo', e.target.value)}>{MetodoAsignacionIndirecto.map((a) => <option key={a} value={a}>{ei(a)}</option>)}</Select></Field>
          <Field label="Nombre" required className="sm:col-span-2"><Input value={v.nombre} onChange={(e) => set('nombre', e.target.value)} /></Field>
          <Field label="Condición tributaria predeterminada"><Select value={v.condicionDefecto} onChange={(e) => set('condicionDefecto', e.target.value)}>{CondicionTributariaIndirecto.map((a) => <option key={a} value={a}>{ei(a)}</option>)}</Select></Field>
          <Field label="Tasa de IVA predeterminada (%)"><Input className="num text-right" inputMode="decimal" value={v.tasaIvaDefecto} onChange={(e) => set('tasaIvaDefecto', e.target.value)} /></Field>
          <Field label="Tipo de gasto"><Select value={v.tipoGasto} onChange={(e) => set('tipoGasto', e.target.value)}><option value="ESPECIFICO">Específico del proyecto</option><option value="GENERAL">General distribuido</option></Select></Field>
          <Field label="Estado"><Select value={v.estado} onChange={(e) => set('estado', e.target.value)}><option value="ACTIVO">Activo</option><option value="INACTIVO">Inactivo</option></Select></Field>
          <Field label="Descripción" className="sm:col-span-2"><Textarea rows={2} value={v.descripcion} onChange={(e) => set('descripcion', e.target.value)} /></Field>
        </div>
        <DialogFooter><Button onClick={onCerrar}>Cancelar</Button><Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}>Guardar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TabCategorias({ puedeConfigurar }: { puedeConfigurar: boolean }) {
  const { data } = useCatalogoIndirectos();
  const [cat, setCat] = useState<Categoria | null | undefined>(undefined);
  const [con, setCon] = useState<{ idCategoria: number; c: Concepto | null } | null>(null);
  if (!data) return <Skeleton className="h-48 w-full rounded-xl" />;
  return (
    <div className="space-y-4">
      {puedeConfigurar && <Button variant="primary" size="sm" onClick={() => setCat(null)}><Plus /> Nueva categoría</Button>}
      {data.map((c) => (
        <Card key={c.id}>
          <CardHeader
            title={<span className="inline-flex items-center gap-2"><Codigo>{c.codigo}</Codigo> {c.nombre} {c.estado !== 'ACTIVO' && <Badge tone="outline">Inactiva</Badge>} {c.cobertura !== 'NINGUNA' && <Badge tone="warning">{ei(c.cobertura)}</Badge>}</span>}
            description={`${ei(c.area)} · ${c.conceptos.length} conceptos`}
            actions={puedeConfigurar && <><Button size="sm" onClick={() => setCat(c)}>Editar</Button><Button size="sm" onClick={() => setCon({ idCategoria: c.id, c: null })}><Plus /> Concepto</Button></>}
          />
          <div className="divide-y">
            {c.conceptos.map((x) => (
              <div key={x.id} className="flex items-center gap-3 px-4 py-2 text-[13px]">
                <Codigo>{x.codigo}</Codigo>
                <span className="flex-1">{x.nombre}</span>
                <Badge tone="info">{ei(x.metodo)}</Badge>
                <span className="w-44 text-xs text-muted-foreground">{ei(x.condicionDefecto)}{x.tasaIvaDefecto && Number(x.tasaIvaDefecto) > 0 ? ` ${Number(x.tasaIvaDefecto)} %` : ''}</span>
                {x.estado !== 'ACTIVO' && <Badge tone="outline">Inactivo</Badge>}
                {puedeConfigurar && <Button size="sm" variant="ghost" onClick={() => setCon({ idCategoria: c.id, c: x })}>Editar</Button>}
              </div>
            ))}
          </div>
        </Card>
      ))}
      {cat !== undefined && <EditorCategoria c={cat} onCerrar={() => setCat(undefined)} />}
      {con && <EditorConcepto idCategoria={con.idCategoria} c={con.c} onCerrar={() => setCon(null)} />}
    </div>
  );
}

// ----------------------------------------------------------------------------------------- recursos
function EditorRecurso({ r, onCerrar }: { r: Recurso | null; onCerrar: () => void }) {
  const { data: deps } = useQuery({ queryKey: ['indirectos-departamentos'], queryFn: () => get<{ id: number; nombre: string }[]>('/indirectos/departamentos') });
  const [v, setV] = useState({ nombre: r?.nombre ?? '', puesto: r?.puesto ?? '', idDepartamento: r?.departamento ? String(r.departamento.id) : '', idComponente: r?.componente ? String(r.componente.id) : '', estado: r?.estado ?? 'ACTIVO' });
  const set = (k: string, x: string) => setV((p) => ({ ...p, [k]: x }));
  const datos = () => ({ nombre: v.nombre, puesto: vacio(v.puesto), idDepartamento: v.idDepartamento ? Number(v.idDepartamento) : null, idComponente: v.idComponente ? Number(v.idComponente) : null, estado: v.estado });
  const m = useMutation(useGuardar([['indirectos-recursos']], onCerrar, 'Recurso guardado')(() => (r ? patch(`/indirectos/recursos/${r.id}`, datos()) : post('/indirectos/recursos', datos()))));
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent title={r ? `Recurso ${r.nombre}` : 'Nuevo recurso interno'} description="Vincule el componente de mano de obra si el mismo recurso puede figurar como costo directo en las planillas: así se detecta la posible duplicación.">
        <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
          <Field label="Nombre" required className="sm:col-span-2"><Input value={v.nombre} onChange={(e) => set('nombre', e.target.value)} /></Field>
          <Field label="Puesto"><Input value={v.puesto} onChange={(e) => set('puesto', e.target.value)} /></Field>
          <Field label="Departamento"><Select value={v.idDepartamento} onChange={(e) => set('idDepartamento', e.target.value)}><option value="">—</option>{deps?.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}</Select></Field>
          <Field label="Id del componente de mano de obra" hint={r?.componente ? `${r.componente.codigoComponente} · ${r.componente.descripcion}` : 'Opcional: componente de tipo servicio'}><Input className="num" inputMode="numeric" value={v.idComponente} onChange={(e) => set('idComponente', e.target.value)} /></Field>
          <Field label="Estado"><Select value={v.estado} onChange={(e) => set('estado', e.target.value)}><option value="ACTIVO">Activo</option><option value="INACTIVO">Inactivo</option></Select></Field>
        </div>
        <DialogFooter><Button onClick={onCerrar}>Cancelar</Button><Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}>Guardar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditorCosto({ r, onCerrar }: { r: Recurso; onCerrar: () => void }) {
  const [v, setV] = useState({ vigenteDesde: new Date().toISOString().slice(0, 10), moneda: 'PYG', salario: '', cargas: '', otros: '', horasProductivas: '160', observaciones: '' });
  const set = (k: string, x: string) => setV((p) => ({ ...p, [k]: x }));
  const total = [v.salario, v.cargas, v.otros].reduce((t, x) => t + Number(x || 0), 0);
  const m = useMutation(
    useGuardar([['indirectos-recursos']], onCerrar, 'Costo laboral registrado: la vigencia anterior se cerró')(() =>
      post(`/indirectos/recursos/${r.id}/costos`, {
        vigenteDesde: v.vigenteDesde,
        moneda: v.moneda,
        costoLaboralMensual: String(total),
        horasProductivas: v.horasProductivas,
        desglose: [
          { concepto: 'Salario', importe: v.salario || '0' },
          { concepto: 'Cargas sociales y beneficios', importe: v.cargas || '0' },
          { concepto: 'Otros costos laborales', importe: v.otros || '0' },
        ].filter((x) => Number(x.importe) > 0),
        observaciones: vacio(v.observaciones),
      }),
    ),
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent title={`Costo laboral: ${r.nombre}`} description="Dato confidencial. Costo por hora = costo laboral mensual total ÷ horas productivas. Las estimaciones existentes conservan el costo por hora que usaron.">
        <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
          <Field label="Vigente desde" required><Input type="date" value={v.vigenteDesde} onChange={(e) => set('vigenteDesde', e.target.value)} /></Field>
          <Field label="Moneda"><Select value={v.moneda} onChange={(e) => set('moneda', e.target.value)}><option value="PYG">PYG</option><option value="USD">USD</option></Select></Field>
          <Field label="Salario"><Input className="num text-right" inputMode="decimal" value={v.salario} onChange={(e) => set('salario', e.target.value)} /></Field>
          <Field label="Cargas sociales y beneficios"><Input className="num text-right" inputMode="decimal" value={v.cargas} onChange={(e) => set('cargas', e.target.value)} /></Field>
          <Field label="Otros costos laborales"><Input className="num text-right" inputMode="decimal" value={v.otros} onChange={(e) => set('otros', e.target.value)} /></Field>
          <Field label="Horas productivas por mes" required><Input className="num text-right" inputMode="decimal" value={v.horasProductivas} onChange={(e) => set('horasProductivas', e.target.value)} /></Field>
          <p className="text-[13px] sm:col-span-2">Costo mensual {formatMonto(total, v.moneda)} · costo por hora {Number(v.horasProductivas) > 0 ? formatMonto(total / Number(v.horasProductivas), v.moneda) : '—'}</p>
          <Field label="Observaciones" className="sm:col-span-2"><Textarea rows={2} value={v.observaciones} onChange={(e) => set('observaciones', e.target.value)} /></Field>
        </div>
        <DialogFooter><Button onClick={onCerrar}>Cancelar</Button><Button variant="primary" loading={m.isPending} disabled={total <= 0} onClick={() => m.mutate()}>Registrar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TabRecursos({ puedeConfigurar, verCosto }: { puedeConfigurar: boolean; verCosto: boolean }) {
  const { data } = useRecursosIndirectos();
  const [ed, setEd] = useState<Recurso | null | undefined>(undefined);
  const [costo, setCosto] = useState<Recurso | null>(null);
  if (!data) return <Skeleton className="h-48 w-full rounded-xl" />;
  return (
    <Card>
      <CardHeader title="Recursos internos" description={verCosto ? 'Historial de costos laborales con vigencia: nunca se modifica, se registra una nueva vigencia.' : 'Sin permiso para ver el costo laboral: solo se muestra si hay costo vigente.'} actions={puedeConfigurar && <Button variant="primary" size="sm" onClick={() => setEd(null)}><Plus /> Nuevo recurso</Button>} />
      <div className="divide-y">
        {data.map((r) => (
          <div key={r.id} className="px-4 py-3 text-[13px]">
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex-1 font-medium">{r.nombre}{r.puesto && <span className="font-normal text-muted-foreground"> · {r.puesto}</span>}{r.departamento && <span className="font-normal text-muted-foreground"> · {r.departamento.nombre}</span>}</span>
              {r.componente && <Badge tone="info">MO {r.componente.codigoComponente}</Badge>}
              {r.estado !== 'ACTIVO' && <Badge tone="outline">Inactivo</Badge>}
              {r.costoVigente ? <span className="num">{formatMonto(r.costoVigente.costoHora, r.costoVigente.moneda)} / h</span> : <Badge tone={r.tieneCostoVigente ? 'success' : 'warning'}>{r.tieneCostoVigente ? 'Con costo vigente' : 'Sin costo vigente'}</Badge>}
              {puedeConfigurar && <Button size="sm" variant="ghost" onClick={() => setEd(r)}>Editar</Button>}
              {verCosto && <Button size="sm" onClick={() => setCosto(r)}>Nuevo costo</Button>}
            </div>
            {r.historialCostos && r.historialCostos.length > 0 && (
              <ul className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
                {r.historialCostos.map((c) => (
                  <li key={c.id}>{fecha(c.vigenteDesde)} → {c.vigenteHasta ? fecha(c.vigenteHasta) : 'vigente'}: {formatMonto(c.costoLaboralMensual, c.moneda)} / {c.horasProductivas} h = {formatMonto(c.costoHora, c.moneda)} por hora</li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      {ed !== undefined && <EditorRecurso r={ed} onCerrar={() => setEd(undefined)} />}
      {costo && <EditorCosto r={costo} onCerrar={() => setCosto(null)} />}
    </Card>
  );
}

// ----------------------------------------------------------------------------------------- políticas
function EditorPolitica({ onCerrar }: { onCerrar: () => void }) {
  const { data: cat } = useCatalogoIndirectos();
  const conceptos = (cat ?? []).flatMap((c) => c.conceptos.filter((x) => x.metodo === 'DISTRIBUCION' && x.estado === 'ACTIVO'));
  const [v, setV] = useState({ idConcepto: '', base: 'POOL_PERIODO', porcentaje: '', montoPool: '', volumenTotal: '', importe: '', moneda: 'PYG', vigenteDesde: new Date().toISOString().slice(0, 10), descripcion: '', documentoSustento: '' });
  const set = (k: string, x: string) => setV((p) => ({ ...p, [k]: x }));
  const usa = { porcentaje: ['POOL_PERIODO', 'COSTO_DIRECTO', 'COSTO_HORAS', 'PRECIO_VENTA_NETO'].includes(v.base), montoPool: ['POOL_PERIODO', 'VOLUMEN_PROYECTOS'].includes(v.base), volumenTotal: v.base === 'VOLUMEN_PROYECTOS', importe: v.base === 'IMPORTE_FIJO' };
  const m = useMutation(
    useGuardar([['indirectos-politicas']], onCerrar, 'Política creada en borrador')(() =>
      post('/indirectos/politicas', {
        idConcepto: Number(v.idConcepto),
        base: v.base,
        porcentaje: usa.porcentaje ? vacio(v.porcentaje) : undefined,
        montoPool: usa.montoPool ? vacio(v.montoPool) : undefined,
        volumenTotal: usa.volumenTotal ? vacio(v.volumenTotal) : undefined,
        importe: usa.importe ? vacio(v.importe) : undefined,
        moneda: v.moneda,
        vigenteDesde: v.vigenteDesde,
        descripcion: v.descripcion,
        documentoSustento: vacio(v.documentoSustento),
      }),
    ),
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent lado title="Nueva política de distribución" description="Cada concepto general tiene su propia base, porcentaje y vigencia documentada. Una política aprobada no se modifica: se versiona.">
        <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
          <Field label="Concepto" required className="sm:col-span-2"><Select value={v.idConcepto} onChange={(e) => set('idConcepto', e.target.value)}><option value="">Seleccione…</option>{conceptos.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}</Select></Field>
          <Field label="Base de distribución" className="sm:col-span-2"><Select value={v.base} onChange={(e) => set('base', e.target.value)}>{BaseDistribucionIndirecto.map((b) => <option key={b} value={b}>{ei(b)}</option>)}</Select></Field>
          {usa.porcentaje && <Field label="Porcentaje (%)" required><Input className="num text-right" inputMode="decimal" value={v.porcentaje} onChange={(e) => set('porcentaje', e.target.value)} /></Field>}
          {usa.montoPool && <Field label="Gasto general del período" required><Input className="num text-right" inputMode="decimal" value={v.montoPool} onChange={(e) => set('montoPool', e.target.value)} /></Field>}
          {usa.volumenTotal && <Field label="Volumen total de proyectos" required><Input className="num text-right" inputMode="decimal" value={v.volumenTotal} onChange={(e) => set('volumenTotal', e.target.value)} /></Field>}
          {usa.importe && <Field label="Importe fijo por proyecto" required><Input className="num text-right" inputMode="decimal" value={v.importe} onChange={(e) => set('importe', e.target.value)} /></Field>}
          <Field label="Moneda"><Select value={v.moneda} onChange={(e) => set('moneda', e.target.value)}><option value="PYG">PYG</option><option value="USD">USD</option></Select></Field>
          <Field label="Vigente desde" required><Input type="date" value={v.vigenteDesde} onChange={(e) => set('vigenteDesde', e.target.value)} /></Field>
          <Field label="Descripción de la política" required className="sm:col-span-2"><Textarea rows={3} value={v.descripcion} onChange={(e) => set('descripcion', e.target.value)} /></Field>
          <Field label="Documento de sustento" className="sm:col-span-2"><Input value={v.documentoSustento} onChange={(e) => set('documentoSustento', e.target.value)} placeholder="Ej. Acta de gerencia" /></Field>
        </div>
        <DialogFooter><Button onClick={onCerrar}>Cancelar</Button><Button variant="primary" loading={m.isPending} disabled={!v.idConcepto || !v.descripcion.trim()} onClick={() => m.mutate()}>Crear borrador</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TabPoliticas({ puedeConfigurar, puedeAprobar }: { puedeConfigurar: boolean; puedeAprobar: boolean }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['indirectos-politicas'], queryFn: () => get<Politica[]>('/indirectos/politicas') });
  const [nueva, setNueva] = useState(false);
  const aprobar = useMutation({
    mutationFn: (id: number) => post(`/indirectos/politicas/${id}/aprobar`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['indirectos-politicas'] });
      toast.success('Política aprobada; la versión anterior quedó reemplazada');
    },
    onError: (e) => toast.error(mensajeError(e)),
  });
  if (!data) return <Skeleton className="h-48 w-full rounded-xl" />;
  return (
    <Card>
      <CardHeader title="Políticas de distribución" description="No se aplica un único porcentaje a todo: cada concepto general tiene su propia política." actions={puedeConfigurar && <Button variant="primary" size="sm" onClick={() => setNueva(true)}><Plus /> Nueva política</Button>} />
      <div className="divide-y">
        {data.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-[13px]">
            <Codigo>{p.concepto?.codigo} v{p.version}</Codigo>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{p.concepto?.nombre} · {ei(p.base)}{p.porcentaje && ` ${formatPorcentaje(p.porcentaje)}`}{p.montoPool && ` de ${formatMonto(p.montoPool, p.moneda)}`}{p.importe && ` ${formatMonto(p.importe, p.moneda)}`}</span>
              <span className="block text-xs text-muted-foreground">{p.descripcion}{p.documentoSustento && ` · ${p.documentoSustento}`} · desde {fecha(p.vigenteDesde)}{p.vigenteHasta && ` hasta ${fecha(p.vigenteHasta)}`}</span>
            </span>
            <Badge tone={p.estado === 'APROBADA' ? 'success' : p.estado === 'BORRADOR' ? 'neutral' : 'outline'}>{ei(p.estado)}</Badge>
            {puedeAprobar && p.estado === 'BORRADOR' && <Button size="sm" loading={aprobar.isPending} onClick={() => aprobar.mutate(p.id)}><BadgeCheck /> Aprobar</Button>}
          </div>
        ))}
        {!data.length && <p className="px-4 py-3 text-[13px] text-muted-foreground">Sin políticas: los gastos distribuidos requerirán un importe manual justificado.</p>}
      </div>
      {nueva && <EditorPolitica onCerrar={() => setNueva(false)} />}
    </Card>
  );
}

// ----------------------------------------------------------------------------------------- consolidado
function TablaConsolidado({ titulo, filas }: { titulo: string; filas: FilaConsolidado[] }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader title={titulo} />
      <table className="w-full text-[13px]">
        <thead className="bg-subtle text-xs text-muted-foreground"><tr><th className="px-4 py-2 text-left font-medium">Grupo</th><th className="px-4 text-right font-medium">Estimado</th><th className="px-4 text-right font-medium">Real</th><th className="px-4 text-right font-medium">Variación</th></tr></thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.clave} className="border-t">
              <td className="px-4 py-2">{f.clave}</td>
              <td className="px-4 text-right"><Monto valor={f.estimado} moneda="PYG" /></td>
              <td className="px-4 text-right">{f.real !== null ? <Monto valor={f.real} moneda="PYG" /> : '—'}</td>
              <td className="px-4 text-right"><VariacionTexto d={f.desviacion} /></td>
            </tr>
          ))}
          {!filas.length && <tr><td colSpan={4} className="px-4 py-3 text-muted-foreground">Sin datos</td></tr>}
        </tbody>
      </table>
    </Card>
  );
}

function TabConsolidado() {
  const { data: cat } = useCatalogoIndirectos();
  const { data: deps } = useQuery({ queryKey: ['indirectos-departamentos'], queryFn: () => get<{ id: number; nombre: string }[]>('/indirectos/departamentos') });
  const { data: tipos } = useQuery({ queryKey: ['tipos-venta'], queryFn: () => get<{ id: number; nombre: string }[]>('/tipos-venta') });
  const [f, setF] = useState({ desde: '', hasta: '', idCategoria: '', idDepartamento: '', idTipoVenta: '' });
  const { data, error } = useQuery({ queryKey: ['indirectos-consolidado', f], queryFn: () => get<Consolidado>(`/indirectos/consolidado${qs(f)}`) });
  const set = (k: string, x: string) => setF((p) => ({ ...p, [k]: x }));
  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-5">
        <Field label="Desde (mes)"><Input type="month" value={f.desde} onChange={(e) => set('desde', e.target.value)} /></Field>
        <Field label="Hasta (mes)"><Input type="month" value={f.hasta} onChange={(e) => set('hasta', e.target.value)} /></Field>
        <Field label="Categoría"><Select value={f.idCategoria} onChange={(e) => set('idCategoria', e.target.value)}><option value="">Todas</option>{cat?.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</Select></Field>
        <Field label="Departamento"><Select value={f.idDepartamento} onChange={(e) => set('idDepartamento', e.target.value)}><option value="">Todos</option>{deps?.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}</Select></Field>
        <Field label="Tipo de proyecto"><Select value={f.idTipoVenta} onChange={(e) => set('idTipoVenta', e.target.value)}><option value="">Todos</option>{tipos?.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}</Select></Field>
      </div>
      {error && <Aviso tono="danger">{mensajeError(error)}</Aviso>}
      {data && (
        <>
          <p className="text-xs text-muted-foreground">{data.gastos} gasto(s), en guaraníes. Las categorías cubiertas por la administración no se suman.</p>
          {data.advertencias.map((a) => <Aviso key={a} tono="warning">{a}</Aviso>)}
          <div className="grid gap-4 xl:grid-cols-2">
            <TablaConsolidado titulo="Por categoría" filas={data.porCategoria} />
            <TablaConsolidado titulo="Por período" filas={data.porPeriodo} />
            <TablaConsolidado titulo="Por departamento (costo de horas)" filas={data.porDepartamento} />
            <TablaConsolidado titulo="Por tipo de proyecto" filas={data.porTipoProyecto} />
          </div>
          <TablaConsolidado titulo="Por proyecto" filas={data.porProyecto} />
        </>
      )}
    </div>
  );
}

export default function CatalogoIndirectos() {
  const configurar = usePermiso('indirectos.configurar');
  const aprobar = usePermiso('indirectos.politica.aprobar');
  const verCosto = usePermiso('indirectos.costo_laboral.ver');
  const reporte = usePermiso('indirectos.reporte.ver');
  return (
    <>
      <PageHeader migas={[{ label: 'Catálogo' }, { label: 'Gastos indirectos' }]} title="Gastos indirectos" />
      <Tabs defaultValue="categorias">
        <TabsList className="mb-5">
          <TabsTrigger value="categorias">Categorías y conceptos</TabsTrigger>
          <TabsTrigger value="recursos">Recursos internos</TabsTrigger>
          <TabsTrigger value="politicas">Políticas de distribución</TabsTrigger>
          {reporte && <TabsTrigger value="consolidado">Consolidado</TabsTrigger>}
        </TabsList>
        <TabsContent value="categorias"><TabCategorias puedeConfigurar={configurar} /></TabsContent>
        <TabsContent value="recursos"><TabRecursos puedeConfigurar={configurar} verCosto={verCosto} /></TabsContent>
        <TabsContent value="politicas"><TabPoliticas puedeConfigurar={configurar} puedeAprobar={aprobar} /></TabsContent>
        {reporte && <TabsContent value="consolidado"><TabConsolidado /></TabsContent>}
      </Tabs>
    </>
  );
}
