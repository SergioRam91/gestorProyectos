/** Ejecuta la suite funcional completa sobre la base erp_auditoria. */
import { writeFileSync } from 'fs';
import { join } from 'path';
import { EVID, guardar } from './lib.mjs';
import { moduloA, moduloB, moduloC, preparar } from './func-core.mjs';
import { moduloD, moduloE } from './func-seguridad.mjs';

const ctx = {};
const solo = process.argv[2]?.split(',');
const mods = { A: moduloA, B: moduloB, C: moduloC, D: moduloD, E: moduloE };
try {
  const extra = await import('./func-costeo.mjs').catch(() => ({}));
  Object.assign(mods, extra.modulos ?? {});
} catch {}
await preparar(ctx);
for (const [k, fn] of Object.entries(mods)) {
  if (solo && !solo.includes(k)) continue;
  console.log(`\n── Módulo ${k}`);
  await fn(ctx);
}
writeFileSync(join(EVID, 'contexto-funcional.json'), JSON.stringify(ctx, (k, v) => (v && v.constructor?.name === 'Cliente' ? { ip: v.ip } : v), 2));
guardar('funcional');
