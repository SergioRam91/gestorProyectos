import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { authenticator } from 'otplib';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configurarApp } from '../../src/bootstrap';

export async function crearApp(): Promise<INestApplication> {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = configurarApp(mod.createNestApplication({ logger: ['error'] }));
  await app.init();
  return app;
}

/** Agente HTTP con cookies y la cabecera anti-CSRF que envía el frontend. */
export function cliente(app: INestApplication) {
  const agent = request.agent(app.getHttpServer());
  const h = { 'x-requested-with': 'erp-web' };
  return {
    agent,
    get: (url: string) => agent.get(`/api${url}`),
    post: (url: string, body?: object) => agent.post(`/api${url}`).set(h).send(body ?? {}),
    patch: (url: string, body?: object) => agent.patch(`/api${url}`).set(h).send(body ?? {}),
    put: (url: string, body?: object) => agent.put(`/api${url}`).set(h).send(body ?? {}),
    del: (url: string) => agent.delete(`/api${url}`).set(h),
  };
}
export type Cliente = ReturnType<typeof cliente>;

/** Genera un código TOTP desplazado n pasos de 30 s (para no reutilizar el mismo código). */
export function totp(secreto: string, pasos = 0) {
  const a = authenticator.clone({ epoch: Date.now() + pasos * 30_000 });
  return a.generate(secreto);
}

/**
 * Ingreso completo: contraseña + (enrolamiento o verificación) TOTP.
 * Devuelve el secreto TOTP (nuevo si enroló) y los códigos de recuperación.
 */
export async function ingresar(c: Cliente, email: string, password: string, secreto?: string, pasos = 0) {
  const login = await c.post('/auth/login', { email, password });
  if (login.status !== 200) throw new Error(`login ${login.status}: ${JSON.stringify(login.body)}`);
  if (login.body.paso === 'MFA_ENROLAR') {
    const en = await c.post('/auth/mfa/enrolar', { token: login.body.token });
    expect(en.status).toBe(200);
    expect(en.body.qr).toMatch(/^data:image\/png;base64,/);
    const act = await c.post('/auth/mfa/activar', { token: login.body.token, codigo: totp(en.body.secreto, pasos) });
    if (act.status !== 200) throw new Error(`activar ${act.status}: ${JSON.stringify(act.body)}`);
    return { secreto: en.body.secreto as string, codigos: act.body.codigosRecuperacion as string[] };
  }
  if (!secreto) throw new Error('Se requiere el secreto TOTP');
  const v = await c.post('/auth/mfa/verificar', { token: login.body.token, codigo: totp(secreto, pasos) });
  if (v.status !== 200) throw new Error(`verificar ${v.status}: ${JSON.stringify(v.body)}`);
  return { secreto, codigos: [] as string[] };
}
