/**
 * Prueba de punta a punta (navegador real → Next → API → PostgreSQL) del catálogo de recursos, los servicios por
 * recursos y la planilla flexible: alta de recursos y costos (UI), composición del servicio, línea de recurso directo,
 * composición editable en la planilla, controles de duplicación y escenarios de precio.
 * Uso: E2E_SCRIPT=recursos ./e2e/ejecutar.sh  · Capturas en e2e/capturas-recursos/.
 * Datos: ingeniero 28.800.000 / 160 h = 180.000 por hora (caso A: 62.500 × 40 = 2.500.000 con otro recurso).
 */
import { createRequire } from 'module';
import { mkdirSync, rmSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const aqui = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { authenticator } = require(resolve(aqui, '../apps/api/node_modules/otplib'));

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@erp.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) throw new Error('Defina ADMIN_PASSWORD');
const CAPTURAS = join(aqui, 'capturas-recursos');
const RESULTADOS = join(aqui, 'test-results');
rmSync(CAPTURAS, { recursive: true, force: true });
mkdirSync(CAPTURAS, { recursive: true });
mkdirSync(RESULTADOS, { recursive: true });

let nFoto = 0;
const resultados = [];
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const cerca = (a, b, tol = 0.005) => Math.abs(Number(a) - Number(b)) <= tol;

async function paso(nombre, fn) {
  const t = Date.now();
  try {
    await fn();
    resultados.push({ nombre, ok: true });
    console.log(`  ✓ ${nombre} (${Date.now() - t} ms)`);
  } catch (e) {
    resultados.push({ nombre, ok: false, error: e.message });
    console.log(`  ✗ ${nombre}\n      ${e.message.split('\n').slice(0, 4).join('\n      ')}`);
    throw e;
  }
}
function afirmar(cond, msg) {
  if (!cond) throw new Error(`Falló: ${msg}`);
}

const navegador = await chromium.launch();
const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'es-PY', colorScheme: 'light' });
const page = await ctx.newPage();
page.setDefaultTimeout(15_000);
const erroresConsola = [];
page.on('pageerror', (e) => erroresConsola.push(e.message));

async function foto(nombre, objetivo = page, opciones = {}) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await esperar(300);
  await objetivo.screenshot({ path: join(CAPTURAS, `${String(++nFoto).padStart(2, '0')}-${nombre}.png`), ...opciones });
}

async function api(metodo, url, body) {
  const r = await page.request.fetch(`${BASE}/api${url}`, {
    method: metodo,
    headers: { 'x-requested-with': 'erp-web', 'content-type': 'application/json' },
    data: body ? JSON.stringify(body) : undefined,
  });
  const json = await r.json().catch(() => null);
  if (!r.ok()) throw new Error(`${metodo} ${url} → ${r.status()}: ${json?.message}`);
  return json;
}

console.log(`\nPrueba E2E de recursos contra ${BASE}\n`);
const ids = {};

