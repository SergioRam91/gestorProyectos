'use client';
import { distribuidorSchema, marcaSchema, paisSchema, presentacionSchema, tipoCambioSchema, unidadSchema } from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { ZodTypeAny } from 'zod';
import { EstadoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/input';
import { Codigo, Monto, PageHeader } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlay';
import { ApiError, get, patch, post } from '@/lib/api';
import { ParametrosSistema, PerfilesEntidad } from '@/features/catalogo/perfiles';
import { usePermiso } from '@/lib/sesion';
import { fecha, hoyLocal } from '@/lib/utils';

type Campo = { k: string; l: string; tipo?: 'estado' | 'date' | 'num' };
const DEF: Record<string, { titulo: string; schema: ZodTypeAny; campos: Campo[]; titulo1: (r: Record<string, unknown>) => string }> = {
  marcas: { titulo: 'Marcas', schema: marcaSchema, campos: [{ k: 'nombre', l: 'Nombre' }, { k: 'estado', l: 'Estado', tipo: 'estado' }], titulo1: (r) => String(r.nombre) },
  distribuidores: {
    titulo: 'Distribuidores',
    schema: distribuidorSchema,
    campos: [{ k: 'razonSocial', l: 'Razón social' }, { k: 'ruc', l: 'RUC' }, { k: 'contacto', l: 'Contacto' }, { k: 'telefono', l: 'Teléfono' }, { k: 'correo', l: 'Correo' }, { k: 'estado', l: 'Estado', tipo: 'estado' }],
    titulo1: (r) => String(r.razonSocial),
  },
  unidades: { titulo: 'Unidades de medida', schema: unidadSchema, campos: [{ k: 'nombre', l: 'Nombre' }, { k: 'abreviatura', l: 'Abreviatura' }], titulo1: (r) => String(r.nombre) },
  presentaciones: { titulo: 'Presentaciones', schema: presentacionSchema, campos: [{ k: 'nombre', l: 'Nombre' }, { k: 'abreviatura', l: 'Abreviatura' }, { k: 'estado', l: 'Estado', tipo: 'estado' }], titulo1: (r) => String(r.nombre) },
  paises: { titulo: 'Países de procedencia', schema: paisSchema, campos: [{ k: 'nombre', l: 'Nombre' }, { k: 'codigo', l: 'Código ISO' }], titulo1: (r) => String(r.nombre) },
};

function Editor({ tipo, registro, onCerrar }: { tipo: string; registro: Record<string, unknown> | null; onCerrar: () => void }) {
  const d = DEF[tipo];
  const qc = useQueryClient();
  const [v, setV] = useState<Record<string, unknown>>(registro ?? { estado: 'ACTIVO' });
  const [err, setErr] = useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: () => {
      const datos = Object.fromEntries(d.campos.map((c) => [c.k, v[c.k] ?? '']));
      const r = d.schema.safeParse(datos);
      if (!r.success) {
        setErr(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message])));
        throw new ApiError(400, 'VALIDACION', 'Revise los campos');
      }
      return registro ? patch(`/maestros/${tipo}/${registro.id}`, datos) : post(`/maestros/${tipo}`, datos);
    },
    onSuccess: () => { toast.success('Guardado'); qc.invalidateQueries({ queryKey: ['maestro', tipo] }); onCerrar(); },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent title={registro ? `Editar ${d.titulo1(registro)}` : `Nuevo · ${d.titulo}`}>
        <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
          {d.campos.map((c) => (
            <Field key={c.k} label={c.l} error={err[c.k]} className={c.k === 'razonSocial' || c.k === 'nombre' ? 'sm:col-span-2' : ''}>
              {c.tipo === 'estado' ? (
                <Select value={String(v[c.k] ?? 'ACTIVO')} onChange={(e) => setV({ ...v, [c.k]: e.target.value })}><option value="ACTIVO">Activo</option><option value="INACTIVO">Inactivo</option></Select>
              ) : (
                <Input value={String(v[c.k] ?? '')} onChange={(e) => setV({ ...v, [c.k]: e.target.value })} />
              )}
            </Field>
          ))}
        </div>
        <DialogFooter>
          <Button onClick={onCerrar}>Cancelar</Button>
          <Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}>Guardar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Tabla({ tipo }: { tipo: string }) {
  const d = DEF[tipo];
  const puede = usePermiso('catalogo.maestros.administrar');
  const [edit, setEdit] = useState<Record<string, unknown> | null | undefined>(undefined);
  const { data } = useQuery({ queryKey: ['maestro', tipo], queryFn: () => get<Record<string, unknown>[]>(`/maestros/${tipo}`) });
  return (
    <Card>
      <div className="flex items-center justify-between border-b px-4 py-2.5">
        <p className="text-xs text-muted-foreground"><span className="num">{data?.length ?? 0}</span> registros</p>
        {puede && <Button size="sm" onClick={() => setEdit(null)}><Plus /> Agregar</Button>}
      </div>
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b bg-subtle text-[11px] uppercase tracking-wide text-muted-foreground">
            {d.campos.map((c) => <th key={c.k} className="px-4 py-2 text-left font-medium">{c.l}</th>)}
            <th className="px-4 py-2 text-right font-medium">Uso</th>
            <th className="w-10" />
          </tr>
        </thead>
        <tbody>
          {data?.map((r) => (
            <tr key={String(r.id)} className="group border-b last:border-0 hover:bg-subtle">
              {d.campos.map((c) => (
                <td key={c.k} className="px-4 py-2">{c.tipo === 'estado' ? <EstadoBadge estado={String(r[c.k])} /> : c.k === 'codigo' || c.k === 'ruc' || c.k === 'abreviatura' ? <Codigo className="text-foreground">{String(r[c.k] ?? '—')}</Codigo> : String(r[c.k] ?? '—')}</td>
              ))}
              <td className="num px-4 text-right text-muted-foreground">{Object.values((r._count as Record<string, number>) ?? {}).reduce((a, b) => a + b, 0)}</td>
              <td className="pr-2">{puede && <Button variant="ghost" size="icon-sm" className="opacity-0 group-hover:opacity-100" onClick={() => setEdit(r)} aria-label="Editar"><Pencil /></Button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {edit !== undefined && <Editor tipo={tipo} registro={edit} onCerrar={() => setEdit(undefined)} />}
    </Card>
  );
}

function TiposCambio() {
  const qc = useQueryClient();
  const puede = usePermiso('catalogo.maestros.administrar');
  const [f, setF] = useState({ fecha: hoyLocal(), valor: '', fuente: 'BCP' });
  const { data } = useQuery({ queryKey: ['tipos-cambio'], queryFn: () => get<{ id: number; fecha: string; valor: string; fuente: string | null }[]>('/tipos-cambio') });
  const m = useMutation({
    mutationFn: () => {
      const r = tipoCambioSchema.safeParse(f);
      if (!r.success) throw new ApiError(400, 'VALIDACION', r.error.issues[0].message);
      return post('/tipos-cambio', f);
    },
    onSuccess: () => { toast.success('Tipo de cambio registrado'); qc.invalidateQueries({ queryKey: ['tipos-cambio'] }); qc.invalidateQueries({ queryKey: ['tc-vigente'] }); setF({ ...f, valor: '' }); },
  });
  return (
    <Card>
      {puede && (
        <div className="flex flex-wrap items-end gap-2 border-b bg-subtle px-4 py-3">
          <Field label="Fecha"><Input type="date" value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></Field>
          <Field label="PYG por 1 USD"><Input value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} className="num w-36 text-right" inputMode="decimal" /></Field>
          <Field label="Fuente"><Input value={f.fuente} onChange={(e) => setF({ ...f, fuente: e.target.value })} className="w-40" /></Field>
          <Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}><Plus /> Registrar</Button>
        </div>
      )}
      <table className="w-full text-[13px]">
        <tbody>
          {data?.map((t, i) => (
            <tr key={t.id} className="border-b last:border-0">
              <td className="px-4 py-2">{fecha(t.fecha)}</td>
              <td className="px-4"><Monto valor={t.valor} moneda="PYG" className="font-medium" /> <span className="text-xs text-muted-foreground">por US$ 1</span></td>
              <td className="px-4 text-muted-foreground">{t.fuente}</td>
              <td className="px-4 text-right">{i === 0 && <EstadoBadge estado="ACTIVO" />}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!data?.length && <p className="p-4 text-xs text-muted-foreground">Sin tipos de cambio. Registre uno para crear planillas y convertir costos en guaraníes.</p>}
    </Card>
  );
}

export default function Maestros() {
  return (
    <>
      <PageHeader title="Maestros del catálogo" description="Catálogos auxiliares que alimentan el maestro de componentes." />
      <Tabs defaultValue="marcas">
        <TabsList className="mb-4">
          <TabsTrigger value="marcas">Marcas</TabsTrigger>
          <TabsTrigger value="distribuidores">Distribuidores</TabsTrigger>
          <TabsTrigger value="unidades">Unidades</TabsTrigger>
          <TabsTrigger value="presentaciones">Presentaciones</TabsTrigger>
          <TabsTrigger value="paises">Países</TabsTrigger>
          <TabsTrigger value="tc">Tipos de cambio</TabsTrigger>
          <TabsTrigger value="perfiles">Perfiles de entidad</TabsTrigger>
          <TabsTrigger value="parametros">Parámetros</TabsTrigger>
        </TabsList>
        {Object.keys(DEF).map((k) => <TabsContent key={k} value={k}><Tabla tipo={k} /></TabsContent>)}
        <TabsContent value="tc"><TiposCambio /></TabsContent>
        <TabsContent value="perfiles"><PerfilesEntidad /></TabsContent>
        <TabsContent value="parametros"><ParametrosSistema /></TabsContent>
      </Tabs>
    </>
  );
}
