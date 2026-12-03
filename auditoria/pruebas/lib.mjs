/**
 * Arnés de auditoría: casos con evidencia, verificación SQL independiente (psql, sin pasar
 * por el código de la aplicación) y registro de defectos.
 *
 * Estados: APROBADO | RECHAZADO | BLOQUEADO | NO EJECUTADO | PENDIENTE DE CORRECCIÓN
 * Un caso es RECHAZADO cuando alguna verificación falla (defecto del sistema).
 * Un error del propio arnés se marca ERROR_ARNES para que el auditor lo corrija (no es un resultado).
 */
import { execFileSync } from 'child_process';
import { readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

export const AQUI = dirname(fileURLToPath(import.meta.url));
export const RAIZ = resolve(AQUI, '../..');
export const EVID = join(RAIZ, 'auditoria', 'evidencias');
const req = createRequire(join(RAIZ, 'apps/api/package.json'));
export const { authenticator } = req('otplib');
export const ExcelJS = req('exceljs');
export const jwt = createRequire(join(RAIZ, 'node_modules/.pnpm/jsonwebtoken@9.0.2/node_modules/jsonwebtoken/package.json'))('jsonwebtoken');

export const ENV = Object.fromEntries(
  readFileSync(join(AQUI, '.entorno'), 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
export const API = process.env.AUDIT_API ?? 'http://localhost:4000/api';
export const WEB = process.env.AUDIT_WEB ?? 'http://localhost:3000';

// ------------------------------------------------------------------ SQL independiente
export function sql(q, ...params) {
  // Parámetros mediante variables psql (:'p1') para no concatenar texto
  const args = ['-At', '-F', '\t', '-v', 'ON_ERROR_STOP=1', ENV.DATABASE_URL.replace('?schema=public', '')];
  params.forEach((p, i) => args.push('-v', `p${i + 1}=${p}`));
  const out = execFileSync('psql', [...args], { input: q, encoding: 'utf8' });
  return out.trim() ? out.trim().split('\n').map((l) => l.split('\t')) : [];
}
export const sql1 = (q, ...p) => sql(q, ...p)[0]?.[0] ?? null;
/** Ejecuta SQL esperando error; devuelve el mensaje (o null si no falló). */
export function sqlError(q) {
  try {
    sql(q);
    return null;
  } catch (e) {
    return String(e.stderr ?? e.message).trim().split('\n')[0];
  }
}

// ------------------------------------------------------------------ cliente HTTP
let ipSecuencia = 10;
export class Cliente {
  constructor(nombre, { ip, base = API } = {}) {
    this.nombre = nombre;
    this.cookies = new Map();
    this.base = base;
    // Cada cliente simula una IP distinta (la API confía en X-Forwarded-For solo desde loopback)
    this.ip = ip ?? `10.66.${Math.floor(ipSecuencia / 250)}.${(ipSecuencia++ % 250) + 1}`;
    this.csrf = true;
  }
  cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  async req(metodo, ruta, body, { bin = false, headers = {} } = {}) {
    if (this.rotarIp) this.ip = `10.77.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}`;
    const h = { 'x-forwarded-for': this.ip, ...headers };
    if (this.csrf) h['x-requested-with'] = 'erp-web';
    if (this.cookies.size) h.cookie = this.cookieHeader();
    let cuerpo;
    if (body instanceof FormData) cuerpo = body;
    else if (body !== undefined) {
      h['content-type'] = 'application/json';
      cuerpo = typeof body === 'string' ? body : JSON.stringify(body);
    }
    const t0 = performance.now();
    const r = await fetch(this.base + ruta, { method: metodo, headers: h, body: cuerpo, redirect: 'manual' });
    const ms = performance.now() - t0;
    for (const c of r.headers.getSetCookie?.() ?? []) {
      const [par] = c.split(';');
      const [k, ...v] = par.split('=');
      const valor = v.join('=');
      if (/Expires=Thu, 01 Jan 1970/i.test(c) || valor === '') this.cookies.delete(k.trim());
      else this.cookies.set(k.trim(), valor);
    }
    let data;
    if (bin) data = Buffer.from(await r.arrayBuffer());
    else {
      const txt = await r.text();
      try {
        data = JSON.parse(txt);
      } catch {
        data = txt;
      }
    }
    return { status: r.status, body: data, headers: r.headers, ms, setCookie: r.headers.getSetCookie?.() ?? [] };
  }
  get = (r, o) => this.req('GET', r, undefined, o);
  post = (r, b, o) => this.req('POST', r, b ?? {}, o);
  patch = (r, b, o) => this.req('PATCH', r, b, o);
  put = (r, b, o) => this.req('PUT', r, b, o);
  del = (r, o) => this.req('DELETE', r, undefined, o);
}

export const totp = (secreto, pasos = 0) => authenticator.clone({ epoch: Date.now() + pasos * 30_000 }).generate(secreto);

/** Ingreso completo. Si el usuario no tiene MFA lo enrola; si debe cambiar contraseña, la cambia. */
export async function ingresar(c, email, password, { secreto, pasos = 0, nuevaPassword } = {}) {
  const l = await c.post('/auth/login', { email, password });
  if (l.status !== 200) throw new Error(`login ${email}: ${l.status} ${JSON.stringify(l.body)}`);
  let codigos = [];
  if (l.body.paso === 'MFA_ENROLAR') {
    const en = await c.post('/auth/mfa/enrolar', { token: l.body.token });
    secreto = en.body.secreto;
    const a = await c.post('/auth/mfa/activar', { token: l.body.token, codigo: totp(secreto, pasos) });
    if (a.status !== 200) throw new Error(`activar ${email}: ${a.status} ${JSON.stringify(a.body)}`);
    codigos = a.body.codigosRecuperacion;
  } else {
    const v = await c.post('/auth/mfa/verificar', { token: l.body.token, codigo: totp(secreto, pasos) });
    if (v.status !== 200) throw new Error(`verificar ${email}: ${v.status} ${JSON.stringify(v.body)}`);
  }
  if (nuevaPassword) {
    const p = await c.post('/auth/password', { actual: password, nueva: nuevaPassword, confirmacion: nuevaPassword });
    if (p.status !== 200) throw new Error(`password ${email}: ${p.status}`);
  }
  return { secreto, codigos };
}

// ------------------------------------------------------------------ registro de casos
export const casos = [];
export const defectos = [];
export class NoEjecutado extends Error {}
export class Bloqueado extends Error {}

export async function caso(id, modulo, requisito, descripcion, esperado, fn) {
  const verificaciones = [];
  const v = (cond, msg) => {
    verificaciones.push({ ok: !!cond, msg });
    return !!cond;
  };
  const reg = { id, modulo, requisito, descripcion, esperado, obtenido: '', estado: '', evidencia: '', defectos: [], ms: 0 };
  const t0 = performance.now();
  try {
    const r = (await fn(v)) ?? {};
    reg.obtenido = r.obtenido ?? '';
    reg.evidencia = r.evidencia ?? '';
    reg.defectos = r.defectos ?? [];
    const fallidas = verificaciones.filter((x) => !x.ok);
    reg.estado = r.estado ?? (fallidas.length ? 'RECHAZADO' : 'APROBADO');
    if (fallidas.length) reg.obtenido = `${reg.obtenido}${reg.obtenido ? ' | ' : ''}FALLA: ${fallidas.map((f) => f.msg).join('; ')}`;
  } catch (e) {
    if (e instanceof NoEjecutado) {
      reg.estado = 'NO EJECUTADO';
      reg.obtenido = e.message;
    } else if (e instanceof Bloqueado) {
      reg.estado = 'BLOQUEADO';
      reg.obtenido = e.message;
    } else {
      reg.estado = 'ERROR_ARNES';
      reg.obtenido = `${e.message}`.slice(0, 500);
    }
  }
  reg.ms = Math.round(performance.now() - t0);
  reg.verificaciones = verificaciones;
  casos.push(reg);
  const icono = { APROBADO: '✓', RECHAZADO: '✗', 'NO EJECUTADO': '–', BLOQUEADO: '■', ERROR_ARNES: '!' }[reg.estado] ?? '?';
  console.log(`${icono} ${id} ${descripcion.slice(0, 80)}${reg.estado !== 'APROBADO' ? ` → ${reg.estado}: ${reg.obtenido.slice(0, 220)}` : ''}`);
  return reg;
}

export function defecto(d) {
  defectos.push(d);
  return d.codigo;
}

export function guardar(nombre, extra = {}) {
  const archivo = join(EVID, `resultados-${nombre}.json`);
  writeFileSync(archivo, JSON.stringify({ fecha: new Date().toISOString(), casos, defectos, ...extra }, null, 2));
  const n = (e) => casos.filter((c) => c.estado === e).length;
  console.log(`\n${nombre}: ${casos.length} casos · ${n('APROBADO')} aprobados · ${n('RECHAZADO')} rechazados · ${n('NO EJECUTADO')} no ejecutados · ${n('BLOQUEADO')} bloqueados · ${n('ERROR_ARNES')} errores de arnés · ${defectos.length} defectos`);
}

export const resumen = (r) => `HTTP ${r.status} ${typeof r.body === 'object' ? JSON.stringify(r.body).slice(0, 160) : String(r.body).slice(0, 160)}`;
