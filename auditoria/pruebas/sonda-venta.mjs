/** Sonda: estado visible del selector de venta tras crear una venta desde el formulario de proyecto. */
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { join } from 'path';
import { EVID, RAIZ, totp, WEB, sql1 } from './lib.mjs';
const { chromium } = createRequire(join(RAIZ, 'e2e/aceptacion.mjs'))('playwright');
const ctxF = JSON.parse(readFileSync(join(EVID, 'contexto-funcional.json'), 'utf8'));
const b = await chromium.launch();
const p = await (await b.newContext()).newPage();
await p.goto(`${WEB}/login`);
await p.getByLabel('Correo').fill('admin@auditoria.test');
await p.getByLabel('Contraseña').fill('Auditoria-Admin-2026');
await p.getByRole('button', { name: 'Continuar' }).click();
await p.getByLabel('Código de verificación').fill(totp(ctxF.secretos.admin, 0));
// el formulario envía al completar los 6 dígitos
await p.waitForURL(/dashboard/);
await p.goto(`${WEB}/proyectos`);
await p.getByRole('button', { name: 'Nuevo proyecto' }).click();
const d = p.getByRole('dialog').first();
await d.getByLabel('Empresa').selectOption({ label: 'Flujo Uno SA' });
await d.getByLabel('Nombre del proyecto').fill('Sonda venta');
await d.getByRole('button', { name: 'Nueva venta' }).click();
const dv = p.getByRole('dialog').last();
await dv.getByLabel('Tipo').selectOption({ label: 'Venta privada' });
await dv.getByLabel('Nombre del proceso').fill('Venta sonda');
await dv.getByRole('button', { name: 'Guardar' }).click();
const sel = d.getByLabel('Venta o licitación');
const lectura = [];
for (const ms of [300, 1000, 3000, 6000]) {
  await p.waitForTimeout(ms - (lectura.at(-1)?.ms ?? 0));
  lectura.push({ ms, visible: await sel.evaluate((s) => s.options[s.selectedIndex]?.text), valor: await sel.inputValue(), opcion: await sel.locator('option', { hasText: 'Venta sonda' }).count() });
}
await p.screenshot({ path: join(EVID, 'ui', 'SONDA-venta-selector.png') });
await d.getByRole('button', { name: 'Crear proyecto' }).click();
await p.waitForURL(/\/proyectos\/\d+$/);
const id = p.url().split('/').pop();
console.log(JSON.stringify({ lectura, ventaEnBD: sql1(`SELECT coalesce(v.nombre_proceso,'(sin venta)') FROM proyecto p LEFT JOIN venta v USING(id_venta) WHERE id_proyecto=:'p1'`, id) }));
await b.close();
