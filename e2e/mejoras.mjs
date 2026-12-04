/**
 * Prueba de punta a punta (navegador real → Next → API → PostgreSQL) de las mejoras del costeo:
 * visualización de moneda, consolidación en guaraníes, arrastrar y soltar ítems, presentación contractual por perfil
 * de entidad, criterio de crédito personalizado, matriz de riesgos y resumen ejecutivo.
 * Uso: E2E_SCRIPT=mejoras ./e2e/ejecutar.sh  · Capturas en e2e/capturas-mejoras/.
 * Datos (TC 7.350): Bien A ₲1.100.000 c/IVA × 100; Servicio ₲550.000 c/IVA × 10; Bien B USD 100 no gravado × 3 → ₲117.705.000.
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
const CAPTURAS = join(aqui, 'capturas-mejoras');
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

console.log(`\nPrueba E2E de mejoras del costeo contra ${BASE}\n`);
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

  await paso('Datos de contexto por la API: perfil DNCP, proyecto y planilla con TC 7.350', async () => {
    const unidades = await api('GET', '/maestros/unidades');
    const pres = await api('GET', '/maestros/presentaciones');
    const u = (n) => unidades.find((x) => x.nombre === n).id;
    const pz = (n) => pres.find((x) => x.nombre === n).id;
    ids.u = u; ids.pz = pz;
    const dncp = (await api('GET', '/perfiles-entidad')).find((p) => p.codigo === 'DNCP');
    afirmar(dncp.estadoValidacion === 'PENDIENTE_VALIDACION', 'el perfil DNCP inicia pendiente de validación');
    await api('PUT', `/perfiles-entidad/${dncp.id}`, { codigo: 'DNCP', nombre: dncp.nombre, combinaciones: [
      { idUnidad: u('Global'), idPresentacion: pz('Global'), predeterminada: true },
      { idUnidad: u('Unidad'), idPresentacion: pz('Unidad'), predeterminada: false },
    ] });
    const loc = (await api('POST', '/maestros/distribuidores', { razonSocial: 'Distribuidor Local SA', ruc: '80055555-5' })).id;
    const ext = (await api('POST', '/maestros/distribuidores', { razonSocial: 'Miami Supplies LLC', ruc: '80066666-6' })).id;
    const comp = async (codigo, tipo) => (await api('POST', '/componentes', { codigoComponente: codigo, descripcion: codigo, tipoComponente: tipo, rubroCosto: tipo, ...(tipo === 'SERVICIO' ? { modoCosto: 'DIRECTO' } : {}), idUnidadMedida: u('Unidad'), costoUnitarioReferencia: '0', monedaReferencia: 'PYG' })).id;
    const IVA10 = { condicion: 'GRAVADO', tasa: '10', modo: 'INCLUIDO' };
    const a = await comp('BIEN-A', 'BIEN'), s = await comp('SERV-S', 'SERVICIO'), b = await comp('BIEN-B', 'BIEN');
    const altA = (await api('POST', `/componentes/${a}/alternativas`, { idDistribuidor: loc, modalidad: 'DISTRIBUIDOR_LOCAL', moneda: 'PYG', precioBrutoOrigen: '1100000', ivaPrecio: IVA10 })).id;
    const altS = (await api('POST', `/componentes/${s}/alternativas`, { idDistribuidor: loc, modalidad: 'DISTRIBUIDOR_LOCAL', moneda: 'PYG', precioBrutoOrigen: '550000', ivaPrecio: IVA10 })).id;
    const altB = (await api('POST', `/componentes/${b}/alternativas`, { idDistribuidor: ext, modalidad: 'IMPORTACION_DIRECTA', codigoIncoterm: 'DDP', moneda: 'USD', precioBrutoOrigen: '100', ivaPrecio: { condicion: 'NO_GRAVADO', tasa: '0', modo: 'INCLUIDO' }, metodoCostos: 'ESTIMACION_IMPORTE_FIJO', importeEstimacion: '0' })).id;
    const e = (await api('POST', '/empresas', { razonSocial: 'Entidad de Prueba Mejoras', ruc: '80088888-8' })).id;
    ids.proyecto = (await api('POST', '/proyectos', { idEmpresa: e, nombre: 'Proyecto mejoras', idPerfilEntidad: dncp.id })).id;
    ids.planilla = (await api('POST', `/proyectos/${ids.proyecto}/planillas`, { nombre: 'Costeo', tipoCambio: '7350', fuenteTipoCambio: 'BCP referencial' })).id;
    const i1 = (await api('POST', `/planillas/${ids.planilla}/items`, { descripcion: 'Suministro' })).items[0];
    const i2 = (await api('POST', `/planillas/${ids.planilla}/items`, { descripcion: 'Servicio de instalación' })).items[1];
    afirmar(i1.unidadContractualSnapshot === 'Global' && i1.presentacionSnapshot === 'Global', `el ítem toma la combinación predeterminada del perfil (${i1.unidadContractualSnapshot}/${i1.presentacionSnapshot})`);
    ids.i1 = i1; ids.i2 = i2;
    await api('POST', `/items/${i1.id}/componentes`, { idComponente: a, idAlternativa: altA, cantidad: '100' });
    await api('POST', `/items/${i1.id}/componentes`, { idComponente: b, idAlternativa: altB, cantidad: '3' });
    await api('POST', `/items/${i2.id}/componentes`, { idComponente: s, idAlternativa: altS, cantidad: '10' });
    const p = await api('GET', `/planillas/${ids.planilla}`);
    afirmar(p.totalesLocales.costoEjecucion === '117705000', `consolidado en Gs por línea (${p.totalesLocales.costoEjecucion})`);
  });

  await paso('Visualización de moneda de la planilla: adquisición, guaraníes y ambas (UI, persistida)', async () => {
    await page.goto(`${BASE}/planillas/${ids.planilla}`);
    const grupo = page.getByRole('radiogroup', { name: 'Moneda de visualización' });
    await grupo.waitFor();
    await page.getByText('117.705.000').first().waitFor();
    await foto('planilla-moneda-ambas', page, { fullPage: true });
    await grupo.getByRole('radio', { name: 'Guaraníes' }).click();
    await page.getByRole('columnheader', { name: 'Costo unitario Gs' }).waitFor();
    await page.getByText('735.000').first().waitFor(); // USD 100 × 7.350
    await foto('planilla-moneda-guaranies', page, { fullPage: true });
    afirmar((await api('GET', `/planillas/${ids.planilla}`)).visualizacionMoneda === 'GUARANIES', 'la modalidad se guarda en la planilla');
    await grupo.getByRole('radio', { name: 'Moneda de adquisición' }).click();
    await page.getByRole('columnheader', { name: 'Costo unitario (moneda cotizada)' }).waitFor();
    await foto('planilla-moneda-adquisicion', page, { fullPage: true });
    await page.reload();
    await page.getByRole('radiogroup', { name: 'Moneda de visualización' }).getByRole('radio', { name: 'Moneda de adquisición', checked: true }).waitFor();
    await page.getByRole('radiogroup', { name: 'Moneda de visualización' }).getByRole('radio', { name: 'Ambas' }).click();
    await page.getByRole('columnheader', { name: 'Costo unitario', exact: true }).waitFor();
  });

  await paso('Arrastrar y soltar un ítem completo: se reordena y persiste (UI)', async () => {
    const asa = page.getByRole('button', { name: `Arrastrar el ítem ${ids.i2.codigoItem} para reordenarlo` });
    const destino = page.getByRole('button', { name: `Arrastrar el ítem ${ids.i1.codigoItem} para reordenarlo` });
    const respuesta = page.waitForResponse((r) => r.url().includes('/items/reordenar') && r.ok());
    await asa.dragTo(destino, { targetPosition: { x: 4, y: 1 } });
    await respuesta;
    const p = await api('GET', `/planillas/${ids.planilla}`);
    afirmar(p.items[0].id === ids.i2.id && p.items[1].id === ids.i1.id, `nuevo orden persistido (${p.items.map((i) => i.descripcion).join(' / ')})`);
    // Los componentes viajan con su ítem
    afirmar(p.items[0].componentes.length === 1 && p.items[1].componentes.length === 2, 'los componentes acompañan al ítem');
    await page.reload();
    const filas = page.locator('[aria-label^="Arrastrar el ítem"]');
    afirmar((await filas.first().getAttribute('aria-label')).includes(ids.i2.codigoItem), 'tras recargar se mantiene el orden');
    await foto('planilla-drag-drop', page, { fullPage: true });
  });

  await paso('Unidad y presentación contractual: edición manual con motivo, advertencia de perfil y auditoría (UI)', async () => {
    await page.getByRole('button', { name: `Presentación contractual del ítem ${ids.i1.codigoItem}` }).click();
    const pop = page.getByRole('dialog').filter({ hasText: 'Presentación contractual del ítem' });
    await pop.getByLabel('Unidad').selectOption({ label: 'Lote' });
    await pop.getByLabel('Presentación').selectOption({ label: 'Caja' });
    await pop.getByLabel('Cantidad contractual').fill('2');
    await pop.getByText(/no figura en el perfil DNCP/).waitFor();
    await pop.getByLabel('Motivo del cambio').fill('El pliego solicita la entrega por lote');
    await foto('planilla-presentacion-contractual');
    await pop.getByRole('button', { name: 'Guardar' }).click();
    await pop.waitFor({ state: 'detached' });
    const p = await api('GET', `/planillas/${ids.planilla}`);
    const it = p.items.find((i) => i.id === ids.i1.id);
    afirmar(it.unidadContractualSnapshot === 'Lote' && it.presentacionSnapshot === 'Caja' && Number(it.cantidadContractual) === 2 && it.unidadEditadaManual && it.advertenciaPerfil, 'edición manual guardada y señalada');
    await page.getByLabel('No coincide con el perfil de la entidad').first().waitFor();
  });

  await paso('Análisis: TC de la planilla, matriz de riesgos cargada por la interfaz y reserva de imprevistos', async () => {
    const a = await api('POST', `/proyectos/${ids.proyecto}/analisis`, { idPlanilla: ids.planilla, nombreEscenario: 'Esperado', tipoEscenario: 'ESPERADO', modoCalculo: 'UTILIDAD_DESEADA', moneda: 'PYG' });
    ids.analisis = a.id;
    afirmar(a.tipoCambio === '7350', 'el análisis toma el TC de la planilla');
    await api('PATCH', `/analisis/${a.id}/configuracion`, {
      porcentajeAdminInterno: '0', porcentajeAdminExterno: '0', criterioUtilidad: 'NETO_SOBRE_PRECIO_NETO', porcentajeUtilidadDeseada: '20', tasaIva: '10',
      tratamientoCredito: 'PERSONALIZADO', porcentajeCreditoUniforme: '100', excepcionesCredito: [{ rubro: 'SERVICIO', porcentaje: '0' }],
      metodoImprevistos: 'MATRIZ_RIESGOS', retencionIvaAplica: false, porcentajeRetencionIva: '30', baseRetencionIva: 'IVA_DEBITO', rentaAplica: true, tasaRenta: '10',
      retencionDncpAplica: false, porcentajeRetencionDncp: '0.5', baseRetencionDncp: 'PRECIO_VENTA_NETO', tratamientoDncp: 'RETENCION_RECUPERABLE',
    });
    await page.goto(`${BASE}/finanzas/${a.id}`);
    await page.getByRole('tab', { name: /Imprevistos/ }).click();
    await page.getByRole('button', { name: 'Agregar riesgo' }).first().click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Nombre del riesgo').fill('Flete adicional');
    await d.getByLabel('Probabilidad de ocurrencia').fill('20');
    await d.getByLabel('Impacto económico').fill('15000000');
    await d.getByRole('button', { name: 'Guardar' }).click();
    await d.waitFor({ state: 'detached' });
    await page.getByRole('cell', { name: /3\.000\.000/ }).first().waitFor();
    const x = await api('GET', `/analisis/${a.id}`);
    afirmar(x.riesgos[0].exposicion.startsWith('3000000') && cerca(x.resultado.reservaImprevistos, 3000000), `exposición = 20 % × 15.000.000 y reserva (${x.resultado.reservaImprevistos})`);
    const r = x.resultado.detalle.resultado;
    // Crédito personalizado: 100 % del IVA de bienes (10.000.000), 0 % del de servicios (500.000)
    afirmar(cerca(r.costos.creditoFiscal, 10000000) && cerca(r.costos.ivaNoRecuperable, 500000), `crédito personalizado (${r.costos.creditoFiscal} / no acreditable ${r.costos.ivaNoRecuperable})`);
    afirmar(cerca(r.costos.costoAjustado, Number(r.costos.costoProyecto) + 3000000), 'costo ajustado = directo + reserva');
    await foto('analisis-matriz-riesgos', page, { fullPage: true });
  });

  await paso('Resumen ejecutivo: 4 indicadores, fila compacta y 6 secciones desplegables con fórmulas', async () => {
    await page.getByRole('tab', { name: /Resumen/ }).click();
    const ind = page.getByTestId('indicadores');
    for (const t of ['Precio de venta bruto', 'Costo total del proyecto', 'Utilidad neta proyectada', 'Efectivo disponible proyectado']) await ind.getByText(t, { exact: true }).waitFor();
    for (const t of ['Precio de venta neto', 'IVA a pagar', 'Impuesto a la renta', 'Utilidad deseada', 'Reserva de imprevistos']) await page.getByTestId('complementarios').getByText(t, { exact: true }).waitFor();
    const x = (await api('GET', `/analisis/${ids.analisis}`)).resultado.detalle.resultado;
    afirmar(cerca(x.resumen.costoTotal, Number(x.costos.costoAjustado) + Number(x.resumen.desglose.administracion) + Number(x.resumen.desglose.polizas) + Number(x.resumen.desglose.otrosCostos)), 'costo total = ajustado + administración + pólizas + otros');
    await foto('analisis-resumen-ejecutivo', page, { fullPage: true });
    for (const t of ['Costos e imprevistos', 'Formación del precio', 'IVA y crédito fiscal', 'Retenciones e impuestos', 'Rentabilidad', 'Disponibilidad']) await page.locator('summary').getByText(t, { exact: true }).click();
    await page.getByText('Costo directo + reserva: base de la formación del precio').waitFor();
    await page.getByText('IVA no acreditable estimado').waitFor();
    await foto('analisis-resumen-desplegado', page, { fullPage: true });
    await page.getByRole('tab', { name: /Configuración/ }).click();
    await page.getByText('Imprevistos y contingencias').waitFor();
    await foto('analisis-configuracion-credito-imprevistos', page, { fullPage: true });
  });

  await paso('Catálogo: perfiles de entidad y parámetro de visualización predeterminada (UI)', async () => {
    await page.goto(`${BASE}/catalogo/maestros`);
    await page.getByRole('tab', { name: /Perfiles de entidad/ }).click();
    await page.getByText('ITAIPU Binacional').waitFor();
    await foto('catalogo-perfiles-entidad', page, { fullPage: true });
    await page.getByRole('tab', { name: /Parámetros/ }).click();
    await esperar(300);
    await foto('catalogo-parametros', page, { fullPage: true });
  });
} catch {
  await page.screenshot({ path: join(RESULTADOS, 'error-mejoras.png'), fullPage: true }).catch(() => {});
}

await navegador.close();
const fallidos = resultados.filter((r) => !r.ok);
if (erroresConsola.length) console.log(`\nErrores de JavaScript en el navegador:\n  ${erroresConsola.join('\n  ')}`);
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} pasos correctos · ${nFoto} capturas en e2e/capturas-mejoras/`);
process.exit(fallidos.length || erroresConsola.length ? 1 : 0);
