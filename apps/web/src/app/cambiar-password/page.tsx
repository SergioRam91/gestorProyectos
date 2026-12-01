'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { cambiarPasswordSchema } from '@erp/shared';
import { useQueryClient } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { post } from '@/lib/api';

export default function CambiarPassword() {
  const router = useRouter();
  const qc = useQueryClient();
  const f = useForm<z.input<typeof cambiarPasswordSchema>>({ resolver: zodResolver(cambiarPasswordSchema) });
  const enviar = f.handleSubmit(async (d) => {
    try {
      await post('/auth/password', d);
      toast.success('Contraseña actualizada');
      await qc.invalidateQueries({ queryKey: ['perfil'] });
      router.replace('/dashboard');
    } catch (e) {
      toast.error((e as Error).message);
    }
  });
  const err = f.formState.errors;
  return (
    <div className="grid min-h-screen place-items-center p-6">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-4 grid size-9 place-items-center rounded-lg bg-primary-soft text-primary-soft-foreground">
          <KeyRound className="size-4" />
        </div>
        <h1 className="text-lg font-semibold">Defina su contraseña</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">Su contraseña actual es temporal. Elija una nueva de al menos 12 caracteres con mayúsculas, minúsculas y números.</p>
        <form onSubmit={enviar} className="mt-5 space-y-3.5" noValidate>
          <Field label="Contraseña temporal" error={err.actual?.message}>
            <Input type="password" autoComplete="current-password" {...f.register('actual')} />
          </Field>
          <Field label="Nueva contraseña" error={err.nueva?.message}>
            <Input type="password" autoComplete="new-password" {...f.register('nueva')} />
          </Field>
          <Field label="Confirmar contraseña" error={err.confirmacion?.message}>
            <Input type="password" autoComplete="new-password" {...f.register('confirmacion')} />
          </Field>
          <Button type="submit" variant="primary" className="w-full" loading={f.formState.isSubmitting}>
            Guardar y continuar
          </Button>
        </form>
      </Card>
    </div>
  );
}
