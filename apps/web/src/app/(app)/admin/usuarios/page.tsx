'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { usuarioCrearSchema } from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, LockOpen, LogOut, MoreHorizontal, Plus, Power, ShieldOff, UserCog } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Badge, EstadoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Columna, DataTable, useEstadoTabla } from '@/components/ui/data-table';
import { Checkbox, Field, Input } from '@/components/ui/input';
import { Aviso, Confirmar, PageHeader } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/overlay';
import { get, patch, post, put, qs } from '@/lib/api';
import type { Pagina } from '@/lib/tipos';
import { iniciales, relativo } from '@/lib/utils';

interface Usuario {
  id: number;
  nombre: string;
  apellido: string;
  email: string;
  estado: string;
  mfaHabilitado: boolean;
  debeCambiarPassword: boolean;
  bloqueadoHasta: string | null;
  intentosFallidos: number;
  ultimoAcceso: string | null;
  rolesGlobales: { rol: { id: number; codigo: string; nombre: string } }[];
}
type Rol = { id: number; codigo: string; nombre: string; asignableGlobal: boolean };

function NuevoUsuario({ abierto, onAbierto, roles }: { abierto: boolean; onAbierto: (v: boolean) => void; roles: Rol[] }) {
  const qc = useQueryClient();
  const f = useForm<z.input<typeof usuarioCrearSchema>>({ resolver: zodResolver(usuarioCrearSchema), defaultValues: { rolesGlobales: [] } });
  const sel = f.watch('rolesGlobales') ?? [];
  const m = useMutation({
    mutationFn: (d: z.input<typeof usuarioCrearSchema>) => post('/usuarios', d),
    onSuccess: () => { toast.success('Usuario creado', { description: 'Deberá cambiar la contraseña temporal y activar el doble factor en su primer ingreso.' }); qc.invalidateQueries({ queryKey: ['usuarios'] }); f.reset(); onAbierto(false); },
  });
  const e = f.formState.errors;
  return (
    <Dialog open={abierto} onOpenChange={onAbierto}>
      <DialogContent lado title="Nuevo usuario" description="El usuario recibirá una contraseña temporal y deberá enrolar TOTP en su primer ingreso.">
        <form id="nuevo-usuario" onSubmit={f.handleSubmit((d) => m.mutate(d))} className="space-y-4 px-5 py-5" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nombre" required error={e.nombre?.message}><Input {...f.register('nombre')} /></Field>
            <Field label="Apellido" required error={e.apellido?.message}><Input {...f.register('apellido')} /></Field>
          </div>
          <Field label="Correo" required error={e.email?.message}><Input type="email" {...f.register('email')} /></Field>
          <Field label="Contraseña temporal" required error={e.passwordTemporal?.message} hint="Comuníquela por un canal seguro. Mínimo 12 caracteres con mayúsculas, minúsculas y números.">
            <Input type="text" autoComplete="off" className="font-mono" {...f.register('passwordTemporal')} />
          </Field>
          <fieldset>
            <legend className="mb-2 text-xs font-medium">Roles globales <span className="font-normal text-muted-foreground">(aplican a todos los proyectos)</span></legend>
            <div className="space-y-1.5">
              {roles.filter((r) => r.asignableGlobal).map((r) => (
                <label key={r.id} className="flex items-center gap-2 text-[13px]">
                  <Checkbox checked={sel.includes(r.id)} onChange={(ev) => f.setValue('rolesGlobales', ev.target.checked ? [...sel, r.id] : sel.filter((x) => x !== r.id))} /> {r.nombre}
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">También puede asignar roles específicos desde la ficha de cada proyecto.</p>
          </fieldset>
        </form>
        <DialogFooter className="mt-auto">
          <Button onClick={() => onAbierto(false)}>Cancelar</Button>
          <Button variant="primary" type="submit" form="nuevo-usuario" loading={m.isPending}>Crear usuario</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RolesUsuario({ u, roles, onCerrar }: { u: Usuario; roles: Rol[]; onCerrar: () => void }) {
  const qc = useQueryClient();
  const [sel, setSel] = useState(u.rolesGlobales.map((r) => r.rol.id));
  const m = useMutation({ mutationFn: () => put(`/usuarios/${u.id}/roles`, { roles: sel }), onSuccess: () => { toast.success('Roles actualizados'); qc.invalidateQueries({ queryKey: ['usuarios'] }); onCerrar(); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent title={`Roles globales de ${u.nombre} ${u.apellido}`}>
        <div className="space-y-2 px-5 py-5">
          {roles.filter((r) => r.asignableGlobal).map((r) => (
            <label key={r.id} className="flex items-center gap-2 text-[13px]">
              <Checkbox checked={sel.includes(r.id)} onChange={(e) => setSel(e.target.checked ? [...sel, r.id] : sel.filter((x) => x !== r.id))} /> {r.nombre}
            </label>
          ))}
        </div>
        <DialogFooter><Button onClick={onCerrar}>Cancelar</Button><Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}>Guardar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function Usuarios() {
  const qc = useQueryClient();
  const t = useEstadoTabla();
  const [nuevo, setNuevo] = useState(false);
  const [roles, setRoles] = useState<Usuario | null>(null);
  const [conf, setConf] = useState<{ u: Usuario; accion: string; titulo: string; desc: string; body?: object } | null>(null);
  // DEF-024: desactivar un usuario se confirma
  const setBaja = (u: Usuario) =>
    setConf({ u, accion: 'estado', body: { estado: 'INACTIVO' }, titulo: `Desactivar a ${u.nombre} ${u.apellido}`, desc: 'No podrá ingresar al sistema y se cerrarán sus sesiones. Puede reactivarse después.' });
  const [pass, setPass] = useState<Usuario | null>(null);
  const [tmp, setTmp] = useState('');
  const { data, isFetching } = useQuery({ queryKey: ['usuarios', t.consulta], queryFn: () => get<Pagina<Usuario>>(`/usuarios${qs(t.consulta)}`), placeholderData: (p) => p });
  const listaRoles = useQuery({ queryKey: ['roles'], queryFn: () => get<Rol[]>('/roles') }).data ?? [];
  const accion = useMutation({
    mutationFn: ({ u, accion, body }: { u: Usuario; accion: string; body?: object }) => (accion === 'estado' ? patch(`/usuarios/${u.id}`, body!) : post(`/usuarios/${u.id}/${accion}`, body)),
    onSuccess: () => { toast.success('Operación realizada'); qc.invalidateQueries({ queryKey: ['usuarios'] }); setConf(null); setPass(null); setTmp(''); },
  });
  const columnas: Columna<Usuario>[] = [
    {
      header: 'Usuario',
      cell: ({ row: { original: u } }) => (
        <div className="flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-full bg-primary-soft text-[11px] font-semibold text-primary-soft-foreground">{iniciales(u.nombre, u.apellido)}</span>
          <div><p className="font-medium">{u.nombre} {u.apellido}</p><p className="text-xs text-muted-foreground">{u.email}</p></div>
        </div>
      ),
    },
    { header: 'Roles globales', cell: ({ row }) => <div className="flex flex-wrap gap-1">{row.original.rolesGlobales.length ? row.original.rolesGlobales.map((r) => <Badge key={r.rol.id} tone="primary">{r.rol.nombre}</Badge>) : <span className="text-xs text-muted-foreground">Solo por proyecto</span>}</div> },
    { header: 'Doble factor', cell: ({ row }) => row.original.mfaHabilitado ? <Badge tone="success"><KeyRound /> Activo</Badge> : <Badge tone="warning">Pendiente</Badge> },
    {
      header: 'Estado',
      cell: ({ row: { original: u } }) => (
        <div className="flex flex-wrap gap-1">
          <EstadoBadge estado={u.estado} />
          {u.bloqueadoHasta && new Date(u.bloqueadoHasta) > new Date() && <EstadoBadge estado="BLOQUEADO" />}
          {u.debeCambiarPassword && <Badge tone="outline">Contraseña temporal</Badge>}
        </div>
      ),
    },
    { header: 'Último acceso', cell: ({ row }) => <span className="text-xs text-muted-foreground">{row.original.ultimoAcceso ? relativo(row.original.ultimoAcceso) : 'Nunca'}</span> },
    {
      id: 'acciones',
      header: '',
      cell: ({ row: { original: u } }) => (
        <Menu>
          <MenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Acciones"><MoreHorizontal /></Button></MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={() => setRoles(u)}><UserCog /> Roles globales</MenuItem>
            <MenuItem onSelect={() => setPass(u)}><KeyRound /> Restablecer contraseña</MenuItem>
            <MenuItem onSelect={() => setConf({ u, accion: 'restablecer-mfa', titulo: 'Restablecer doble factor', desc: 'Se eliminarán el secreto TOTP y los códigos de recuperación. El usuario deberá enrolar un nuevo autenticador y se cerrarán sus sesiones.' })}><ShieldOff /> Restablecer doble factor</MenuItem>
            <MenuItem onSelect={() => accion.mutate({ u, accion: 'desbloquear' })}><LockOpen /> Desbloquear</MenuItem>
            <MenuItem onSelect={() => setConf({ u, accion: 'revocar-sesiones', titulo: 'Cerrar todas las sesiones', desc: 'El usuario deberá volver a ingresar en todos sus dispositivos.' })}><LogOut /> Cerrar sesiones</MenuItem>
            <MenuSeparator />
            <MenuItem peligro={u.estado !== 'INACTIVO'} onSelect={() => (u.estado === 'INACTIVO' ? accion.mutate({ u, accion: 'estado', body: { estado: 'ACTIVO' } }) : setBaja(u))}><Power /> {u.estado === 'INACTIVO' ? 'Reactivar' : 'Desactivar'}</MenuItem>
          </MenuContent>
        </Menu>
      ),
      meta: { align: 'right' },
    },
  ];
  return (
    <>
      <PageHeader title="Usuarios" description="Gestión de acceso. Por diseño, nadie (ni el administrador) puede ver contraseñas ni secretos del doble factor." actions={<Button variant="primary" onClick={() => setNuevo(true)}><Plus /> Nuevo usuario</Button>} />
      <DataTable columnas={columnas} datos={data?.datos} total={data?.total} cargando={isFetching} estado={t.estado} onEstado={t.set} buscar="Buscar por nombre o correo…" />
      <NuevoUsuario abierto={nuevo} onAbierto={setNuevo} roles={listaRoles} />
      {roles && <RolesUsuario u={roles} roles={listaRoles} onCerrar={() => setRoles(null)} />}
      <Confirmar abierto={!!conf} onAbierto={(o) => !o && setConf(null)} peligro titulo={conf?.titulo ?? ''} descripcion={conf?.desc} cargando={accion.isPending} onConfirmar={() => conf && accion.mutate({ u: conf.u, accion: conf.accion, body: conf.body })} />
      <Confirmar abierto={!!pass} onAbierto={(o) => !o && setPass(null)} titulo={`Restablecer contraseña de ${pass?.nombre ?? ''}`} textoConfirmar="Restablecer" cargando={accion.isPending} onConfirmar={() => pass && accion.mutate({ u: pass, accion: 'restablecer-password', body: { passwordTemporal: tmp } })}>
        <Field label="Nueva contraseña temporal" hint="El usuario deberá cambiarla al ingresar. Se cerrarán sus sesiones.">
          <Input value={tmp} onChange={(e) => setTmp(e.target.value)} className="font-mono" autoComplete="off" />
        </Field>
        <Aviso tono="info">El doble factor del usuario se mantiene.</Aviso>
      </Confirmar>
    </>
  );
}