try {
  await paso('Ingreso del administrador (enrolamiento TOTP)', async () => {
    await page.goto(`${BASE}/login`);
    await page.getByLabel('Correo').fill(ADMIN_EMAIL);
    await page.getByLabel('Contraseña').fill(ADMIN_PASSWORD);
    await page.getByRole('button', { name: 'Continuar' }).click();
    await page.getByText('Configure su autenticador').waitFor();
    const secreto = (await page.locator('code').innerText()).trim();
    await page.getByLabel('Código de verificación').fill(authenticator.generate(secreto));
    await page.getByTestId('codigos-recuperacion').waitFor();
    await page.getByRole('button', { name: 'Ya los guardé, continuar' }).click();
    await page.waitForURL('**/dashboard');
  });

  await paso('Contexto por la API: recursos con costo, servicio por recursos y proyecto con planilla', async () => {
    const un = Object.fromEntries((await api('GET', '/maestros/unidades')).map((u) => [u.abreviatura, u.id]));
    ids.un = un;
    await api('POST', '/tipos-cambio', { fecha: '2026-01-02', valor: '7350', fuente: 'BCP referencial' });
    ids.ing = (await api('POST', '/recursos', { codigo: 'RH-ING', tipo: 'HUMANO', nombre: 'Ingeniero de implementación' })).id;
    const c = await api('POST', `/recursos/${ids.ing}/costos`, { vigenteDesde: '2026-01-01', moneda: 'PYG', costoLaboralMensual: '28800000', horasProductivas: '160' });
    afirmar(c.costoHora === '180000', `costo por hora 180.000 (${c.costoHora})`);
    ids.viat = (await api('POST', '/recursos', { codigo: 'RO-VIAT', tipo: 'OPERATIVO', nombre: 'Viático por día', idUnidadMedida: un['día'], rubroCosto: 'VIATICOS', condicionIva: 'NO_GRAVADO' })).id;
    await api('POST', `/recursos/${ids.viat}/costos`, { vigenteDesde: '2026-01-01', moneda: 'PYG', costoUnitario: '294000' });
    ids.srv = (await api('POST', '/componentes', { codigoComponente: 'SRV-IMPL', descripcion: 'Implementación en sitio', tipoComponente: 'SERVICIO', modoCosto: 'POR_RECURSOS', idUnidadMedida: un.gl })).id;
    await api('PUT', `/componentes/${ids.srv}/recursos`, { recursos: [{ idRecurso: ids.ing, cantidad: '8' }, { idRecurso: ids.viat, cantidad: '1' }] });
    const e = (await api('POST', '/empresas', { razonSocial: 'Cliente Recursos SA', ruc: '80088001-1' })).id;
    ids.proyecto = (await api('POST', '/proyectos', { idEmpresa: e, nombre: 'Proyecto con recursos' })).id;
    ids.planilla = (await api('POST', `/proyectos/${ids.proyecto}/planillas`, { nombre: 'Costeo', tipoCambio: '7350', fuenteTipoCambio: 'BCP referencial' })).id;
    const p = await api('POST', `/planillas/${ids.planilla}/items`, { descripcion: 'Implementación' });
    ids.item = p.items[0].id;
    const q = await api('POST', `/items/${ids.item}/componentes`, { idComponente: ids.srv, cantidad: '1' });
    const l = q.items[0].componentes[0];
    // 8 h × 180.000 + 294.000 = 1.734.000 Gs → / 7.350 = 235,918367 USD
    afirmar(l.recursos.length === 2 && cerca(l.costoTotalLocal, 1734000, 1), `servicio copiado a la planilla: ${l.costoTotalLocal}`);
  });

  await paso('Catálogo › Recursos: alta de un recurso técnico y registro de su costo (UI)', async () => {
    await page.goto(`${BASE}/catalogo/recursos`);
    await page.locator('[data-recurso="RH-ING"]').getByText('₲ 180.000 / h').or(page.locator('[data-recurso="RH-ING"]').getByText(/180\.000.*\/ h/)).first().waitFor();
    await page.getByRole('button', { name: 'Nuevo recurso' }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Tipo de recurso').selectOption('TECNICO');
    await d.getByLabel('Código').fill('RT-FUS');
    await d.getByLabel('Nombre').fill('Fusionadora de fibra (uso por día)');
    await d.getByLabel('Unidad de costo').selectOption(String(ids.un['día']));
    await d.getByRole('button', { name: 'Guardar' }).click();
    await page.getByText('Recurso guardado').waitFor();
    const fila = page.locator('[data-recurso="RT-FUS"]');
    await fila.getByText('Sin costo vigente').waitFor();
    await fila.getByRole('button', { name: 'Nuevo costo' }).click();
    await page.getByRole('dialog').getByLabel(/Costo por/).fill('62500');
    await page.getByRole('dialog').getByRole('button', { name: 'Registrar' }).click();
    await fila.getByText(/62\.500/).first().waitFor();
    await foto('catalogo-recursos', page, { fullPage: true });
  });

  await paso('Ficha del servicio: composición con recursos del catálogo', async () => {
    await page.goto(`${BASE}/catalogo/componentes/${ids.srv}`);
    await page.getByText('Recursos del servicio').first().waitFor();
    await page.getByText('Ingeniero de implementación').first().waitFor();
    await foto('servicio-por-recursos', page, { fullPage: true });
  });

  await paso('Planilla: línea de recurso directo (caso A: 40 días × 62.500 = 2.500.000) desde la interfaz', async () => {
    await page.goto(`${BASE}/planillas/${ids.planilla}`);
    await page.getByRole('button', { name: 'Agregar recurso', exact: true }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Buscar recurso').fill('RT-FUS');
    await d.getByRole('button').filter({ hasText: 'RT-FUS' }).click();
    await d.getByLabel(/Cantidad/).fill('40');
    await d.getByRole('button', { name: 'Agregar' }).click();
    await page.getByText('Recurso agregado').waitFor();
    const p = await api('GET', `/planillas/${ids.planilla}`);
    const r = p.items[0].componentes.find((x) => x.tipoLinea === 'RECURSO');
    afirmar(r && cerca(r.costoTotalLocal, 2500000, 1), `línea de recurso 2.500.000 Gs (${r?.costoTotalLocal})`);
    await page.getByText('Técnico / herramienta · costo directo').waitFor();
  });

  await paso('Composición del servicio editable en la planilla: cantidad, quitar y restaurar (sin tocar el catálogo)', async () => {
    await page.getByRole('button', { name: 'Ver recursos' }).click();
    await page.getByLabel('Cantidad de RH-ING').fill('10');
    await page.getByLabel('Cantidad de RH-ING').press('Enter');
    await page.getByText('estándar 8').waitFor();
    await page.getByRole('button', { name: 'Quitar RO-VIAT del servicio' }).click();
    await page.getByText('Quitado', { exact: true }).waitFor();
    let l = (await api('GET', `/planillas/${ids.planilla}`)).items[0].componentes.find((x) => x.tipoLinea === 'COMPONENTE');
    afirmar(cerca(l.costoTotalLocal, 1800000, 1), `10 h × 180.000 sin viático = 1.800.000 (${l.costoTotalLocal})`);
    await page.getByRole('button', { name: 'Restaurar RO-VIAT' }).click();
    await page.getByRole('button', { name: 'Quitar RO-VIAT del servicio' }).waitFor();
    l = (await api('GET', `/planillas/${ids.planilla}`)).items[0].componentes.find((x) => x.tipoLinea === 'COMPONENTE');
    afirmar(cerca(l.costoTotalLocal, 2094000, 1), `restaurado: 1.800.000 + 294.000 = 2.094.000 (${l.costoTotalLocal})`);
    const ficha = await api('GET', `/componentes/${ids.srv}`);
    afirmar(ficha.recursos.find((x) => x.idRecursoInterno === ids.ing).cantidad === '8', 'la composición estándar del catálogo sigue en 8 h');
    await page.getByText('personalizado').first().waitFor();
    await foto('planilla-flexible', page, { fullPage: true });
  });

  await paso('Controles de duplicación: recurso directo que también está en el servicio y horas directas e indirectas', async () => {
    await api('POST', `/items/${ids.item}/recursos`, { idRecurso: ids.viat, cantidad: '2' });
    const cat = await api('GET', '/indirectos/catalogo');
    const pre = cat.flatMap((c) => c.conceptos).find((c) => c.codigo === 'PRE-01');
    const g = await api('POST', `/proyectos/${ids.proyecto}/indirectos`, { idConcepto: pre.id, descripcion: 'Relevamiento técnico', horas: [{ idRecurso: ids.ing, actividad: 'Relevamiento', horas: '6' }] });
    afirmar(g.gasto.revision.estado === 'PENDIENTE', `gasto indirecto en revisión por duplicación (${g.gasto.revision.estado})`);
    await page.reload();
    await page.getByText('Posibles duplicaciones de costo').waitFor();
    await page.getByText(/también recurso del servicio SRV-IMPL/).waitFor();
    await page.getByText(/tiene horas directas en la planilla y horas indirectas/).waitFor();
    await foto('planilla-duplicaciones', page, { fullPage: true });
  });
} catch {
  await page.screenshot({ path: join(RESULTADOS, 'error-recursos.png'), fullPage: true }).catch(() => {});
}

await navegador.close();
const fallidos = resultados.filter((r) => !r.ok);
if (erroresConsola.length) console.log(`\nErrores de JavaScript en el navegador:\n  ${erroresConsola.join('\n  ')}`);
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} pasos correctos · ${nFoto} capturas en e2e/capturas-recursos/`);
process.exit(fallidos.length || erroresConsola.length ? 1 : 0);
