/**
 * Inicia el sistema ya instalado: API (puerto 4000) y web (puerto 3000).
 *   node scripts/iniciar.mjs
 * Detener: Ctrl + C.
 */
import { spawn, spawnSync } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';
import { c, ES_WINDOWS, RAIZ } from './comun.mjs';

const faltantes = [
  ['apps/api/.env', 'configuración'],
  ['apps/api/dist/main.js', 'API compilada'],
  ['apps/web/.next/BUILD_ID', 'web compilada'],
].filter(([r]) => !existsSync(join(RAIZ, r)));
if (faltantes.length) {
  c.error(`Falta: ${faltantes.map(([, d]) => d).join(', ')}. Ejecute primero: node scripts/instalar.mjs`);
  process.exit(1);
}

// Aplica migraciones pendientes (p. ej. al actualizar a una versión nueva). Es idempotente y no destructivo.
const migrar = spawnSync('corepack', ['pnpm', '--filter', '@erp/api', 'exec', 'prisma', 'migrate', 'deploy'], {
  cwd: RAIZ,
  shell: ES_WINDOWS,
  encoding: 'utf8',
  env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
});
if (migrar.status !== 0) {
  c.error('No se pudieron aplicar las migraciones de la base de datos:');
  console.error(migrar.stdout, migrar.stderr);
  process.exit(1);
}
if (/applied|aplicad/i.test(migrar.stdout ?? '')) c.ok('Base de datos actualizada (migraciones aplicadas)');

const procesos = [];
function lanzar(nombre, color, cmd, args, cwd) {
  const p = spawn(cmd, args, { cwd: join(RAIZ, cwd), shell: ES_WINDOWS, env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' } });
  const prefijo = `\x1b[${color}m[${nombre}]\x1b[0m `;
  const escribir = (d) => d.toString().split(/\r?\n/).filter(Boolean).forEach((l) => console.log(prefijo + l));
  p.stdout.on('data', escribir);
  p.stderr.on('data', escribir);
  p.on('exit', (code) => {
    if (code && !cerrando) {
      c.error(`${nombre} se detuvo (código ${code}). Revise los mensajes de arriba.`);
      cerrar(code);
    }
  });
  procesos.push(p);
}

let cerrando = false;
function cerrar(code = 0) {
  cerrando = true;
  for (const p of procesos) p.kill();
  setTimeout(() => process.exit(code), 500);
}
process.on('SIGINT', () => cerrar());
process.on('SIGTERM', () => cerrar());

lanzar('api', '36', 'node', ['dist/main.js'], 'apps/api');
// El punto de entrada público fija la IP real del cliente (DEF-007); Next escucha solo en 127.0.0.1:3101
lanzar('web', '35', 'node', ['servidor-seguro.mjs', 'corepack', 'pnpm', 'exec', 'next', 'start', '-p', '3101', '-H', '127.0.0.1'], 'apps/web');

setTimeout(async () => {
  try {
    const r = await fetch('http://localhost:3000/api/salud');
    if (r.ok) console.log('\n\x1b[32m\x1b[1mSistema en marcha → http://localhost:3000\x1b[0m   (Ctrl + C para detener)\n');
  } catch {
    c.aviso('Todavía iniciando… abra http://localhost:3000 en unos segundos.');
  }
}, 6000);
