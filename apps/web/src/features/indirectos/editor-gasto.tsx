'use client';
import { CondicionTributariaIndirecto, etiquetaIndirecto, formatMonto } from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Aviso } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { get, mensajeError, patch, post } from '@/lib/api';
import type { Categoria, Gasto, Politica, Recurso, VistaIndirectos } from './tipos';

const ei = etiquetaIndirecto;
const vacio = (v: string) => (v.trim() === '' ? undefined : v.trim());
const hoy = () => new Date().toISOString().slice(0, 10);

export const useCatalogoIndirectos = () => useQuery({ queryKey: ['indirectos-catalogo'], queryFn: () => get<Categoria[]>('/indirectos/catalogo'), staleTime: 60_000 });
export const useRecursosIndirectos = () => useQuery({ queryKey: ['indirectos-recursos'], queryFn: () => get<Recurso[]>('/indirectos/recursos?tipo=HUMANO'), staleTime: 60_000 });

interface FilaHoras {
  idRecurso: string;
  actividad: string;
  horas: string;
}

/**
 * Alta o edición de un gasto estimado (etapa de oferta) o alta de un gasto no previsto (etapa real).
 * El importe lo calcula SIEMPRE el servidor según el método del concepto; aquí solo se capturan los datos.
 */
export function EditorGasto({ vista, gasto, noPrevisto = false, onCerrar }: { vista: VistaIndirectos; gasto: Gasto | null; noPrevisto?: boolean; onCerrar: () => void }) {
  const qc = useQueryClient();
  const { data: catalogo } = useCatalogoIndirectos();
  const { data: recursos } = useRecursosIndirectos();
  const categorias = (catalogo ?? []).filter((c) => c.estado === 'ACTIVO' && vista.permisos.areas.includes(c.area));
  const [v, setV] = useState({
    idCategoria: gasto ? String(gasto.categoria.id) : '',
    idConcepto: gasto ? String(gasto.concepto.id) : '',
    descripcion: gasto?.descripcion ?? '',
    proveedor: gasto?.proveedor ?? '',
    responsable: gasto?.responsable ?? '',
    moneda: gasto?.moneda ?? 'PYG',
    condicionTributaria: gasto?.condicionTributaria ?? '',
    tasaIva: gasto?.tasaIva ?? '',
    porcentajeAcreditable: gasto?.porcentajeAcreditable ?? '',
    deducibleRenta: gasto?.deducibleRenta === undefined ? '' : String(gasto.deducibleRenta),
    cantidad: gasto?.estimado.cantidad ?? '',
    precioUnitario: gasto?.estimado.precioUnitario ?? '',
    monto: gasto?.estimado.monto ?? '',
    idPolitica: gasto?.distribucion?.politica ? String(gasto.distribucion.politica.id) : '',
    justificacion: gasto?.justificacion ?? '',
    observaciones: gasto?.observaciones ?? '',
    fecha: hoy(),
  });
  const [horas, setHoras] = useState<FilaHoras[]>(gasto?.horas.map((h) => ({ idRecurso: String(h.recurso.id), actividad: h.actividad, horas: h.horasEstimadas })) ?? []);
  const set = (k: keyof typeof v, x: string) => setV((p) => ({ ...p, [k]: x }));
  const categoria = categorias.find((c) => String(c.id) === v.idCategoria);
  const concepto = categoria?.conceptos.find((c) => String(c.id) === v.idConcepto && c.estado === 'ACTIVO');
  const metodo = concepto?.metodo;
  const { data: politicas } = useQuery({
    queryKey: ['indirectos-politicas', v.idConcepto],
    queryFn: () => get<Politica[]>(`/indirectos/politicas?idConcepto=${v.idConcepto}`),
    enabled: metodo === 'DISTRIBUCION',
  });
  const aprobadas = (politicas ?? []).filter((p) => p.estado === 'APROBADA');
  const recursosActivos = (recursos ?? []).filter((r) => r.estado === 'ACTIVO');

  const m = useMutation({
    mutationFn: () => {
      const datos: Record<string, unknown> = {
        idConcepto: Number(v.idConcepto),
        descripcion: v.descripcion,
        proveedor: vacio(v.proveedor),
        responsable: vacio(v.responsable),
        moneda: v.moneda,
        observaciones: vacio(v.observaciones),
        justificacion: vacio(v.justificacion),
        deducibleRenta: v.deducibleRenta === '' ? undefined : v.deducibleRenta === 'true',
      };
      if (metodo === 'HORAS') {
        datos.horas = horas.map((h) => ({ idRecurso: Number(h.idRecurso), actividad: h.actividad, horas: h.horas }));
      } else {
        datos.condicionTributaria = vacio(v.condicionTributaria);
        datos.tasaIva = vacio(v.tasaIva);
        datos.porcentajeAcreditable = vacio(v.porcentajeAcreditable);
        if (metodo === 'DIRECTO') {
          datos.cantidad = vacio(v.cantidad);
          datos.precioUnitario = vacio(v.precioUnitario);
          datos.monto = vacio(v.monto);
        } else {
          datos.idPolitica = v.idPolitica ? Number(v.idPolitica) : undefined;
          datos.monto = vacio(v.monto);
        }
      }
      if (noPrevisto) return post(`/proyectos/${vista.proyecto.id}/indirectos/no-previstos`, { ...datos, fecha: v.fecha });
      if (gasto) return patch(`/indirectos/gastos/${gasto.id}`, { ...datos, version: gasto.version });
      return post(`/proyectos/${vista.proyecto.id}/indirectos`, datos);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['indirectos', vista.proyecto.id] });
      toast.success(noPrevisto ? 'Gasto no previsto registrado' : gasto ? 'Estimación actualizada' : 'Gasto estimado agregado');
      onCerrar();
    },
    onError: (e) => toast.error(mensajeError(e)),
  });

  // Vista previa del costo de horas (solo con permiso para ver el costo laboral; el cálculo definitivo es del servidor)
  const previaHoras = useMemo(() => {
    if (!vista.permisos.verCostoLaboral || metodo !== 'HORAS') return null;
    let t = 0;
    for (const h of horas) {
      const r = recursosActivos.find((x) => String(x.id) === h.idRecurso);
      if (!r?.costoVigente) return null;
      t += Number(h.horas || 0) * Number(r.costoVigente.costoHora);
    }
    return t;
  }, [horas, recursosActivos, metodo, vista.permisos.verCostoLaboral]);

  const titulo = noPrevisto ? 'Gasto no previsto' : gasto ? `Editar estimación: ${gasto.descripcion}` : 'Nuevo gasto estimado';
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent
        lado
        title={titulo}
        description={noPrevisto ? 'Gasto real que no estaba en la estimación: su variación no se calcula como porcentaje y requiere justificación.' : 'El importe se calcula en el servidor según el método del concepto: horas × costo por hora, importe directo o la política de distribución vigente.'}
      >
        <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
          <Field label="Categoría" required>
            <Select value={v.idCategoria} disabled={!!gasto} onChange={(e) => setV((p) => ({ ...p, idCategoria: e.target.value, idConcepto: '' }))}>
              <option value="">Seleccione…</option>
              {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </Select>
          </Field>
          <Field label="Concepto" required hint={concepto ? ei(concepto.metodo) : undefined}>
            <Select value={v.idConcepto} disabled={!!gasto || !categoria} onChange={(e) => set('idConcepto', e.target.value)}>
              <option value="">Seleccione…</option>
              {categoria?.conceptos.filter((c) => c.estado === 'ACTIVO').map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}
            </Select>
          </Field>
          <Field label="Descripción" required className="sm:col-span-2"><Input value={v.descripcion} onChange={(e) => set('descripcion', e.target.value)} /></Field>
          <Field label="Proveedor"><Input value={v.proveedor} onChange={(e) => set('proveedor', e.target.value)} /></Field>
          <Field label="Responsable"><Input value={v.responsable} onChange={(e) => set('responsable', e.target.value)} /></Field>
          <Field label="Moneda">
            <Select value={v.moneda} onChange={(e) => set('moneda', e.target.value)}>
              <option value="PYG">Guaraníes (PYG)</option>
              <option value="USD">Dólares (USD)</option>
            </Select>
          </Field>
          {noPrevisto && <Field label="Fecha del gasto" required><Input type="date" value={v.fecha} onChange={(e) => set('fecha', e.target.value)} /></Field>}

          {metodo === 'HORAS' && (
            <div className="space-y-2 sm:col-span-2">
              <p className="text-xs font-medium text-foreground/80">Horas por recurso y actividad</p>
              {horas.map((h, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_90px_auto] items-end gap-2">
                  <Select aria-label="Recurso" value={h.idRecurso} onChange={(e) => setHoras((p) => p.map((x, j) => (j === i ? { ...x, idRecurso: e.target.value } : x)))}>
                    <option value="">Recurso…</option>
                    {recursosActivos.map((r) => <option key={r.id} value={r.id} disabled={!r.tieneCostoVigente}>{r.nombre}{r.puesto ? ` (${r.puesto})` : ''}{r.tieneCostoVigente ? '' : ' — sin costo vigente'}</option>)}
                  </Select>
                  <Input aria-label="Actividad" placeholder="Actividad" value={h.actividad} onChange={(e) => setHoras((p) => p.map((x, j) => (j === i ? { ...x, actividad: e.target.value } : x)))} />
                  <Input aria-label="Horas" className="num text-right" inputMode="decimal" placeholder="Horas" value={h.horas} onChange={(e) => setHoras((p) => p.map((x, j) => (j === i ? { ...x, horas: e.target.value } : x)))} />
                  <Button size="sm" variant="ghost" aria-label="Quitar línea" onClick={() => setHoras((p) => p.filter((_, j) => j !== i))}><Trash2 /></Button>
                </div>
              ))}
              <Button size="sm" onClick={() => setHoras((p) => [...p, { idRecurso: '', actividad: '', horas: '' }])}><Plus /> Agregar recurso</Button>
              {previaHoras !== null && horas.length > 0 && <p className="text-xs text-muted-foreground">Referencia: {formatMonto(previaHoras, 'PYG')} (horas × costo por hora vigente). Las horas internas no llevan IVA.</p>}
            </div>
          )}

          {metodo && metodo !== 'HORAS' && (
            <>
              <Field label="Condición tributaria" hint={`Predeterminada del concepto: ${ei(concepto?.condicionDefecto)}`}>
                <Select value={v.condicionTributaria} onChange={(e) => set('condicionTributaria', e.target.value)}>
                  <option value="">Predeterminada del concepto</option>
                  {CondicionTributariaIndirecto.map((c) => <option key={c} value={c}>{ei(c)}</option>)}
                </Select>
              </Field>
              <Field label="Tasa de IVA (%)" hint="Solo con IVA incluido, discriminado u otro">
                <Input className="num text-right" inputMode="decimal" value={v.tasaIva} onChange={(e) => set('tasaIva', e.target.value)} placeholder={concepto?.tasaIvaDefecto ?? ''} />
              </Field>
              <Field label="% del IVA acreditable" hint="Se aplica solo con el criterio «según componentes» del análisis">
                <Input className="num text-right" inputMode="decimal" value={v.porcentajeAcreditable} onChange={(e) => set('porcentajeAcreditable', e.target.value)} placeholder="100" />
              </Field>
              <Field label="Deducible para el impuesto a la renta" hint="Un gasto no deducible reduce la utilidad y se suma a la base imponible">
                <Select value={v.deducibleRenta} onChange={(e) => set('deducibleRenta', e.target.value)}>
                  <option value="">Predeterminado del concepto ({concepto?.deducibleRenta === false ? 'no' : 'sí'})</option>
                  <option value="true">Sí</option>
                  <option value="false">No</option>
                </Select>
              </Field>
            </>
          )}

          {metodo === 'DIRECTO' && (
            <>
              <Field label="Cantidad"><Input className="num text-right" inputMode="decimal" value={v.cantidad} onChange={(e) => set('cantidad', e.target.value)} /></Field>
              <Field label="Precio unitario"><Input className="num text-right" inputMode="decimal" value={v.precioUnitario} onChange={(e) => set('precioUnitario', e.target.value)} /></Field>
              <Field label="Importe" hint="Alternativa a cantidad × precio unitario" className="sm:col-span-2"><Input className="num text-right" inputMode="decimal" value={v.monto} onChange={(e) => set('monto', e.target.value)} /></Field>
            </>
          )}

          {metodo === 'DISTRIBUCION' && (
            <>
              <Field label="Política de distribución" className="sm:col-span-2" hint={aprobadas.length ? 'Sin selección se usa la política vigente' : 'No hay política aprobada: ingrese un importe manual con su justificación'}>
                <Select value={v.idPolitica} onChange={(e) => set('idPolitica', e.target.value)}>
                  <option value="">Vigente</option>
                  {aprobadas.map((p) => <option key={p.id} value={p.id}>v{p.version} · {ei(p.base)} · {p.descripcion}</option>)}
                </Select>
              </Field>
              {!aprobadas.length && <Field label="Importe manual" className="sm:col-span-2"><Input className="num text-right" inputMode="decimal" value={v.monto} onChange={(e) => set('monto', e.target.value)} /></Field>}
            </>
          )}

          <Field label="Justificación" required={noPrevisto} className="sm:col-span-2"><Textarea rows={2} value={v.justificacion} onChange={(e) => set('justificacion', e.target.value)} /></Field>
          <Field label="Observaciones" className="sm:col-span-2"><Textarea rows={2} value={v.observaciones} onChange={(e) => set('observaciones', e.target.value)} /></Field>
          {concepto && categoria?.cobertura !== 'NINGUNA' && (
            <Aviso tono="warning" className="sm:col-span-2">Esta categoría está marcada como {ei(categoria?.cobertura).toLowerCase()}: el gasto se registra pero no se suma al análisis para no duplicar el porcentaje de administración.</Aviso>
          )}
        </div>
        <DialogFooter>
          <Button onClick={onCerrar}>Cancelar</Button>
          <Button variant="primary" loading={m.isPending} disabled={!concepto || !v.descripcion.trim()} onClick={() => m.mutate()}>Guardar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Registro del gasto real de un gasto estimado o confirmado: el estimado no se modifica. */
