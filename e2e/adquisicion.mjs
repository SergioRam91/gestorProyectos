/**
 * Prueba de punta a punta (navegador real → Next → API → PostgreSQL) del costo de adquisición por
 * alternativas, su uso en la planilla y el análisis financiero a nivel de proyecto.
 *
 * Requisitos: API y web levantadas sobre una base RECIÉN preparada (e2e/preparar-bd.sh): el admin
 * semilla todavía no enroló el doble factor. Uso: node e2e/adquisicion.mjs
 * Capturas en e2e/capturas-adquisicion/.
 *
 * Datos (USD, planilla con TC 7.300):
 *   Alternativa "EXW Miami" (importación directa) cargada por el formulario:
 *     precio 1.000 no gravado + flete 120 (confirmado) + seguro 1,5 % del precio = 15 (estimado)
 *     + IVA de importación = CIF × 10 % = 113,50
 *     → costo total 1.248,50 · IVA contenido 113,50 · estimado 15 (sin pedir crédito fiscal)
 *   Alternativa "Distribuidor local" (API): 1.400 con IVA 10 % incluido
 *     → costo total 1.400 · IVA contenido 127,272727
 *   El crédito fiscal se proyecta en el análisis del proyecto (100 % del IVA contenido en este escenario).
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
const CAPTURAS = join(aqui, 'capturas-adquisicion');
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

console.log(`\nPrueba E2E de adquisición y análisis por proyecto contra ${BASE}\n`);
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

  await paso('Datos de contexto: proveedores y componente', async () => {
    const un = Object.fromEntries((await api('GET', '/maestros/unidades')).map((u) => [u.abreviatura, u.id]));
    const pais = Object.fromEntries((await api('GET', '/maestros/paises')).map((u) => [u.codigo, u.id]));
    ids.global = (await api('POST', '/maestros/distribuidores', { razonSocial: 'Global Networks LLC', ruc: '80031415-9' })).id;
    ids.local = (await api('POST', '/maestros/distribuidores', { razonSocial: 'Redes Locales SA', ruc: '80027182-8' })).id;
    ids.comp = (await api('POST', '/componentes', {
      codigoComponente: 'SW-48P', descripcion: 'Switch 48 puertos PoE+ 740 W', tipoComponente: 'BIEN', costoUnitarioReferencia: '1300',
      idUnidadMedida: un.u, idPaisProcedencia: pais.US, condicionIva: 'GRAVADO', tasaIva: '10',
    })).id;
  });

  const dialogo = page.getByRole('dialog');
  const concepto = (i) => dialogo.locator('li').filter({ has: page.getByRole('button', { name: 'Quitar concepto' }) }).nth(i);

  await paso('Formulario de adquisición simplificado (7 secciones, sin crédito fiscal): importación directa EXW', async () => {
    await page.goto(`${BASE}/catalogo/componentes/${ids.comp}`);
    await page.getByRole('button', { name: 'Nueva alternativa' }).click();
    for (const t of ['Datos generales del componente', 'Proveedor', 'Modalidad de adquisición', 'Condiciones comerciales e Incoterm', 'Precio bruto', 'Costos de importación y nacionalización', 'Resultado del costo total de adquisición']) {
      await dialogo.getByRole('heading', { name: t, exact: true }).waitFor();
    }
    afirmar((await dialogo.getByRole('heading', { name: 'Tratamiento tributario' }).count()) === 0, 'sin sección de tratamiento tributario');
    afirmar((await dialogo.getByText(/Crédito fiscal|% acreditable/).count()) === 0, 'el formulario no pide crédito fiscal');
    await dialogo.getByRole('combobox', { name: 'Proveedor', exact: true }).selectOption({ label: 'Global Networks LLC' });
    await dialogo.getByLabel('Nombre de la alternativa').fill('EXW Miami');
    await dialogo.locator('input[type=radio][value=IMPORTACION_DIRECTA]').check({ force: true });
    await dialogo.getByRole('combobox', { name: 'Incoterm', exact: true }).selectOption('EXW');
    await dialogo.getByLabel('Lugar convenido').fill('Miami, FL');
    await dialogo.getByLabel('Precio bruto de origen').fill('1000');
    await dialogo.getByLabel('IVA del precio').selectOption('NO_GRAVADO');

    // 1) Flete internacional: importe manual confirmado
    await dialogo.getByRole('button', { name: 'Agregar concepto' }).click();
    await concepto(0).getByLabel(/^Concepto/).fill('Flete aéreo Miami – Asunción');
    await concepto(0).getByLabel('Importe').fill('120');
    await concepto(0).getByLabel('Estado').selectOption('CONFIRMADO');
    await concepto(0).getByLabel('Documento de respaldo').fill('Cotización courier 4411');
    // 2) Seguro: 1,5 % del precio de origen, estimado
    await dialogo.getByRole('button', { name: 'Agregar concepto' }).click();
    await concepto(1).getByLabel(/^Concepto/).fill('Seguro internacional');
    await concepto(1).getByLabel('Categoría').selectOption('SEGURO_INTERNACIONAL');
    await concepto(1).getByLabel('Cálculo').selectOption('PORCENTAJE_BASE');
    await concepto(1).getByLabel('Porcentaje %').fill('1.5');
    await concepto(1).getByLabel('Base').selectOption('PRECIO_ORIGEN');
    // 3) IVA de importación por fórmula sobre el CIF (sin indicar acreditabilidad)
    await dialogo.getByRole('button', { name: 'Agregar concepto' }).click();
    await concepto(2).getByLabel(/^Concepto/).fill('IVA de importación');
    await concepto(2).getByLabel('Categoría').selectOption('IVA_IMPORTACION');
    await concepto(2).getByLabel('Cálculo').selectOption('FORMULA');
    await concepto(2).getByLabel('Fórmula').fill('CIF * 10 / 100');
    await concepto(2).getByLabel('Estado').selectOption('CONFIRMADO');

    // Resultado en vivo calculado por el servidor
    const resultado = dialogo.locator('section[aria-labelledby="sec-7"]');
    await resultado.getByText('US$ 1.248,50').waitFor();
    await resultado.getByText('US$ 113,50').first().waitFor(); // IVA contenido, conservado para el análisis
    await resultado.getByText(/El crédito fiscal no se carga aquí/).waitFor();
    await concepto(2).getByText('US$ 113,50').first().waitFor();
    await concepto(1).getByText('US$ 15,00').first().waitFor();

    // Sugerencia del 35 %: referencia editable que NO se suma al detalle
    await dialogo.getByRole('button', { name: 'Sugerir porcentaje' }).click();
    await page.getByText(/Sugerencia aplicada: 35/).waitFor();
    afirmar((await dialogo.getByLabel('% de estimación').inputValue()).startsWith('35'), 'porcentaje sugerido en el campo');
    await resultado.getByText(/Estimación de referencia \(35(\.0+)? %\).*No se suma/).waitFor();
    await resultado.getByText('US$ 1.248,50').waitFor();

    // Estimación por importe fijo: reemplaza al detalle (no se suman ambos); luego se vuelve al detalle real
    await dialogo.getByRole('combobox', { name: 'Método', exact: true }).selectOption('ESTIMACION_IMPORTE_FIJO');
    await dialogo.getByLabel(/^Importe estimado/).fill('300');
    await resultado.getByText('US$ 1.300,00').waitFor(); // 1.000 + 300
    await resultado.getByText(/importe fijo/).first().waitFor();
    await foto('formulario-estimacion-importe-fijo', dialogo);
    await dialogo.getByRole('combobox', { name: 'Método', exact: true }).selectOption('DETALLADO');
    await resultado.getByText('US$ 1.248,50').waitFor();

    const cuerpo = dialogo.locator('form#form-alternativa');
    await cuerpo.evaluate((el) => el.closest('[class*="overflow"]')?.scrollTo(0, 0));
    await foto('formulario-secciones-1-5', dialogo);
    await dialogo.locator('section[aria-labelledby="sec-6"]').scrollIntoViewIfNeeded();
    await foto('formulario-composicion', dialogo);
    await resultado.scrollIntoViewIfNeeded();
    await foto('formulario-resultado', dialogo);

    await dialogo.getByRole('button', { name: 'Guardar alternativa' }).click();
    await page.getByText('Alternativa registrada').waitFor();
    const [alt] = await api('GET', `/componentes/${ids.comp}/alternativas`);
    ids.altExw = alt.id;
    afirmar(alt.modalidad === 'IMPORTACION_DIRECTA' && alt.codigoIncoterm === 'EXW', 'modalidad e Incoterm persistidos');
    afirmar(cerca(alt.costoAdquisicion, 1248.5) && cerca(alt.ivaAdicional, 0) && cerca(Number(alt.ivaContenido) + Number(alt.ivaAdicional), 113.5) && cerca(alt.creditoReconocido, 0), `importes persistidos (${alt.costoAdquisicion}/${alt.ivaContenido}/${alt.creditoReconocido})`);
    afirmar(alt.ivaAcreditabilidad === 'NO_DEFINIDA' && alt.metodoCostos === 'DETALLADO', 'sin crédito cargado en la adquisición');
    afirmar(alt.conceptos.length === 3 && alt.preferida, 'tres conceptos y preferida por ser la primera');
  });

  await paso('Segunda alternativa (distribuidor local) y listado comparativo', async () => {
    const a = await api('POST', `/componentes/${ids.comp}/alternativas`, {
      idDistribuidor: ids.local, nombre: 'Distribuidor local', modalidad: 'DISTRIBUIDOR_LOCAL', moneda: 'USD', precioBrutoOrigen: '1400',
      ivaPrecio: { condicion: 'GRAVADO', tasa: '10', modo: 'INCLUIDO' },
    });
    ids.altLocal = a.id;
    afirmar(cerca(a.costoAdquisicion, 1400) && cerca(a.ivaContenido, 127.272727, 0.000001), 'costo total e IVA contenido de la alternativa local');
    await page.reload();
    await page.getByText('Distribuidor local').first().waitFor();
    await page.getByText('EXW Miami').first().waitFor();
    await foto('ficha-alternativas', page, { fullPage: true });
    // Reabrir para edición conserva el detalle
    await page.getByRole('button', { name: 'Editar EXW Miami' }).click();
    await dialogo.locator('section[aria-labelledby="sec-7"]').getByText('US$ 1.248,50').waitFor();
    afirmar((await concepto(2).getByLabel('Fórmula').inputValue()) === 'CIF * 10 / 100', 'fórmula conservada');
    await dialogo.getByRole('button', { name: 'Cancelar' }).click();
  });

  await paso('Planilla: elegir la alternativa al agregar; costo total de adquisición; calidad del costo', async () => {
    const e = await api('POST', '/empresas', { razonSocial: 'Cooperativa de Prueba Ltda.', ruc: '80044444-4' });
    ids.proyecto = (await api('POST', '/proyectos', { idEmpresa: e.id, nombre: 'Red de sucursales' })).id;
    const pl = await api('POST', `/proyectos/${ids.proyecto}/planillas`, { nombre: 'Costeo de red', tipoCambio: '7300' });
    ids.planilla = pl.id;
    await api('POST', `/planillas/${pl.id}/items`, { descripcion: 'Conmutación de acceso' });
    await page.goto(`${BASE}/planillas/${pl.id}`);
    await page.getByRole('button', { name: 'Agregar componente' }).first().click();
    await page.getByLabel('Buscar componente').fill('SW-48P');
    await page.getByRole('option').filter({ hasText: 'SW-48P' }).first().click();
    const opciones = dialogo.locator('fieldset label');
    await opciones.filter({ hasText: 'EXW Miami' }).waitFor();
    afirmar((await opciones.count()) === 3, 'dos alternativas + costo de referencia');
    afirmar(await opciones.filter({ hasText: 'EXW Miami' }).locator('input').isChecked(), 'preferida seleccionada por defecto');
    await dialogo.getByLabel('Cantidad (u)').fill('2');
    await foto('agregar-componente-alternativas', dialogo);
    await dialogo.getByRole('button', { name: 'Agregar', exact: true }).click();
    await page.getByText('Componente agregado').waitFor();

    const p = await api('GET', `/planillas/${pl.id}`);
    const l = p.items[0].componentes[0];
    afirmar(l.idAlternativa === ids.altExw, 'línea con la alternativa elegida');
    afirmar(cerca(p.costoEjecucion, 2497) && cerca(p.ivaIncluido, 227), `costo total e IVA contenido (${p.costoEjecucion}/${p.ivaIncluido})`);
    afirmar(cerca(p.costoEstimado, 30) && cerca(p.costoConfirmado, 2467), `calidad del costo (${p.costoConfirmado}/${p.costoEstimado})`);
    await page.getByText('2.497,00').first().waitFor();
    afirmar((await page.getByRole('columnheader', { name: /económico/i }).count()) === 0, 'la planilla no muestra costo económico ni crédito');
    await page.getByText('Calidad del costo').waitFor();
    await foto('planilla-columnas-calidad', page, { fullPage: true });

    // Detalle congelado de la adquisición y cambio de alternativa en la línea
    await page.getByRole('button', { name: 'Adquisición de SW-48P' }).click();
    await page.getByText('Costo de adquisición aplicado').waitFor();
    await page.getByText('+ IVA de importación').waitFor();
    await foto('planilla-popover-adquisicion');
    await page.getByLabel('Cambiar alternativa').selectOption(String(ids.altLocal));
    await page.getByText('Alternativa aplicada').waitFor();
    const p2 = await api('GET', `/planillas/${pl.id}`);
    afirmar(cerca(p2.costoEjecucion, 2800) && cerca(p2.ivaIncluido, 254.545454, 0.0001), `totales tras cambiar de alternativa (${p2.costoEjecucion}/${p2.ivaIncluido})`);
    afirmar(cerca(p2.costoEstimado, 0) && cerca(p2.costoConfirmado, 2800), 'todo confirmado con la alternativa local');
    await page.getByText('2.800,00').first().waitFor();

    // Exportación Excel: columnas de adquisición por línea
    const ExcelJS = require(resolve(aqui, '../apps/api/node_modules/exceljs'));
    const r = await page.request.get(`${BASE}/api/planillas/${pl.id}/exportar/excel`);
    afirmar(r.ok(), `exportar Excel (${r.status()})`);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await r.body());
    const ws = wb.getWorksheet('Planilla');
    const cab = ws.getRow(8).values.slice(1);
    afirmar(['Modalidad', 'Incoterm', 'IVA contenido USD', 'Calidad del costo'].every((c) => cab.includes(c)) && !cab.some((c) => /económico|Crédito/.test(String(c))), `cabeceras Excel: ${cab.join(' | ')}`);
    const fila = ws.getRow(10).values.slice(1);
    afirmar(fila[13] === 'Compra a distribuidor local' && cerca(fila[15], 254.5454, 0.001) && fila[16] === 'Confirmado', `fila Excel: ${fila.join(' | ')}`);
  });

  await paso('Análisis proyectado: dashboard A–E, crédito proyectado, utilidad neta y efectivo disponible separados', async () => {
    const a = await api('POST', `/proyectos/${ids.proyecto}/analisis`, { idPlanilla: ids.planilla, nombreEscenario: 'Utilidad objetivo 30 %', tipoEscenario: 'UTILIDAD_OBJETIVO', modoCalculo: 'UTILIDAD_DESEADA', moneda: 'USD' });
    ids.analisis = a.id;
    await api('PATCH', `/analisis/${a.id}/configuracion`, {
      porcentajeAdminInterno: '1.5', porcentajeAdminExterno: '20', criterioUtilidad: 'NETO_SOBRE_PRECIO_NETO', porcentajeUtilidadDeseada: '30',
      tasaIva: '10', tratamientoCredito: 'PORCENTAJE_UNIFORME', porcentajeCreditoUniforme: '100',
      retencionIvaAplica: true, porcentajeRetencionIva: '30', baseRetencionIva: 'IVA_DEBITO', rentaAplica: false, retencionDncpAplica: false,
    });
    await page.goto(`${BASE}/finanzas/${a.id}`);
    await page.getByText('Proyección financiera del proyecto.').waitFor();
    for (const t of ['Costos e imprevistos', 'Formación del precio', 'IVA y crédito fiscal', 'Retenciones e impuestos', 'Rentabilidad', 'Disponibilidad']) await page.locator('summary').getByText(t, { exact: true }).first().waitFor();
    for (const t of ['Precio de venta bruto', 'Costo total del proyecto', 'Utilidad neta proyectada', 'Efectivo disponible proyectado']) await page.getByTestId('indicadores').getByText(t, { exact: true }).waitFor();
    // Las secciones se despliegan y muestran la fórmula de cada importe
    await page.locator('summary').getByText('IVA y crédito fiscal', { exact: true }).click();
    await page.locator('details[open]').getByText('Crédito fiscal proyectado').first().waitFor();
    let det = await api('GET', `/analisis/${a.id}`);
    let r = det.resultado.detalle.resultado;
    // Crédito proyectado = 100 % del IVA contenido (254,5454); costo económico = 2.800 − 254,5454
    afirmar(cerca(r.costos.costoProyecto, 2800, 0.001) && cerca(r.costos.creditoFiscal, 254.5454, 0.001) && cerca(r.costos.costoEconomico, 2545.4546, 0.001), `crédito proyectado (${r.costos.creditoFiscal})`);
    // Utilidad = 30 % del PVN; AI = PVB × 1,5 %; AE = PVN × 20 %; efectivo + recuperable = utilidad
    afirmar(Number(r.resultados.utilidadNeta) >= Number(r.precio.neto) * 0.3 - 0.0001 && cerca(r.administracion.interna.importe, Number(r.precio.bruto) * 0.015, 0.0001) && cerca(r.administracion.externa.importe, Number(r.precio.neto) * 0.2, 0.0001), 'formación del precio');
    afirmar(cerca(r.flujo.conciliacion.diferencia, 0) && cerca(r.fiscal.retencionIva, Number(r.precio.ivaDebito) * 0.3, 0.0001), 'conciliación y retención de IVA');
    const utilidadAntes = r.resultados.utilidadNeta;
    const efectivoAntes = r.flujo.flujoCaja;
    await foto('analisis-dashboard-proyectado', page, { fullPage: true });

    // Otra retención recuperable cargada por la interfaz: no cambia la utilidad (caso 6), sí el efectivo (caso 7)
    await page.getByRole('tab', { name: /Configuración/ }).click();
    await page.getByLabel('Nombre del concepto').fill('Retención municipal');
    await page.getByLabel('Tratamiento', { exact: true }).selectOption('RETENCION_RECUPERABLE');
    await page.getByRole('combobox', { name: 'Cálculo', exact: true }).selectOption('IMPORTE_FIJO');
    await page.getByLabel(/^Importe \(USD\)/).fill('100');
    await page.getByRole('button', { name: 'Agregar', exact: true }).click();
    await page.getByText('Concepto agregado y análisis recalculado').waitFor();
    det = await api('GET', `/analisis/${a.id}`);
    r = det.resultado.detalle.resultado;
    afirmar(cerca(r.fiscal.otrasRetencionesRecuperables, 100), 'retención registrada');
    afirmar(Number(r.resultados.utilidadNeta) >= Number(r.precio.neto) * 0.3 - 0.0001 && cerca(r.flujo.conciliacion.diferencia, 0), 'la utilidad sigue cumpliendo el objetivo y concilia');
    afirmar(cerca(Number(r.flujo.flujoCaja), Number(r.resultados.utilidadNeta) - Number(r.flujo.pendienteRecuperar), 0.0001) && Number(r.flujo.pendienteRecuperar) >= 100, `efectivo = utilidad − recuperables (${efectivoAntes} → ${r.flujo.flujoCaja}; utilidad ${utilidadAntes} → ${r.resultados.utilidadNeta})`);
    await page.getByRole('tab', { name: /Resumen/ }).click();
    const ret = page.locator('details').filter({ has: page.locator('summary').getByText('Retenciones e impuestos', { exact: true }) });
    if (!(await ret.getAttribute('open') !== null)) await ret.locator('summary').click();
    await ret.getByText(/Retención municipal \(recuperable\)/).waitFor();
    await foto('analisis-dashboard-retencion', page, { fullPage: true });
  });

  await paso('Escenario ligado a una versión anterior: aviso y proyección con la versión vigente', async () => {
    await api('POST', `/planillas/${ids.planilla}/enviar-revision`);
    await api('POST', `/planillas/${ids.planilla}/aprobar`);
    const v2 = await api('POST', `/planillas/${ids.planilla}/nueva-version`);
    const l = v2.items[0].componentes[0];
    await api('PATCH', `/item-componentes/${l.id}`, { idAlternativa: ids.altExw });
    await api('POST', `/planillas/${v2.id}/enviar-revision`);
    await api('POST', `/planillas/${v2.id}/aprobar`);
    const antes = await api('GET', `/analisis/${ids.analisis}`);
    await page.goto(`${BASE}/finanzas/${ids.analisis}`);
    await page.getByText(/Escenario vinculado a una versión anterior de los costos/).waitFor();
    await page.getByText(/reemplazada/).first().waitFor();
    await foto('analisis-version-anterior');
    await page.getByRole('button', { name: /Proyectar un escenario nuevo con .* v2/ }).click();
    await page.getByText('Nuevo escenario proyectado con la versión vigente de los costos').waitFor();
    const lista = await api('GET', `/proyectos/${ids.proyecto}/analisis`);
    const nuevo = lista.find((x) => x.id !== ids.analisis);
    afirmar(nuevo && nuevo.idPlanilla === v2.id && !nuevo.costosVersionAnterior, 'escenario nuevo sobre la v2');
    const original = await api('GET', `/analisis/${ids.analisis}`);
    afirmar(JSON.stringify(original.resultado) === JSON.stringify(antes.resultado), 'el escenario original conserva sus resultados');
    const n = await api('GET', `/analisis/${nuevo.id}`);
    afirmar(cerca(n.calidadCosto.costoBruto, 2497, 0.001), `el nuevo usa los costos de la v2 (${n.calidadCosto.costoBruto})`);
    await page.goto(`${BASE}/proyectos/${ids.proyecto}`);
    await page.goto(`${BASE}/finanzas`);
    await page.getByText(/costos de una versión anterior/).first().waitFor();
    await foto('analisis-listado');
  });
} catch {
  await page.screenshot({ path: join(RESULTADOS, 'error-adquisicion.png'), fullPage: true }).catch(() => {});
  const html = await page.getByRole('dialog').first().innerHTML().catch(() => '');
  if (html) (await import('fs')).writeFileSync(join(RESULTADOS, 'error-adquisicion.html'), html);
}

await navegador.close();
const fallidos = resultados.filter((r) => !r.ok);
if (erroresConsola.length) console.log(`\nErrores de JavaScript en el navegador:\n  ${erroresConsola.join('\n  ')}`);
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} pasos correctos · ${nFoto} capturas en e2e/capturas-adquisicion/`);
process.exit(fallidos.length || erroresConsola.length ? 1 : 0);
