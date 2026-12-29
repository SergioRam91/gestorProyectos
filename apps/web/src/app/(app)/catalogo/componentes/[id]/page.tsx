'use client';
import { etiqueta, formatMonto } from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Boxes, History, MoreHorizontal, Pencil, Plus, Power, Save, Trash2, Wrench } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { use, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge, EstadoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, DataList, Skeleton } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Aviso, Codigo, Monto, PageHeader, Vacio, Confirmar } from '@/components/ui/misc';
import { Dialog, DialogContent, Menu, MenuContent, MenuItem, MenuTrigger, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlay';
import { AlternativasComponente } from '@/features/catalogo/alternativas';
import { FormComponente } from '@/features/catalogo/form-componente';
import { TrazabilidadComponente } from '@/features/catalogo/trazabilidad';
import { SelectorRecurso } from '@/features/recursos/catalogo';
import { get, mensajeError, patch, put } from '@/lib/api';
import { usePermiso } from '@/lib/sesion';
import type { Componente } from '@/lib/tipos';
import { fecha } from '@/lib/utils';

interface FilaRecurso {
  /** Clave local: R<id> recurso del catálogo; C<id> componente heredado. */
  clave: string;
  idRecurso: number | null;
  idComponente: number | null;
  codigo: string;
  descripcion: string;
  tipo: string;
  unidad: string;
  cantidad: string;
  costo: string | null;
  moneda: string | null;
}

function filasDe(c: Componente): FilaRecurso[] {
  return (c.recursos ?? []).map((r) =>
    r.recursoInterno
      ? { clave: `R${r.recursoInterno.id}`, idRecurso: r.recursoInterno.id, idComponente: null, codigo: r.recursoInterno.codigo, descripcion: r.recursoInterno.nombre, tipo: r.recursoInterno.tipo, unidad: r.recursoInterno.unidadMedida?.abreviatura ?? 'u', cantidad: String(r.cantidad), costo: null, moneda: null }
      : { clave: `C${r.recurso!.id}`, idRecurso: null, idComponente: r.recurso!.id, codigo: r.recurso!.codigoComponente, descripcion: r.recurso!.descripcion, tipo: 'COMPONENTE', unidad: r.recurso!.unidadMedida.abreviatura, cantidad: String(r.cantidad), costo: r.recurso!.costoUnitarioReferencia, moneda: r.recurso!.monedaReferencia },
  );
}

function EditorRecursos({ c, puede }: { c: Componente; puede: boolean }) {
  const qc = useQueryClient();
  const original = filasDe(c);
  const [lista, setLista] = useState(original);
  const [buscar, setBuscar] = useState<null | { reemplaza?: string }>(null);
  const sucio = JSON.stringify(lista.map((l) => [l.clave, l.cantidad])) !== JSON.stringify(original.map((l) => [l.clave, l.cantidad]));
  const m = useMutation({
    mutationFn: () => put<Componente>(`/componentes/${c.id}/recursos`, { recursos: lista.map((l) => (l.idRecurso ? { idRecurso: l.idRecurso, cantidad: l.cantidad } : { idComponente: l.idComponente, cantidad: l.cantidad })) }),
    onSuccess: () => {
      toast.success('Composición guardada; costo del servicio recalculado');
      qc.invalidateQueries({ queryKey: ['componente', c.id] });
    },
    onError: (e) => toast.error(mensajeError(e)),
  });
  const d = c.desglose;
  const heredados = lista.filter((l) => l.idComponente).length;
  return (
    <Card>
      <CardHeader
        title="Recursos del servicio"
        description="Composición estándar: cantidad × costo vigente de cada recurso del catálogo (los costos en guaraníes se convierten con el tipo de cambio vigente). Al agregar el servicio a una planilla, esta composición se copia y puede ajustarse allí."
        actions={puede && (
          <>
            <Button size="sm" onClick={() => setBuscar({})}><Plus /> Agregar recurso</Button>
            <Button size="sm" variant="primary" disabled={!sucio} loading={m.isPending} onClick={() => m.mutate()}><Save /> Guardar</Button>
          </>
        )}
      />
      {heredados > 0 && (
        <Aviso tono="warning" className="m-4">
          {heredados} línea(s) usan un componente del catálogo maestro como recurso (composición anterior). Siguen funcionando; para separar los catálogos conviértalas a un recurso con «Convertir».
        </Aviso>
      )}
      {lista.length ? (
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b text-[11px] uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2 text-left font-medium">Recurso</th>
              <th className="w-32 px-2 py-2 text-right font-medium">Cantidad</th>
              <th className="px-2 py-2 text-right font-medium">Costo unitario</th>
              <th className="px-4 py-2 text-right font-medium">Subtotal USD</th>
              <th className="w-24" />
            </tr>
          </thead>
          <tbody>
            {lista.map((l, i) => {
              const hoja = d?.hojas?.find((h) => (l.idRecurso ? h.clase === 'RECURSO' : h.clase === 'COMPONENTE') && h.id === (l.idRecurso ?? l.idComponente));
              return (
                <tr key={l.clave} className="border-b last:border-0">
                  <td className="px-4 py-2">
                    <Codigo className="mr-2 text-foreground">{l.codigo}</Codigo>
                    {l.descripcion}
                    <Badge tone={l.idComponente ? 'warning' : 'neutral'} className="ml-2">{l.idComponente ? 'Componente (anterior)' : etiqueta(l.tipo)}</Badge>
                  </td>
                  <td className="px-2">
                    <div className="flex items-center justify-end gap-1.5">
                      <Input value={l.cantidad} disabled={!puede} onChange={(e) => setLista(lista.map((x, j) => (j === i ? { ...x, cantidad: e.target.value } : x)))} className="h-7 w-20 num text-right" aria-label={`Cantidad de ${l.codigo}`} />
                      <span className="w-8 text-xs text-muted-foreground">{l.unidad}</span>
                    </div>
                  </td>
                  <td className="num px-2 text-right text-muted-foreground">
                    {hoja && !sucio ? formatMonto(hoja.costoOriginal, hoja.moneda) : l.costo ? formatMonto(l.costo, l.moneda ?? 'USD') : '—'}
                  </td>
                  <td className="px-4 text-right">{hoja && !sucio ? <Monto valor={hoja.subtotalUsd} /> : <span className="text-xs text-muted-foreground">al guardar</span>}</td>
                  <td className="whitespace-nowrap pr-2 text-right">
                    {puede && l.idComponente && <Button variant="ghost" size="sm" onClick={() => setBuscar({ reemplaza: l.clave })}>Convertir</Button>}
                    {puede && <Button variant="ghost" size="icon-sm" onClick={() => setLista(lista.filter((_, j) => j !== i))} aria-label="Quitar"><Trash2 /></Button>}
                  </td>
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
        <Vacio icono={Wrench} titulo="Sin recursos" descripcion="Agregue horas de ingeniería, técnicos, viáticos, transporte, herramientas o materiales desde el catálogo de recursos." />
      )}
      {d?.error && <Aviso tono="warning" className="m-4">{d.error}</Aviso>}
      <Dialog open={!!buscar} onOpenChange={(o) => !o && setBuscar(null)}>
        <DialogContent title={buscar?.reemplaza ? 'Convertir a recurso del catálogo' : 'Agregar recurso'} description={buscar?.reemplaza ? 'Elija el recurso que reemplaza al componente; se conserva la cantidad.' : undefined} className="max-w-2xl">
          <SelectorRecurso
            excluir={lista.filter((l) => l.idRecurso).map((l) => l.idRecurso!)}
            onElegir={(r) => {
              const fila: FilaRecurso = { clave: `R${r.id}`, idRecurso: r.id, idComponente: null, codigo: r.codigo, descripcion: r.nombre, tipo: r.tipo, unidad: r.unidadMedida?.abreviatura ?? 'u', cantidad: '1', costo: r.costoVigente?.costoUnitario ?? null, moneda: r.costoVigente?.moneda ?? null };
              setLista(buscar?.reemplaza ? lista.map((l) => (l.clave === buscar.reemplaza ? { ...fila, cantidad: l.cantidad } : l)) : [...lista, fila]);
              setBuscar(null);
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
  const sp = useSearchParams();
  const tabInicial = sp.get('tab') ?? 'ficha';
  // Recién creado: se abre directamente el formulario de la primera alternativa de adquisición
  const [abrirNueva] = useState(() => sp.get('nuevaAlternativa') === '1');
  const router = useRouter();
  const ruta = usePathname();
  useEffect(() => {
    if (abrirNueva) router.replace(ruta, { scroll: false }); // al recargar no se vuelve a abrir
  }, [abrirNueva, router, ruta]);
  const qc = useQueryClient();
  const [editar, setEditar] = useState(false);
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
          <TabsTrigger value="ficha"><Boxes /> Ficha y adquisición</TabsTrigger>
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
            {!porRecursos && <AlternativasComponente c={c} puede={puedePrecio} abrirNueva={abrirNueva} />}
            {porRecursos && <EditorRecursos key={JSON.stringify(c.recursos?.map((r) => [r.idRecurso, r.idRecursoInterno, r.cantidad]))} c={c} puede={puedeEditar} />}
          </div>
        </TabsContent>
        {porRecursos && <TabsContent value="recursos"><EditorRecursos key={`t${JSON.stringify(c.recursos?.map((r) => [r.idRecurso, r.idRecursoInterno, r.cantidad]))}`} c={c} puede={puedeEditar} /></TabsContent>}
        <TabsContent value="traza"><TrazabilidadComponente id={id} /></TabsContent>
        <TabsContent value="historial"><HistorialPrecios id={id} /></TabsContent>
      </Tabs>
      <FormComponente abierto={editar} onAbierto={setEditar} componente={c} />
    </>
  );
}
