'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema } from '@erp/shared';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, Copy, Download, KeyRound, LifeBuoy, Lock, ShieldCheck, Smartphone } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Aviso } from '@/components/ui/misc';
import { ApiError, post } from '@/lib/api';

type Paso =
  | { tipo: 'credenciales' }
  | { tipo: 'enrolar'; token: string; qr?: string; secreto?: string }
  | { tipo: 'codigos'; codigos: string[] }
  | { tipo: 'verificar'; token: string; recuperacion: boolean };

function CodigoOtp({ onCompleto, cargando, error }: { onCompleto: (c: string) => void; cargando: boolean; error?: string }) {
  const [v, setV] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  useEffect(() => {
    if (error) {
      setV('');
      ref.current?.focus();
    }
  }, [error]);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (v.length === 6) onCompleto(v);
      }}
      className="space-y-3"
    >
      <Field label="Código de verificación" error={error} htmlFor="otp">
        <Input
          ref={ref}
          id="otp"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={v}
          onChange={(e) => {
            const n = e.target.value.replace(/\D/g, '').slice(0, 6);
            setV(n);
            if (n.length === 6) onCompleto(n);
          }}
          placeholder="000000"
          className="h-11 text-center font-mono text-xl tracking-[0.5em]"
          aria-invalid={!!error}
        />
      </Field>
      <Button type="submit" variant="primary" size="lg" className="w-full" loading={cargando} disabled={v.length !== 6}>
        Verificar
      </Button>
    </form>
  );
}

