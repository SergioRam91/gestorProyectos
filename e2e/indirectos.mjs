/**
 * Prueba de punta a punta (navegador real → Next → API → PostgreSQL) del módulo de gastos indirectos por proyecto:
 * catálogo, recursos con costo laboral, política de distribución, estimación desde la interfaz, integración con el
 * análisis (caso 8), etapa real, no ejecutado, comparación y consolidado.
 * Uso: E2E_SCRIPT=indirectos ./e2e/ejecutar.sh  · Capturas en e2e/capturas-indirectos/.
 * Datos: costo directo ₲100.000.000; recurso 8.000.000 / 160 h = 50.000 por hora.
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
const CAPTURAS = join(aqui, 'capturas-indirectos');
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

console.log(`\nPrueba E2E de gastos indirectos contra ${BASE}\n`);
const ids = {};
const concepto = (codigo) => ids.conceptos[codigo];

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

  await paso('Contexto por la API: recurso con costo laboral, política aprobada, proyecto con costo directo ₲100.000.000', async () => {
    const cat = await api('GET', '/indirectos/catalogo');
    afirmar(cat.map((c) => c.conceptos.length).join(',') === '9,8,12,8', 'catálogo sembrado 9/8/12/8');
    ids.conceptos = Object.fromEntries(cat.flatMap((c) => c.conceptos).map((c) => [c.codigo, c.id]));
    const deps = await api('GET', '/indirectos/departamentos');
    ids.recurso = (await api('POST', '/indirectos/recursos', { nombre: 'Ingeniera de preventa', puesto: 'Ingeniera', idDepartamento: deps.find((d) => d.codigo === 'ING').id })).id;
    const c = await api('POST', `/indirectos/recursos/${ids.recurso}/costos`, { vigenteDesde: '2026-01-01', costoLaboralMensual: '8000000', horasProductivas: '160', desglose: [{ concepto: 'Salario', importe: '6500000' }, { concepto: 'Cargas sociales y beneficios', importe: '1500000' }] });
    afirmar(c.costoHora === '50000', `costo por hora 50.000 (${c.costoHora})`);
    const pol = await api('POST', '/indirectos/politicas', { idConcepto: concepto('EST-01'), base: 'POOL_PERIODO', porcentaje: '10', montoPool: '20000000', vigenteDesde: '2026-01-01', descripcion: 'Administración general del período: 10 % por proyecto', documentoSustento: 'Acta de gerencia 2026-01' });
    await api('POST', `/indirectos/politicas/${pol.id}/aprobar`);
    const u = (await api('GET', '/maestros/unidades'))[0].id;
    const dist = (await api('POST', '/maestros/distribuidores', { razonSocial: 'Proveedor Local SA', ruc: '80077002-2' })).id;
    const bien = (await api('POST', '/componentes', { codigoComponente: 'EQ-IND', descripcion: 'Equipo', tipoComponente: 'BIEN', rubroCosto: 'BIEN', idUnidadMedida: u, costoUnitarioReferencia: '0', monedaReferencia: 'PYG' })).id;
    const alt = (await api('POST', `/componentes/${bien}/alternativas`, { idDistribuidor: dist, modalidad: 'DISTRIBUIDOR_LOCAL', moneda: 'PYG', precioBrutoOrigen: '1000000', ivaPrecio: { condicion: 'NO_GRAVADO', tasa: '0', modo: 'INCLUIDO' } })).id;
    const e = (await api('POST', '/empresas', { razonSocial: 'Cliente Indirectos SA', ruc: '80077001-1' })).id;
    ids.proyecto = (await api('POST', '/proyectos', { idEmpresa: e, nombre: 'Proyecto con gastos indirectos' })).id;
    ids.planilla = (await api('POST', `/proyectos/${ids.proyecto}/planillas`, { nombre: 'Costeo', tipoCambio: '7350', fuenteTipoCambio: 'BCP referencial' })).id;
    const it = (await api('POST', `/planillas/${ids.planilla}/items`, { descripcion: 'Suministro' })).items[0].id;
    await api('POST', `/items/${it}/componentes`, { idComponente: bien, idAlternativa: alt, cantidad: '100' });
  });

  await paso('Catálogo › Gastos indirectos: categorías, recursos con costo por hora y política aprobada (UI)', async () => {
    await page.goto(`${BASE}/catalogo/indirectos`);
    await page.getByText('Preventa e ingeniería · 12 conceptos').waitFor();
    await foto('catalogo-categorias', page, { fullPage: true });
    await page.getByRole('tab', { name: 'Recursos internos' }).click();
    await page.getByText('₲ 50.000 / h').or(page.getByText(/50\.000.*\/ h/)).first().waitFor();
    await foto('catalogo-recursos', page, { fullPage: true });
    await page.getByRole('tab', { name: 'Políticas de distribución' }).click();
    await page.getByText('Administración general del período: 10 % por proyecto', { exact: false }).waitFor();
    await foto('catalogo-politicas', page, { fullPage: true });
  });

  await paso('Estimación desde la interfaz: horas (caso 1: 30 h × 50.000 = 1.500.000)', async () => {
    await page.goto(`${BASE}/proyectos/${ids.proyecto}`);
    await page.getByRole('tab', { name: /Gastos indirectos/ }).click();
    await page.getByRole('button', { name: 'Agregar gasto' }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Categoría').selectOption({ label: 'Preventa e ingeniería' });
    await d.getByLabel('Concepto').selectOption({ index: 1 });
    await d.getByLabel('Descripción').fill('Relevamiento en sitio');
    await d.getByRole('button', { name: 'Agregar recurso' }).click();
    await d.getByLabel('Recurso').selectOption({ label: 'Ingeniera de preventa (Ingeniera)' });
    await d.getByLabel('Actividad').fill('Relevamiento técnico');
    await d.getByLabel('Horas').fill('30');
    await d.getByText(/Referencia: .*1\.500\.000/).waitFor();
    await foto('estimacion-formulario-horas', d);
    await d.getByRole('button', { name: 'Guardar' }).click();
    await d.waitFor({ state: 'detached' });
    await page.getByTestId('totales-indirectos').getByText('1.500.000').waitFor();
  });

  await paso('Casos 2 a 4: directo 1.200.000 y distribución 10 % de 20 M → total 4.700.000', async () => {
    await api('POST', `/proyectos/${ids.proyecto}/indirectos`, { idConcepto: concepto('LEG-07'), descripcion: 'Revisión del contrato', proveedor: 'Estudio jurídico', monto: '1200000', condicionTributaria: 'SIN_COMPROBANTE' });
    await api('POST', `/proyectos/${ids.proyecto}/indirectos`, { idConcepto: concepto('EST-01'), descripcion: 'Administración general asignada' });
    await api('POST', `/proyectos/${ids.proyecto}/indirectos`, { idConcepto: concepto('ADM-09'), descripcion: 'Impresiones y copias', monto: '3300000', condicionTributaria: 'IVA_INCLUIDO', tasaIva: '10' });
    const v = await api('GET', `/proyectos/${ids.proyecto}/indirectos`);
    afirmar(v.totales.estimado === '8000000.0000', `total estimado 8.000.000 (${v.totales.estimado})`);
    await page.reload();
    await page.getByRole('tab', { name: /Gastos indirectos/ }).click();
    await page.getByText('8.000.000').first().waitFor();
    await page.getByText('Relevamiento en sitio').click();
    await page.getByText('Administración general asignada').click();
    await page.getByText(/política v1/).waitFor();
    await foto('estimacion-detalle-desplegado', page, { fullPage: true });
  });

  await paso('Caso 8 en el análisis: 100.000.000 + 8.000.000 + imprevistos 3.000.000 = 111.000.000, indirectos separados', async () => {
    const a = await api('POST', `/proyectos/${ids.proyecto}/analisis`, { idPlanilla: ids.planilla, nombreEscenario: 'Esperado', tipoEscenario: 'ESPERADO', modoCalculo: 'UTILIDAD_DESEADA', moneda: 'PYG' });
    ids.analisis = a.id;
    await api('PATCH', `/analisis/${a.id}/configuracion`, {
      porcentajeAdminInterno: '0', porcentajeAdminExterno: '0', criterioUtilidad: 'NETO_SOBRE_PRECIO_NETO', porcentajeUtilidadDeseada: '20', tasaIva: '10',
      tratamientoCredito: 'SIN_CREDITO', metodoImprevistos: 'PORCENTAJE', porcentajeImprevistos: '3', retencionIvaAplica: false, porcentajeRetencionIva: '30', baseRetencionIva: 'IVA_DEBITO', rentaAplica: false, tasaRenta: '10',
      retencionDncpAplica: false, porcentajeRetencionDncp: '0.5', baseRetencionDncp: 'PRECIO_VENTA_NETO', tratamientoDncp: 'RETENCION_RECUPERABLE',
      escenarioPrecio: 'INTEGRAL',
    });
    const r = (await api('GET', `/analisis/${a.id}`)).resultado.detalle.resultado;
    afirmar(cerca(r.costos.costoBase, 108000000) && cerca(r.costos.costoAjustado, 111000000), `base ${r.costos.costoBase} · ajustado ${r.costos.costoAjustado}`);
    afirmar(cerca(r.precio.bruto, 152625000), `precio bruto 152.625.000 (${r.precio.bruto})`);
    await page.goto(`${BASE}/finanzas/${a.id}`);
    await page.getByTestId('indicadores').getByText('Gastos indirectos').waitFor();
    await page.locator('summary').getByText('Costos e imprevistos', { exact: true }).click();
    await page.getByText('Gastos indirectos del proyecto').first().waitFor();
    afirmar(!(await page.getByText('Los costos de la planilla cambiaron').count()), 'la planilla no figura como modificada');
    afirmar(!(await page.getByText(/administración interna \(% del precio bruto\) está activa/).count()), 'sin advertencia de administración con 0 %');
    await page.getByText('Costo económico base').first().waitFor();
    await page.getByTestId('indicadores-indirectos').getByText(/8 ?% del costo directo/).waitFor();
    await foto('analisis-indirectos-separados', page, { fullPage: true });
  });

  await paso('Escenarios de precio: directo 141.625.000 frente a integral 152.625.000 (diferencia 11.000.000)', async () => {
    const c = await api('GET', `/analisis/${ids.analisis}/escenarios`);
    afirmar(cerca(c.directo.precioBrutoRequerido, 141625000) && cerca(c.integral.precioBrutoRequerido, 152625000), `directo ${c.directo.precioBrutoRequerido} · integral ${c.integral.precioBrutoRequerido}`);
    afirmar(cerca(c.diferenciaPrecioBruto, 11000000), `diferencia ${c.diferenciaPrecioBruto}`);
    await page.goto(`${BASE}/finanzas/${ids.analisis}`);
    await page.getByRole('tab', { name: 'Escenarios de precio' }).click();
    const t = page.getByTestId('comparacion-escenarios');
    await t.getByText('Margen de contribución', { exact: true }).waitFor();
    await t.getByText('escenario del análisis').waitFor();
    await t.getByText(/11\.000\.000/).first().waitFor();
    await foto('analisis-escenarios-precio', page, { fullPage: true });
    await page.getByRole('tab', { name: 'Rentabilidad' }).click();
    await page.getByTestId('cascada').getByText('Resultado después de gastos indirectos').waitFor();
  });

  await paso('Etapa real: proyecto en ejecución, real 1.700.000 por la interfaz, no ejecutado y comparación', async () => {
    await api('PATCH', `/proyectos/${ids.proyecto}`, { estado: 'EN_EJECUCION' });
    await page.goto(`${BASE}/proyectos/${ids.proyecto}`);
    await page.getByRole('tab', { name: /Gastos indirectos/ }).click();
    await page.getByRole('tab', { name: 'Registro real' }).click();
    await page.getByText('Etapa real habilitada').waitFor();
    await page.getByRole('tabpanel').getByText('Relevamiento en sitio').click();
    await page.getByRole('button', { name: 'Registrar real' }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel(/Ingeniera de preventa · Relevamiento técnico/).fill('34');
    await d.getByRole('button', { name: 'Registrar real' }).click();
    await d.waitFor({ state: 'detached' });
    const v = await api('GET', `/proyectos/${ids.proyecto}/indirectos`);
    const g = (c) => v.gastos.find((x) => x.concepto.codigo === c);
    afirmar(g('PRE-01').real.importe === '1700000' && g('PRE-01').estimado.importe === '1500000', 'real 1.700.000 sin sobrescribir el estimado 1.500.000');
    await api('POST', `/indirectos/gastos/${g('LEG-07').id}/real`, { version: g('LEG-07').version, fecha: '2026-12-21', monto: '1500000', justificacion: 'Segunda revisión del contrato' });
    await api('POST', `/indirectos/gastos/${g('EST-01').id}/real`, { version: g('EST-01').version, fecha: '2026-12-22', monto: '2000000' });
    const n = await api('POST', `/indirectos/gastos/${g('ADM-09').id}/no-ejecutado`, { version: g('ADM-09').version, justificacion: 'No se requirieron impresiones' });
    afirmar(n.desviacion.porcentaje === '-100.00', 'no ejecutado: −100 %');
    await page.reload();
    await page.getByRole('tab', { name: /Gastos indirectos/ }).click();
    await page.getByRole('tab', { name: 'Comparación' }).click();
    const c = page.getByTestId('comparacion-indirectos');
    await c.getByText('Impresiones y copias: ₲ 3.300.000').waitFor();
    await foto('comparacion', page, { fullPage: true });
  });

  await paso('Consolidado por categoría, período, departamento y tipo de proyecto (UI)', async () => {
    await page.goto(`${BASE}/catalogo/indirectos`);
    await page.getByRole('tab', { name: 'Consolidado' }).click();
    await page.getByText('Por departamento (costo de horas)').waitFor();
    await page.getByRole('cell', { name: 'Ingeniería y preventa' }).waitFor();
    await foto('consolidado', page, { fullPage: true });
  });
} catch {
  await page.screenshot({ path: join(RESULTADOS, 'error-indirectos.png'), fullPage: true }).catch(() => {});
}

await navegador.close();
const fallidos = resultados.filter((r) => !r.ok);
if (erroresConsola.length) console.log(`\nErrores de JavaScript en el navegador:\n  ${erroresConsola.join('\n  ')}`);
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} pasos correctos · ${nFoto} capturas en e2e/capturas-indirectos/`);
process.exit(fallidos.length || erroresConsola.length ? 1 : 0);
