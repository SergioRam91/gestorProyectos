import { spawn } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
export const ES_WINDOWS = process.platform === 'win32';

export const c = {
  ok: (t) => console.log(`\x1b[32m✔\x1b[0m ${t}`),
  paso: (t) => console.log(`\n\x1b[1m\x1b[34m▶ ${t}\x1b[0m`),
  aviso: (t) => console.log(`\x1b[33m!\x1b[0m ${t}`),
  error: (t) => console.error(`\x1b[31m✖ ${t}\x1b[0m`),
};

/** Ejecuta un comando mostrando su salida; rechaza si termina con error. */
export function correr(cmd, args, opciones = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: RAIZ, stdio: 'inherit', shell: ES_WINDOWS, ...opciones });
    p.on('error', reject);
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(' ')} terminó con código ${code}`))));
  });
}

/** pnpm a través de corepack (viene con Node): no hace falta instalar pnpm aparte. */
export const pnpm = (args, opciones) => correr('corepack', ['pnpm', ...args], opciones);

export function leerEnv(ruta) {
  if (!existsSync(ruta)) return {};
  return Object.fromEntries(
    readFileSync(ruta, 'utf8')
      .split(/\r?\n/)
      .filter((l) => l.trim() && !l.trim().startsWith('#') && l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
  );
}
