'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Laptop, LogOut, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/misc';
import { del, get, post } from '@/lib/api';
import { usePerfil } from '@/lib/sesion';
import { fecha, relativo } from '@/lib/utils';

export default function Perfil() {
  const qc = useQueryClient();
  const { data: p } = usePerfil();
  const { data: sesiones } = useQuery({ queryKey: ['sesiones'], queryFn: () => get<{ id: string; direccionIp: string | null; userAgent: string | null; fechaCreacion: string; ultimoUso: string | null; actual: boolean }[]>('/auth/sesiones') });
  const [codigo, setCodigo] = useState('');
  const [nuevos, setNuevos] = useState<string[] | null>(null);
  const revocar = useMutation({ mutationFn: (id: string) => del(`/auth/sesiones/${id}`), onSuccess: () => { toast.success('Sesión cerrada'); qc.invalidateQueries({ queryKey: ['sesiones'] }); } });
  const regen = useMutation({ mutationFn: () => post<{ codigosRecuperacion: string[] }>('/auth/codigos-recuperacion', { codigo }), onSuccess: (r) => { setNuevos(r.codigosRecuperacion); setCodigo(''); qc.invalidateQueries({ queryKey: ['perfil'] }); } });
  return (
    <>
      <PageHeader title="Seguridad de la cuenta" description={p?.email} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Sesiones activas" description="Dispositivos con una sesión abierta. Cierre las que no reconozca." />
          <ul className="divide-y">
            {sesiones?.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                <Laptop className="size-4 text-muted-foreground" />
                <div className="min-w-0 flex-1 text-[13px]">
                  <p className="truncate">{s.userAgent?.slice(0, 70) ?? 'Desconocido'}</p>
                  <p className="text-xs text-muted-foreground">{s.direccionIp} · iniciada {fecha(s.fechaCreacion, true)} · uso {s.ultimoUso ? relativo(s.ultimoUso) : '—'}</p>
                </div>
                {s.actual ? <Badge tone="success">Esta sesión</Badge> : <Button size="sm" variant="ghost" onClick={() => revocar.mutate(s.id)}><LogOut /> Cerrar</Button>}
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><ShieldCheck className="size-4 text-success" /> Doble factor activo</span>} description={`Códigos de recuperación disponibles: ${p?.codigosRecuperacionRestantes ?? '—'}`} />
          <div className="space-y-3 p-4">
            <p className="text-[13px] text-muted-foreground">Para generar nuevos códigos de recuperación (los anteriores dejan de funcionar), confirme con un código de su autenticador.</p>
            <div className="flex items-end gap-2">
              <Field label="Código TOTP"><Input value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))} className="w-32 text-center font-mono tracking-widest" inputMode="numeric" /></Field>
              <Button variant="primary" disabled={codigo.length !== 6} loading={regen.isPending} onClick={() => regen.mutate()}><KeyRound /> Generar nuevos códigos</Button>
            </div>
            {nuevos && <div className="grid grid-cols-2 gap-2 rounded-lg border bg-subtle p-3 font-mono text-[13px]">{nuevos.map((c) => <span key={c}>{c}</span>)}</div>}
          </div>
        </Card>
      </div>
    </>
  );
}