function Login() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const [paso, setPaso] = useState<Paso>({ tipo: 'credenciales' });
  const [error, setError] = useState<string>();
  const [cargando, setCargando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const form = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema) });

  const entrar = async () => {
    await qc.invalidateQueries();
    router.replace(params.get('volver') || '/dashboard');
  };
  const correr = async (fn: () => Promise<void>) => {
    setCargando(true);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo conectar con el servidor');
    } finally {
      setCargando(false);
    }
  };

  const onLogin = form.handleSubmit((d) =>
    correr(async () => {
      const r = await post<{ paso: string; token: string }>('/auth/login', d);
      if (r.paso === 'MFA_ENROLAR') {
        const en = await post<{ qr: string; secreto: string }>('/auth/mfa/enrolar', { token: r.token });
        setPaso({ tipo: 'enrolar', token: r.token, ...en });
      } else setPaso({ tipo: 'verificar', token: r.token, recuperacion: false });
    }),
  );

  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.05fr]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <div className="flex items-center gap-2.5">
          <div className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M5 19V5l14 14V5" />
            </svg>
          </div>
          <span className="font-semibold tracking-tight">Nexo</span>
        </div>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          {paso.tipo === 'credenciales' && (
            <>
              <h1 className="text-2xl font-semibold tracking-tight">Ingresar</h1>
              <p className="mt-1.5 text-[13px] text-muted-foreground">Plataforma de preventa, proyectos y costeo.</p>
              <form onSubmit={onLogin} className="mt-8 space-y-4" noValidate>
                <Field label="Correo" htmlFor="email" error={form.formState.errors.email?.message}>
                  <Input id="email" type="email" autoComplete="username" className="h-10" autoFocus {...form.register('email')} />
                </Field>
                <Field label="Contraseña" htmlFor="password" error={form.formState.errors.password?.message}>
                  <Input id="password" type="password" autoComplete="current-password" className="h-10" {...form.register('password')} />
                </Field>
                {error && <Aviso tono="danger" icono={Lock}>{error}</Aviso>}
                <Button type="submit" variant="primary" size="lg" className="w-full" loading={cargando}>
                  Continuar
                </Button>
              </form>
              <p className="mt-6 flex items-center gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="size-3.5" /> El acceso requiere verificación en dos pasos.
              </p>
            </>
          )}

          {paso.tipo === 'enrolar' && (
            <>
              <div className="mb-1 inline-flex w-fit items-center gap-1.5 rounded-full bg-primary-soft px-2.5 py-1 text-[11px] font-medium text-primary-soft-foreground">
                <Smartphone className="size-3.5" /> Paso 2 de 2 · Activar doble factor
              </div>
              <h1 className="mt-3 text-2xl font-semibold tracking-tight">Configure su autenticador</h1>
              <p className="mt-1.5 text-[13px] text-muted-foreground">
                Escanee el código con Google Authenticator o Microsoft Authenticator e ingrese el código de 6 dígitos.
              </p>
              <div className="mt-6 flex items-center gap-4 rounded-xl border bg-card p-4">
                {paso.qr && <img src={paso.qr} alt="Código QR para el autenticador" className="size-36 rounded-md border bg-white p-1.5" />}
                <div className="min-w-0 text-xs text-muted-foreground">
                  <p className="font-medium text-foreground">¿No puede escanear?</p>
                  <p className="mt-1">Ingrese esta clave manualmente:</p>
                  <code className="mt-2 block break-all rounded bg-muted px-2 py-1.5 font-mono text-[11px] text-foreground">{paso.secreto}</code>
                </div>
              </div>
              <div className="mt-5">
                <CodigoOtp
                  cargando={cargando}
                  error={error}
                  onCompleto={(codigo) =>
                    correr(async () => {
                      const r = await post<{ codigosRecuperacion: string[] }>('/auth/mfa/activar', { token: paso.token, codigo });
                      setPaso({ tipo: 'codigos', codigos: r.codigosRecuperacion });
                    })
                  }
                />
              </div>
            </>
          )}

          {paso.tipo === 'codigos' && (
            <>
              <div className="mb-1 inline-flex w-fit items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-1 text-[11px] font-medium text-success">
                <Check className="size-3.5" /> Doble factor activado
              </div>
              <h1 className="mt-3 text-2xl font-semibold tracking-tight">Guarde sus códigos de recuperación</h1>
              <p className="mt-1.5 text-[13px] text-muted-foreground">
                Cada código sirve una sola vez si pierde acceso a su autenticador. No se volverán a mostrar.
              </p>
              <div className="mt-6 grid grid-cols-2 gap-2 rounded-xl border bg-card p-4 font-mono text-[13px]" data-testid="codigos-recuperacion">
                {paso.codigos.map((c) => (
                  <span key={c} className="rounded bg-muted px-2 py-1 text-center">
                    {c}
                  </span>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <Button
                  className="flex-1"
                  onClick={() => {
                    navigator.clipboard?.writeText(paso.codigos.join('\n'));
                    setCopiado(true);
                  }}
                >
                  {copiado ? <Check /> : <Copy />} {copiado ? 'Copiados' : 'Copiar'}
                </Button>
                <Button
                  className="flex-1"
                  onClick={() => {
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(new Blob([`Códigos de recuperación — Nexo\n\n${paso.codigos.join('\n')}\n`], { type: 'text/plain' }));
                    a.download = 'codigos-recuperacion-nexo.txt';
                    a.click();
                  }}
                >
                  <Download /> Descargar
                </Button>
              </div>
              <Button variant="primary" size="lg" className="mt-6 w-full" onClick={entrar}>
                Ya los guardé, continuar
              </Button>
            </>
          )}

          {paso.tipo === 'verificar' && (
            <>
              <button onClick={() => setPaso({ tipo: 'credenciales' })} className="mb-6 inline-flex w-fit items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                <ArrowLeft className="size-3.5" /> Volver
              </button>
              <h1 className="text-2xl font-semibold tracking-tight">{paso.recuperacion ? 'Código de recuperación' : 'Verificación en dos pasos'}</h1>
              <p className="mt-1.5 text-[13px] text-muted-foreground">
                {paso.recuperacion ? 'Ingrese uno de sus códigos de recuperación (formato XXXX-XXXX).' : 'Abra su aplicación autenticadora e ingrese el código de 6 dígitos.'}
              </p>
              <div className="mt-6">
                {paso.recuperacion ? (
                  <form
                    className="space-y-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const codigoRecuperacion = String(new FormData(e.currentTarget).get('rec') ?? '');
                      correr(async () => {
                        await post('/auth/mfa/verificar', { token: paso.token, codigoRecuperacion });
                        await entrar();
                      });
                    }}
                  >
                    <Field label="Código de recuperación" error={error}>
                      <Input name="rec" autoFocus className="h-11 text-center font-mono uppercase tracking-widest" placeholder="XXXX-XXXX" />
                    </Field>
                    <Button type="submit" variant="primary" size="lg" className="w-full" loading={cargando}>
                      Verificar
                    </Button>
                  </form>
                ) : (
                  <CodigoOtp
                    cargando={cargando}
                    error={error}
                    onCompleto={(codigo) =>
                      correr(async () => {
                        await post('/auth/mfa/verificar', { token: paso.token, codigo });
                        await entrar();
                      })
                    }
                  />
                )}
              </div>
              <button
                className="mt-5 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setError(undefined);
                  setPaso({ ...paso, recuperacion: !paso.recuperacion });
                }}
              >
                {paso.recuperacion ? <KeyRound className="size-3.5" /> : <LifeBuoy className="size-3.5" />}
                {paso.recuperacion ? 'Usar el código de la aplicación' : '¿Perdió el acceso? Usar un código de recuperación'}
              </button>
            </>
          )}
        </div>
        <p className="text-[11px] text-muted-foreground">Acceso restringido a personal autorizado. Los intentos de ingreso quedan registrados.</p>
      </div>

      <div className="relative hidden overflow-hidden border-l bg-sidebar lg:block">
        <div
          className="absolute inset-0 opacity-[0.55] dark:opacity-30"
          style={{
            backgroundImage:
              'linear-gradient(var(--border) 1px, transparent 1px), linear-gradient(90deg, var(--border) 1px, transparent 1px)',
            backgroundSize: '32px 32px',
            maskImage: 'radial-gradient(ellipse at 60% 40%, black 20%, transparent 75%)',
          }}
        />
        <div className="relative flex h-full flex-col justify-center px-14">
          <p className="text-[11px] font-medium uppercase tracking-widest text-primary">Infraestructura · Redes · Seguridad electrónica · Data center</p>
          <h2 className="mt-4 max-w-md text-[28px] font-semibold leading-tight tracking-tight">Del relevamiento a la planilla aprobada, con cada costo trazable.</h2>
          <div className="mt-10 max-w-md space-y-3">
            {[
              ['Planillas versionadas', 'Cada aprobación queda congelada; los cambios generan una nueva versión.'],
              ['Catálogo maestro único', 'Bienes, servicios y precios por distribuidor reutilizables en todos los proyectos.'],
              ['Historial de costos', 'Sepa cuánto costó un equipo en cada proyecto, con qué distribuidor y en qué fecha.'],
            ].map(([t, d]) => (
              <div key={t} className="flex gap-3 rounded-xl border bg-card/80 p-4 shadow-xs backdrop-blur">
                <div className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-primary-soft text-primary-soft-foreground">
                  <Check className="size-3.5" />
                </div>
                <div>
                  <p className="text-[13px] font-medium">{t}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{d}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Pagina() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}