export function RegistroReal({ vista, gasto, onCerrar }: { vista: VistaIndirectos; gasto: Gasto; onCerrar: () => void }) {
  const qc = useQueryClient();
  const r = gasto.real;
  const [v, setV] = useState({
    fecha: r?.fecha ?? hoy(),
    tipoCambio: r?.tipoCambio ?? '',
    cantidad: r?.cantidad ?? '',
    precioUnitario: r?.precioUnitario ?? '',
    monto: r?.monto ?? '',
    justificacion: gasto.justificacion ?? '',
    observaciones: gasto.observaciones ?? '',
    usarCostoVigente: true,
  });
  const [horas, setHoras] = useState(gasto.horas.map((h) => ({ idLinea: h.id, etiqueta: `${h.recurso.nombre} · ${h.actividad}`, estimadas: h.horasEstimadas, horas: h.horasReales ?? '' })));
  const set = (k: string, x: string | boolean) => setV((p) => ({ ...p, [k]: x }));
  const m = useMutation({
    mutationFn: () =>
      post(`/indirectos/gastos/${gasto.id}/real`, {
        version: gasto.version,
        fecha: v.fecha,
        tipoCambio: gasto.moneda === 'USD' ? vacio(v.tipoCambio) : undefined,
        ...(gasto.metodo === 'HORAS'
          ? { horas: horas.map((h) => ({ idLinea: h.idLinea, horas: h.horas || '0' })), usarCostoVigente: v.usarCostoVigente }
          : { cantidad: vacio(v.cantidad), precioUnitario: vacio(v.precioUnitario), monto: vacio(v.monto) }),
        justificacion: vacio(v.justificacion),
        observaciones: vacio(v.observaciones),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['indirectos', vista.proyecto.id] });
      toast.success('Gasto real registrado; la estimación original se conserva');
      onCerrar();
    },
    onError: (e) => toast.error(mensajeError(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent lado title={`Gasto real: ${gasto.descripcion}`} description={`Estimado: ${formatMonto(gasto.estimado.importe, gasto.moneda)}. El estimado no se sobrescribe; la desviación se calcula al guardar.`}>
        <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
          <Field label="Fecha" required><Input type="date" value={v.fecha} onChange={(e) => set('fecha', e.target.value)} /></Field>
          {gasto.moneda === 'USD' && <Field label="Tipo de cambio real" hint="Vacío: el de la estimación"><Input className="num text-right" inputMode="decimal" value={v.tipoCambio} onChange={(e) => set('tipoCambio', e.target.value)} /></Field>}
          {gasto.metodo === 'HORAS' ? (
            <div className="space-y-2 sm:col-span-2">
              {horas.map((h, i) => (
                <Field key={h.idLinea} label={`${h.etiqueta} (estimadas ${h.estimadas})`}>
                  <Input className="num text-right" inputMode="decimal" value={h.horas} onChange={(e) => setHoras((p) => p.map((x, j) => (j === i ? { ...x, horas: e.target.value } : x)))} />
                </Field>
              ))}
              <label className="flex items-center gap-2 text-[13px]">
                <input type="checkbox" checked={v.usarCostoVigente} onChange={(e) => set('usarCostoVigente', e.target.checked)} />
                Usar el costo por hora vigente a la fecha real (si no, se conserva el de la estimación)
              </label>
            </div>
          ) : (
            <>
              <Field label="Cantidad"><Input className="num text-right" inputMode="decimal" value={v.cantidad} onChange={(e) => set('cantidad', e.target.value)} /></Field>
              <Field label="Precio unitario"><Input className="num text-right" inputMode="decimal" value={v.precioUnitario} onChange={(e) => set('precioUnitario', e.target.value)} /></Field>
              <Field label="Importe real" className="sm:col-span-2" hint={`Condición tributaria: ${ei(gasto.condicionTributaria)}`}><Input className="num text-right" inputMode="decimal" value={v.monto} onChange={(e) => set('monto', e.target.value)} /></Field>
            </>
          )}
          <Field label="Justificación de la diferencia" className="sm:col-span-2"><Textarea rows={2} value={v.justificacion} onChange={(e) => set('justificacion', e.target.value)} /></Field>
          <Field label="Observaciones" className="sm:col-span-2"><Textarea rows={2} value={v.observaciones} onChange={(e) => set('observaciones', e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button onClick={onCerrar}>Cancelar</Button>
          <Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}>Registrar real</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Diálogo con un único campo de texto obligatorio (justificación, comentario de revisión, motivo). */
export function DialogoTexto({ titulo, descripcion, etiqueta, accion, onEnviar, onCerrar, peligro }: { titulo: string; descripcion?: string; etiqueta: string; accion: string; onEnviar: (t: string) => Promise<unknown>; onCerrar: () => void; peligro?: boolean }) {
  const [t, setT] = useState('');
  const m = useMutation({ mutationFn: () => onEnviar(t), onSuccess: onCerrar, onError: (e) => toast.error(mensajeError(e)) });
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent title={titulo} description={descripcion}>
        <div className="px-5 py-5">
          <Field label={etiqueta} required><Textarea autoFocus rows={3} value={t} onChange={(e) => setT(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button onClick={onCerrar}>Cancelar</Button>
          <Button variant={peligro ? 'destructive' : 'primary'} loading={m.isPending} disabled={!t.trim()} onClick={() => m.mutate()}>{accion}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
