'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { etiqueta, formatMonto, precioDistribuidorSchema } from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Boxes, History, MoreHorizontal, Pencil, Plus, Power, Save, Trash2, Truck, Wrench } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { use, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Badge, EstadoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, DataList, Skeleton } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/input';
import { Aviso, Codigo, Monto, PageHeader, Vacio, Confirmar } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter, Menu, MenuContent, MenuItem, MenuTrigger, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlay';
import { BuscadorComponentes } from '@/features/catalogo/buscador';
import { FormComponente } from '@/features/catalogo/form-componente';
import { TrazabilidadComponente } from '@/features/catalogo/trazabilidad';
import { useMaestro } from '@/features/opciones';
import { get, patch, put } from '@/lib/api';
import { usePermiso } from '@/lib/sesion';
import type { Componente, Precio } from '@/lib/tipos';
import { aFechaInput, fecha, hoyLocal } from '@/lib/utils';

type PrecioForm = z.input<typeof precioDistribuidorSchema>;

function DialogoPrecio({ c, precio, abierto, onAbierto }: { c: Componente; precio?: Precio | null; abierto: boolean; onAbierto: (v: boolean) => void }) {
  const qc = useQueryClient();
  const dists = useMaestro<{ id: number; razonSocial: string; estado: string }>('distribuidores').data;
  const f = useForm<PrecioForm>({
    resolver: zodResolver(precioDistribuidorSchema),
    values: {
      idDistribuidor: precio?.idDistribuidor ?? (undefined as unknown as number),
      codigoProveedor: precio?.codigoProveedor ?? '',
      costoAdquisicion: precio?.costoAdquisicion ?? '',
      moneda: precio?.moneda ?? 'USD',
      vigenteDesde: aFechaInput(precio?.vigenteDesde) || hoyLocal(),
      vigenteHasta: aFechaInput(precio?.vigenteHasta),
      observaciones: '',
      estado: (precio?.estado as 'ACTIVO') ?? 'ACTIVO',
    },
  });
  const m = useMutation({
    mutationFn: (d: PrecioForm) => put(`/componentes/${c.id}/precios`, d),
    onSuccess: () => {
      toast.success('Precio registrado', { description: 'El cambio quedó en el historial de precios.' });
      qc.invalidateQueries({ queryKey: ['componente', c.id] });
      qc.invalidateQueries({ queryKey: ['historial-precios', c.id] });
      onAbierto(false);
    },
  });
  const e = f.formState.errors;
  return (
    <Dialog open={abierto} onOpenChange={onAbierto}>
      <DialogContent title={precio ? 'Actualizar precio' : 'Agregar precio de distribuidor'} description={`${c.codigoComponente} · ${c.descripcion}`}>
        <form id="form-precio" onSubmit={f.handleSubmit((d) => m.mutate(d))} className="space-y-4 px-5 py-5">
          <Field label="Distribuidor" required error={e.idDistribuidor?.message}>
            <Select disabled={!!precio} {...f.register('idDistribuidor', { valueAsNumber: true })}>
              <option value="">Seleccione…</option>
              {dists?.filter((d) => d.estado === 'ACTIVO').map((d) => <option key={d.id} value={d.id}>{d.razonSocial}</option>)}
            </Select>
          </Field>
          <div className="grid grid-cols-[1fr_100px] gap-3">
            <Field label="Costo de adquisición" required error={e.costoAdquisicion?.message}>
              <Input inputMode="decimal" className="num text-right" autoFocus {...f.register('costoAdquisicion')} />
            </Field>
            <Field label="Moneda">
              <Select {...f.register('moneda')}><option value="USD">USD</option><option value="PYG">PYG</option></Select>
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="SKU proveedor"><Input className="num" {...f.register('codigoProveedor')} /></Field>
            <Field label="Vigente desde"><Input type="date" {...f.register('vigenteDesde')} /></Field>
            <Field label="Válido hasta" error={e.vigenteHasta?.message}><Input type="date" {...f.register('vigenteHasta')} /></Field>
          </div>
        </form>
        <DialogFooter>
          <Button onClick={() => onAbierto(false)}>Cancelar</Button>
          <Button variant="primary" type="submit" form="form-precio" loading={m.isPending}>Guardar precio</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditorRecursos({ c, puede }: { c: Componente; puede: boolean }) {
  const qc = useQueryClient();
  const [lista, setLista] = useState(() => (c.recursos ?? []).map((r) => ({ id: r.idRecurso, codigo: r.recurso.codigoComponente, descripcion: r.recurso.descripcion, unidad: r.recurso.unidadMedida.abreviatura, cantidad: String(r.cantidad), costo: r.recurso.costoUnitarioReferencia, moneda: r.recurso.monedaReferencia })));
  const [buscar, setBuscar] = useState(false);
  const sucio = JSON.stringify(lista.map((l) => [l.id, l.cantidad])) !== JSON.stringify((c.recursos ?? []).map((r) => [r.idRecurso, String(r.cantidad)]));
  const m = useMutation({
    mutationFn: () => put<Componente>(`/componentes/${c.id}/recursos`, { recursos: lista.map((l) => ({ idRecurso: l.id, cantidad: l.cantidad })) }),
    onSuccess: () => {
      toast.success('Recursos guardados; costo del servicio recalculado');
      qc.invalidateQueries({ queryKey: ['componente', c.id] });
    },
  });
  const d = c.desglose;
  return (
    <Card>
      <CardHeader
        title="Recursos del servicio"
        description="El costo unitario del servicio es la suma de cantidad × costo de cada recurso (los costos en guaraníes se convierten con el tipo de cambio vigente)."
        actions={puede && (
          <>
            <Button size="sm" onClick={() => setBuscar(true)}><Plus /> Agregar recurso</Button>
            <Button size="sm" variant="primary" disabled={!sucio} loading={m.isPending} onClick={() => m.mutate()}><Save /> Guardar</Button>
          </>
        )}
      />
      {lista.length ? (
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b text-[11px] uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2 text-left font-medium">Recurso</th>
              <th className="w-32 px-2 py-2 text-right font-medium">Cantidad</th>
              <th className="px-2 py-2 text-right font-medium">Costo unitario</th>
              <th className="px-4 py-2 text-right font-medium">Subtotal USD</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {lista.map((l, i) => {
              const hoja = d?.hojas?.find((h) => h.id === l.id);
              return (
                <tr key={l.id} className="border-b last:border-0">
                  <td className="px-4 py-2"><Codigo className="mr-2 text-foreground">{l.codigo}</Codigo>{l.descripcion}</td>
                  <td className="px-2">
                    <div className="flex items-center justify-end gap-1.5">
                      <Input value={l.cantidad} disabled={!puede} onChange={(e) => setLista(lista.map((x, j) => (j === i ? { ...x, cantidad: e.target.value } : x)))} className="h-7 w-20 num text-right" aria-label={`Cantidad de ${l.codigo}`} />
                      <span className="w-8 text-xs text-muted-foreground">{l.unidad}</span>
                    </div>
                  </td>
                  <td className="num px-2 text-right text-muted-foreground">{formatMonto(l.costo, l.moneda)}</td>
                  <td className="px-4 text-right">{hoja && !sucio ? <Monto valor={hoja.subtotalUsd} /> : <span className="text-xs text-muted-foreground">al guardar</span>}</td>
                  <td>{puede && <Button variant="ghost" size="icon-sm" onClick={() => setLista(lista.filter((_, j) => j !== i))} aria-label="Quitar"><Trash2 /></Button>}</td>
                </tr>
              );
            })}
          </tbody>
          {d?.costoUnitarioUsd && !sucio && (
            <tfoot>
              <tr className="bg-subtle">
                <td colSpan={3} className="px-4 py-2.5 text-right text-xs text-muted-foreground">
                  Costo unitario del servicio {d.tipoCambio ? `(TC ${d.tipoCambio.valor})` : ''}
                </td>
                <td className="px-4 text-right"><Monto valor={d.costoUnitarioUsd} className="font-semibold" /></td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      ) : (
        <Vacio icono={Wrench} titulo="Sin recursos" descripcion="Agregue horas de ingeniería, técnicos, viáticos, transporte, materiales…" />
      )}
      {d?.error && <Aviso tono="warning" className="m-4">{d.error}</Aviso>}
      <Dialog open={buscar} onOpenChange={setBuscar}>
        <DialogContent title="Agregar recurso" className="max-w-2xl">
          <BuscadorComponentes
            excluir={[c.id, ...lista.map((l) => l.id)]}
            onElegir={(r) => {
              setLista([...lista, { id: r.id, codigo: r.codigoComponente, descripcion: r.descripcion, unidad: r.unidadMedida.abreviatura, cantidad: '1', costo: r.costoUnitarioReferencia, moneda: r.monedaReferencia }]);
              setBuscar(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function HistorialPrecios({ id }: { id: number }) {
  const { data } = useQuery({ queryKey: ['historial-precios', id], queryFn: () => get<{ id: string; fechaHora: string; costoAnterior: string | null; costoNuevo: string; moneda: string; origen: string; distribuidor: { razonSocial: string } | null; usuario: { nombre: string; apellido: string } }[]>(`/componentes/${id}/historial-precios`) });
  return (
    <Card>
      <CardHeader title="Historial de precios" description="Registro inmutable de cada cambio de costo de referencia y por distribuidor." />
      <table className="w-full text-[13px]">
        <tbody>
          {data?.map((h) => (
            <tr key={h.id} className="border-b last:border-0">
              <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">{fecha(h.fechaHora, true)}</td>
              <td className="px-2">{h.distribuidor?.razonSocial ?? <span className="text-muted-foreground">Costo de referencia</span>}</td>
              <td className="num px-2 text-right">
                {h.costoAnterior && <span className="text-muted-foreground line-through decoration-1">{formatMonto(h.costoAnterior, h.moneda)}</span>} <span className="font-medium">{formatMonto(h.costoNuevo, h.moneda)}</span>
              </td>
              <td className="px-2"><Badge>{etiqueta(h.origen) === h.origen ? h.origen.toLowerCase().replaceAll('_', ' ') : etiqueta(h.origen)}</Badge></td>
              <td className="px-4 text-right text-xs text-muted-foreground">{h.usuario.nombre} {h.usuario.apellido}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!data?.length && <Vacio titulo="Sin cambios de precio" />}
    </Card>
  );
}

export default function FichaComponente({ params }: { params: Promise<{ id: string }> }) {
  const { id: idStr } = use(params);
  const id = Number(idStr);
  const tabInicial = useSearchParams().get('tab') ?? 'ficha';
  const qc = useQueryClient();
  const [editar, setEditar] = useState(false);
  const [precio, setPrecio] = useState<Precio | null | undefined>(undefined);
  const [confirmarBaja, setConfirmarBaja] = useState(false);
  const puedeEditar = usePermiso('catalogo.componente.editar');
  const puedePrecio = usePermiso('catalogo.precio.editar');
  const { data: c } = useQuery({ queryKey: ['componente', id], queryFn: () => get<Componente>(`/componentes/${id}`) });
  const estado = useMutation({
    mutationFn: () => patch(`/componentes/${id}`, { estado: c?.estado === 'ACTIVO' ? 'INACTIVO' : 'ACTIVO' }),
    onSuccess: () => { setConfirmarBaja(false); toast.success('Estado actualizado'); qc.invalidateQueries({ queryKey: ['componente', id] }); },
  });
  if (!c) return <Skeleton className="h-72 w-full rounded-xl" />;
  const porRecursos = c.modoCosto === 'POR_RECURSOS';
  return (
    <>
      <Confirmar
        abierto={confirmarBaja}
        onAbierto={setConfirmarBaja}
        peligro
        titulo={`Desactivar ${c.codigoComponente}`}
        descripcion="No podrá incorporarse a planillas nuevas. Las planillas existentes conservan su costo histórico."
        textoConfirmar="Desactivar"
        cargando={estado.isPending}
        onConfirmar={() => estado.mutate()}
      />
      <PageHeader
        migas={[{ label: 'Catálogo', href: '/catalogo/componentes' }, { label: c.codigoComponente }]}
        title={<span className="flex flex-wrap items-center gap-3">{c.descripcion} <EstadoBadge estado={c.estado} /></span>}
        meta={
          <>
            <Codigo className="text-foreground">{c.codigoComponente}</Codigo>
            {c.tipoComponente === 'BIEN' ? <Badge><Boxes /> Bien</Badge> : <Badge tone="info"><Wrench /> Servicio · {etiqueta(c.modoCosto)}</Badge>}
            {c.marca && <span>{c.marca.nombre} {c.modelo}</span>}
          </>
        }
        actions={
          puedeEditar && (
            <>
              <Button onClick={() => setEditar(true)}><Pencil /> Editar</Button>
              <Menu>
                <MenuTrigger asChild><Button size="icon" aria-label="Más"><MoreHorizontal /></Button></MenuTrigger>
                <MenuContent>
                  <MenuItem peligro={c.estado === 'ACTIVO'} onSelect={() => (c.estado === 'ACTIVO' ? setConfirmarBaja(true) : estado.mutate())}><Power /> {c.estado === 'ACTIVO' ? 'Desactivar' : 'Reactivar'}</MenuItem>
                </MenuContent>
              </Menu>
            </>
          )
        }
      />
      <Tabs defaultValue={tabInicial}>
        <TabsList className="mb-5">
          <TabsTrigger value="ficha"><Boxes /> Ficha y precios</TabsTrigger>
          {porRecursos && <TabsTrigger value="recursos"><Wrench /> Recursos</TabsTrigger>}
          <TabsTrigger value="traza"><BarChart3 /> Costos históricos <span className="num text-xs text-muted-foreground">{c._count?.usosEnPlanillas}</span></TabsTrigger>
          <TabsTrigger value="historial"><History /> Historial de precios</TabsTrigger>
        </TabsList>
        <TabsContent value="ficha">
          <div className="grid gap-5 lg:grid-cols-[340px_1fr]">
            <Card className="h-fit">
              <CardHeader title="Datos" />
              <div className="p-4">
                <DataList
                  items={[
                    ['Costo de referencia', <span key="c"><Monto valor={c.costoUnitarioReferencia} moneda={c.monedaReferencia} className="font-semibold" /> <span className="text-xs text-muted-foreground">/ {c.unidadMedida.nombre.toLowerCase()}</span></span>],
                    ['Marca', c.marca?.nombre],
                    ['Modelo', c.modelo],
                    ['Procedencia', c.paisProcedencia?.nombre],
                    ['Distribuidor preferido', c.distribuidor?.razonSocial],
                    ['Actualizado', fecha(c.fechaActualizacion, true)],
                  ]}
                />
                {c.usadoComoRecursoEn?.length ? (
                  <div className="mt-4 border-t pt-3">
                    <p className="mb-1.5 text-xs text-muted-foreground">Usado como recurso en</p>
                    {c.usadoComoRecursoEn.map((u) => (
                      <Link key={u.servicio.id} href={`/catalogo/componentes/${u.servicio.id}`} className="block truncate text-[13px] text-primary hover:underline">
                        {u.servicio.codigoComponente} · {u.servicio.descripcion}
                      </Link>
                    ))}
                  </div>
                ) : null}
              </div>
            </Card>
            {!porRecursos && (
              <Card>
                <CardHeader title="Precios por distribuidor" description="Costos de adquisición vigentes. Al incorporar el componente a una planilla se elige el distribuidor." actions={puedePrecio && <Button size="sm" onClick={() => setPrecio(null)}><Plus /> Agregar precio</Button>} />
                {c.precios?.length ? (
                  <ul className="divide-y">
                    {c.precios.map((p, i) => (
                      <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                        <div className="grid size-8 place-items-center rounded-lg bg-muted text-muted-foreground"><Truck className="size-4" /></div>
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center gap-2 text-[13px] font-medium">
                            {p.distribuidor.razonSocial}
                            {i === 0 && c.precios!.length > 1 && <Badge tone="success">Menor costo</Badge>}
                            {p.idDistribuidor === c.idDistribuidor && <Badge tone="primary">Preferido</Badge>}
                            {p.estado !== 'ACTIVO' && <EstadoBadge estado={p.estado} />}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {p.codigoProveedor && <>SKU <Codigo>{p.codigoProveedor}</Codigo> · </>}desde {fecha(p.vigenteDesde)}
                            {p.vigenteHasta && ` · válido hasta ${fecha(p.vigenteHasta)}`}
                          </p>
                        </div>
                        <Monto valor={p.costoAdquisicion} moneda={p.moneda} className="text-[15px] font-semibold" />
                        {puedePrecio && <Button variant="ghost" size="icon-sm" onClick={() => setPrecio(p)} aria-label="Actualizar precio"><Pencil /></Button>}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Vacio icono={Truck} titulo="Sin precios por distribuidor" descripcion="Se usará el costo de referencia general." />
                )}
              </Card>
            )}
            {porRecursos && <EditorRecursos key={JSON.stringify(c.recursos?.map((r) => [r.idRecurso, r.cantidad]))} c={c} puede={puedeEditar} />}
          </div>
        </TabsContent>
        {porRecursos && <TabsContent value="recursos"><EditorRecursos key={`t${JSON.stringify(c.recursos?.map((r) => [r.idRecurso, r.cantidad]))}`} c={c} puede={puedeEditar} /></TabsContent>}
        <TabsContent value="traza"><TrazabilidadComponente id={id} /></TabsContent>
        <TabsContent value="historial"><HistorialPrecios id={id} /></TabsContent>
      </Tabs>
      <FormComponente abierto={editar} onAbierto={setEditar} componente={c} />
      {precio !== undefined && <DialogoPrecio c={c} precio={precio} abierto onAbierto={(v) => !v && setPrecio(undefined)} />}
    </>
  );
}
