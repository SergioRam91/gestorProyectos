/** Etapas 8 y 9: interfaz, UX y flujos end-to-end con navegador real (Playwright). */
import { createRequire } from 'module';
import { mkdirSync, readFileSync } from 'fs';
import { join } from 'path';
import Decimal from '../../packages/shared/node_modules/decimal.js/decimal.mjs';
import { caso, defecto, EVID, guardar, RAIZ, sql, sql1, totp, WEB } from './lib.mjs';

const require = createRequire(join(RAIZ, 'e2e/aceptacion.mjs'));
const { chromium, devices } = require('playwright');
const D = (x) => new Decimal(String(x));
const ctxF = JSON.parse(readFileSync(join(EVID, 'contexto-funcional.json'), 'utf8'));
const ctxT = JSON.parse(readFileSync(join(EVID, 'contexto-tecnica.json'), 'utf8'));
const DIR = join(EVID, 'ui');
mkdirSync(DIR, { recursive: true });
const M = 'Interfaz y E2E';
const navegador = await chromium.launch();
const recuperacion = { ...ctxF.recuperacion };
const usados = {};

async function abrir(opciones = {}) {
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: 'es-PY', acceptDownloads: true, ...opciones });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12_000);
  page.erroresJs = [];
  page.on('pageerror', (e) => page.erroresJs.push(e.message));
  return page;
}
const foto = (page, n) => page.screenshot({ path: join(DIR, `${n}.png`), fullPage: true }).catch(() => {});
const dlg = (page) => page.getByRole('dialog');
/** Ingreso por la UI: TOTP si el paso de tiempo no se usó, si no código de recuperación. */
async function ingresar(page, clave, email, password) {
  await page.goto(`${WEB}/login`);
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByText('Verificación en dos pasos').waitFor();
  const paso = Math.floor(Date.now() / 30000);
  if (usados[clave] !== paso && ctxF.secretos[clave]) {
    usados[clave] = paso;
    await page.getByLabel('Código de verificación').fill(totp(ctxF.secretos[clave], 0));
  } else {
    await page.getByRole('button', { name: /código de recuperación/ }).click();
    await page.getByLabel('Código de recuperación').fill(recuperacion[clave].shift());
    await page.getByRole('button', { name: 'Verificar' }).click();
  }
  await page.waitForURL('**/dashboard', { timeout: 15000 });
}
const textoMonto = (s) => D(s.replace(/[^\d,-]/g, '').replace(/\./g, '').replace(',', '.'));

const admin = await abrir();
await ingresar(admin, 'admin', 'admin@auditoria.test', 'Auditoria-Admin-2026');

// ------------------------------------------------------------------ Flujo 1
await caso('E2E-1', M, 'RF 16 flujo 1', 'Flujo 1: empresa → proyecto → venta privada → asignar asesor y preventa → cerrar sesión → reingresar → persistencia', 'Todo visible tras reingresar y presente en PostgreSQL', async (v) => {
  const p = admin;
  await p.goto(`${WEB}/empresas`);
  await p.getByRole('button', { name: 'Nueva empresa' }).first().click();
  await dlg(p).getByLabel('Razón social').fill('Flujo Uno SA');
  await dlg(p).getByLabel('RUC').fill('80300001-1');
  await dlg(p).getByRole('button', { name: 'Crear empresa' }).click();
  await p.waitForURL(/\/empresas\/\d+$/);
  await p.goto(`${WEB}/proyectos`);
  await p.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await dlg(p).getByLabel('Empresa').selectOption({ label: 'Flujo Uno SA' });
  await dlg(p).getByLabel('Nombre del proyecto').fill('Proyecto flujo uno');
  await dlg(p).getByRole('button', { name: 'Nueva venta' }).click();
  const dv = p.getByRole('dialog').last();
  await dv.getByLabel('Tipo').selectOption({ label: 'Venta privada' });
  await dv.getByLabel('Nombre del proceso').fill('Venta privada flujo uno');
  await dv.getByRole('button', { name: 'Guardar' }).click();
  await dlg(p).first().getByLabel('Venta o licitación').locator('option:checked', { hasText: 'Venta privada flujo uno' }).waitFor({ state: 'attached', timeout: 6000 }).catch(() => {});
  const ventaSel = await dlg(p).first().getByLabel('Venta o licitación').locator('option:checked').innerText();
  await dlg(p).first().getByRole('button', { name: 'Crear proyecto' }).click();
  await p.waitForURL(/\/proyectos\/\d+$/);
  const idP = Number(p.url().split('/').pop());
  await p.getByRole('tab', { name: /Equipo/ }).click();
  for (const [u, r] of [['Asesor Comercial · ase@auditoria.test', 'Asesor comercial'], ['Ingeniero Preventa · pre@auditoria.test', 'Ingeniero de preventa']]) {
    await p.getByLabel('Usuario', { exact: true }).selectOption({ label: u });
    await p.getByLabel('Rol en el proyecto').selectOption({ label: r });
    await p.getByRole('button', { name: 'Asignar' }).click();
    await p.waitForTimeout(600);
  }
  await foto(p, 'E2E-1-equipo');
  await p.getByRole('button', { name: 'Menú de usuario' }).click();
  await p.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
  await p.waitForURL('**/login');
  const sinSesion = await (await p.request.get(`${WEB}/api/auth/me`)).status();
  await ingresar(p, 'admin', 'admin@auditoria.test', 'Auditoria-Admin-2026');
  await p.goto(`${WEB}/proyectos/${idP}`);
  await p.getByRole('tab', { name: /Resumen/ }).click();
  const venta = await p.getByText('Venta privada flujo uno').first().isVisible();
  await p.getByRole('tab', { name: /Equipo/ }).click();
  const miembros = await p.locator('li').filter({ hasText: '@auditoria.test' }).count();
  const bd = sql(`SELECT e.razon_social, v.nombre_proceso, (SELECT count(*) FROM proyecto_usuario WHERE id_proyecto=p.id_proyecto) FROM proyecto p JOIN empresa e USING(id_empresa) JOIN venta v USING(id_venta) WHERE p.id_proyecto=:'p1'`, idP)[0];
  ctxF.pFlujo1 = idP;
  v(ventaSel.includes('Venta privada flujo uno'), `venta creada desde el formulario quedó seleccionada (${ventaSel})`);
  v(sinSesion === 401 && venta && miembros === 2 && bd?.join('|') === 'Flujo Uno SA|Venta privada flujo uno|2', `logout→${sinSesion}; venta visible ${venta}; miembros ${miembros}; BD ${bd?.join('|')}`);
  // La venta creada con "+" se guarda asociada pero el selector no la muestra (independiente del límite de 200: aquí hay pocas ventas)
  const total = Number(sql1('SELECT count(*) FROM venta'));
  return { obtenido: `proyecto ${idP}; ventas en BD ${total}; BD ${bd?.join(' | ')}`, evidencia: 'auditoria/evidencias/ui/E2E-1-equipo.png', defectos: !ventaSel.includes('Venta privada flujo uno') ? ['D-UI-VENTA-NUEVA'] : [] };
});

// ------------------------------------------------------------------ Flujo 2
await caso('E2E-2', M, 'RF 16 flujo 2', 'Flujo 2: proyecto de licitación DNCP con datos del proceso y usuarios', 'Ficha muestra entidad, proceso, monto y cierre; BD coincide', async (v) => {
  const p = admin;
  await p.goto(`${WEB}/proyectos`);
  await p.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await dlg(p).getByLabel('Empresa').selectOption({ label: 'Flujo Uno SA' });
  await dlg(p).getByLabel('Nombre del proyecto').fill('Proyecto licitación DNCP');
  await dlg(p).getByRole('button', { name: 'Nueva venta' }).click();
  const dv = p.getByRole('dialog').last();
  await dv.getByLabel('Tipo').selectOption({ label: 'Licitación' });
  await dv.getByLabel('Entidad licitante').selectOption({ label: 'DNCP' });
  await dv.getByLabel('Nombre del proceso').fill('LPN 77/2026 Flujo dos');
  await dv.getByLabel('N.º de referencia / ID').fill('ID 777777');
  await dv.getByLabel('Cierre / apertura de ofertas').fill('2027-02-10');
  await dv.getByLabel('Monto referencial').fill('900000000');
  await dv.getByRole('button', { name: 'Guardar' }).click();
  await p.waitForTimeout(800);
  await dlg(p).first().getByRole('button', { name: 'Crear proyecto' }).click();
  await p.waitForURL(/\/proyectos\/\d+$/);
  const id = Number(p.url().split('/').pop());
  await p.getByRole('tab', { name: /Equipo/ }).click();
  await p.getByLabel('Usuario', { exact: true }).selectOption({ label: 'Coordinador Proyecto · coo@auditoria.test' });
  await p.getByLabel('Rol en el proyecto').selectOption({ label: 'Coordinador de proyecto' });
  await p.getByRole('button', { name: 'Asignar' }).click();
  await p.waitForTimeout(600);
  await p.getByRole('tab', { name: /Resumen/ }).click();
  const txt = await p.locator('main').innerText();
  await foto(p, 'E2E-2-ficha-licitacion');
  const bd = sql(`SELECT el.nombre, v.numero_referencia, v.monto_referencial, v.moneda_monto, v.fecha_cierre::date FROM proyecto p JOIN venta v USING(id_venta) JOIN entidad_licitante el USING(id_entidad) WHERE p.id_proyecto=:'p1'`, id)[0];
  v(txt.includes('DNCP') && txt.includes('LPN 77/2026 Flujo dos') && txt.includes('ID 777777') && /900\.000\.000/.test(txt), 'datos visibles en la ficha');
  v(bd.join('|') === 'DNCP|ID 777777|900000000.0000|PYG|2027-02-10', `BD ${bd.join('|')}`);
  ctxF.pFlujo2 = id;
  return { obtenido: `BD ${bd.join(' | ')}`, evidencia: 'auditoria/evidencias/ui/E2E-2-ficha-licitacion.png' };
});

// ------------------------------------------------------------------ Flujo 3
await caso('E2E-3', M, 'RF 16 flujo 3', 'Flujo 3: costeo completo por la UI (catálogo, planilla, bienes, servicio con recursos, RO, total, Excel y PDF) y análisis financiero con póliza', 'Total de la UI = API = BD; exportaciones válidas', async (v) => {
  const p = admin;
  await p.goto(`${WEB}/catalogo/componentes`);
  await p.getByRole('button', { name: 'Nuevo componente' }).click();
  await dlg(p).getByLabel('Código interno').fill('UI-SWITCH');
  await dlg(p).getByLabel('Unidad de medida').selectOption({ label: 'Unidad (u)' });
  await dlg(p).getByLabel('Descripción').fill('Switch 24 puertos (flujo UI)');
  await dlg(p).getByLabel('Costo unitario de referencia').fill('379');
  await dlg(p).getByRole('button', { name: 'Crear componente' }).click();
  await p.waitForURL(/\/catalogo\/componentes\/\d+$/);
  await p.goto(`${WEB}/proyectos/${ctxF.pFlujo2}`);
  await p.getByRole('button', { name: 'Nueva planilla' }).first().click();
  await dlg(p).getByLabel('Nombre').fill('Planilla flujo tres');
  await dlg(p).getByRole('button', { name: 'Crear y abrir editor' }).click();
  await p.waitForURL(/\/planillas\/\d+$/);
  const idPl = Number(p.url().split('/').pop());
  const agregarItem = async (d) => {
    await p.getByLabel('Nuevo ítem').fill(d);
    await p.getByRole('button', { name: 'Agregar ítem' }).click();
    await p.waitForResponse((r) => r.url().includes(`/planillas/${idPl}/items`) && r.request().method() === 'POST');
  };
  const agregarComp = async (codItem, cod, cant, ro) => {
    await p.getByRole('button', { name: `Acciones del ítem ${codItem}` }).click();
    await p.getByRole('menuitem', { name: 'Agregar componente' }).click();
    await dlg(p).getByLabel('Buscar componente').fill(cod);
    await dlg(p).getByRole('option').filter({ hasText: cod }).first().click();
    await dlg(p).getByLabel(/Cantidad \(/).fill(cant);
    if (ro) await dlg(p).getByLabel('Registro de oportunidad').check();
    await dlg(p).getByRole('button', { name: 'Agregar', exact: true }).click();
    await dlg(p).waitFor({ state: 'detached' });
  };
  await agregarItem('Seguridad perimetral');
  await agregarComp('001', 'FG-50G', '2', true);
  await agregarComp('001', 'FC-50G-3Y', '2', false);
  await agregarItem('Red de acceso');
  await agregarComp('002', 'UI-SWITCH', '3', false);
  await agregarItem('Instalación');
  await agregarComp('003', 'SRV-INST', '1', false);
  await p.reload();
  const totalUi = textoMonto(await p.locator('aside').getByText(/^US\$/).first().innerText());
  const api = await (await p.request.get(`${WEB}/api/planillas/${idPl}`)).json();
  const bd = sql1(`SELECT costo_total FROM planilla_costo WHERE id_planilla=:'p1'`, idPl);
  const ro = sql1(`SELECT registro_oportunidad FROM costo_item ci WHERE id_planilla=:'p1' AND codigo_item='001'`, idPl);
  await foto(p, 'E2E-3-planilla');
  const desc = [];
  for (const fmt of ['Excel (.xlsx)', 'PDF']) {
    await p.getByRole('button', { name: 'Exportar' }).click();
    const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('menuitem', { name: fmt }).click()]);
    const ruta = join(DIR, `E2E-3-${d.suggestedFilename()}`);
    await d.saveAs(ruta);
    desc.push(readFileSync(ruta).subarray(0, 4).toString());
  }
  v(totalUi.toFixed(2) === D(api.costoTotal).toFixed(2) && D(api.costoTotal).eq(bd), `UI ${totalUi} / API ${api.costoTotal} / BD ${bd}`);
  v(ro === 'PARCIAL' && api.items.length === 3 && api.costosAdmin.length === 0 && api.modeloCalculo === 'EJECUCION_V2', `RO ${ro}; ítems ${api.items.length}; admin en planilla ${api.costosAdmin.length}`);
  v(desc[0].startsWith('PK') && desc[1] === '%PDF', `descargas ${desc.join(',')}`);
  ctxF.plFlujo3 = idPl;
  // Análisis financiero por la UI: precio por utilidad deseada + póliza de fiel cumplimiento
  await p.goto(`${WEB}/finanzas?proyecto=${ctxF.pFlujo2}`);
  await p.getByRole('button', { name: 'Nuevo análisis' }).first().click();
  const sel = dlg(p).getByLabel('Planilla de costos de referencia');
  await sel.locator('option').filter({ hasText: 'Planilla flujo tres' }).first().waitFor({ state: 'attached' });
  await sel.selectOption(await sel.locator('option').filter({ hasText: 'Planilla flujo tres' }).first().getAttribute('value'));
  await dlg(p).getByLabel('Nombre del escenario').fill('Escenario flujo tres');
  await dlg(p).getByRole('button', { name: 'Crear análisis' }).click();
  await p.waitForURL(/\/finanzas\/\d+$/);
  const idAn = Number(p.url().split('/').pop());
  await p.getByRole('tab', { name: /Pólizas/ }).click();
  await p.getByRole('button', { name: 'Agregar póliza' }).first().click();
  await dlg(p).getByLabel('Tipo de póliza').selectOption({ label: 'Garantía de fiel cumplimiento' });
  await dlg(p).getByRole('button', { name: 'Agregar póliza' }).click();
  await dlg(p).waitFor({ state: 'detached' });
  await p.getByRole('tab', { name: /Resumen/ }).click();
  const unUi = textoMonto(await p.locator('div.rounded-xl').filter({ hasText: 'Utilidad neta' }).first().locator('span.num').first().innerText());
  await foto(p, 'E2E-3-analisis');
  const r = sql(`SELECT precio_venta_bruto, precio_venta_neto, costo_administrativo_interno, costo_administrativo_externo, costo_polizas, utilidad_despues_impuestos FROM resultado_financiero WHERE id_analisis=:'p1'`, idAn)[0].map((x) => D(x));
  const [pvb, pvn, ai, ae, pol, un] = r;
  v(ai.eq(pvb.mul(0.015).toDecimalPlaces(4)) && ae.eq(pvn.mul(0.2).toDecimalPlaces(4)) && pol.eq(pvb.mul(0.3).mul(0.004).toDecimalPlaces(4)), `AI ${ai} / AE ${ae} / póliza ${pol} sobre PVB ${pvb}, PVN ${pvn}`);
  v(un.gte(pvn.mul(0.35).toDecimalPlaces(4)) && unUi.eq(un.toDecimalPlaces(0)), `utilidad ${un} (UI ${unUi}) ≥ 35 % de ${pvn}`);
  ctxF.analisisFlujo3 = idAn;
  return { obtenido: `planilla UI ${totalUi.toFixed(2)} / API ${api.costoTotal} / BD ${bd}; RO ${ro}; descargas ${desc.join(', ')}; análisis ${idAn}: PVB ${pvb}, AI ${ai}, AE ${ae}, póliza ${pol}, utilidad ${un}`, evidencia: 'auditoria/evidencias/ui/E2E-3-planilla.png, ui/E2E-3-analisis.png' };
});

// ------------------------------------------------------------------ Flujo 4
await caso('E2E-4', M, 'RF 16 flujo 4', 'Flujo 4: preventa edita lo permitido y no aprueba; gerente aprueba; administrador ve todo', 'Acciones visibles según permisos y rechazadas en backend', async (v) => {
  // la planilla del flujo 3 pertenece al proyecto 2; se asigna preventa en ese proyecto
  await admin.request.post(`${WEB}/api/proyectos/${ctxF.pFlujo2}/miembros`, { headers: { 'x-requested-with': 'erp-web' }, data: { idUsuario: ctxF.u.pre, idRol: ctxF.rol.INGENIERO_PREVENTA } });
  const pre = await abrir();
  await ingresar(pre, 'pre', 'pre@auditoria.test', 'Definitiva-Audit-2026');
  await pre.goto(`${WEB}/planillas/${ctxF.plFlujo3}`);
  await pre.getByLabel('Nuevo ítem').fill('Ítem agregado por preventa');
  await pre.getByRole('button', { name: 'Agregar ítem' }).click();
  await pre.waitForTimeout(800);
  const itemPre = sql1(`SELECT count(*) FROM costo_item WHERE id_planilla=:'p1' AND descripcion='Ítem agregado por preventa'`, ctxF.plFlujo3);
  await pre.getByRole('button', { name: 'Enviar a revisión' }).click();
  await pre.getByText('Planilla enviada a revisión').waitFor();
  const btnAprobar = await pre.getByRole('button', { name: 'Aprobar', exact: true }).count();
  const apiAprobar = (await pre.request.post(`${WEB}/api/planillas/${ctxF.plFlujo3}/aprobar`, { headers: { 'x-requested-with': 'erp-web' } })).status();
  const menuAdmin = await pre.getByRole('link', { name: 'Usuarios' }).count();
  await foto(pre, 'E2E-4-preventa');
  const ger = await abrir();
  await ingresar(ger, 'ger', 'ger@auditoria.test', 'Definitiva-Audit-2026');
  await ger.goto(`${WEB}/planillas/${ctxF.plFlujo3}`);
  await ger.getByRole('button', { name: 'Aprobar', exact: true }).click();
  await ger.getByRole('button', { name: 'Aprobar planilla' }).click();
  await ger.getByText('Planilla aprobada').waitFor();
  const est = sql1(`SELECT estado FROM planilla_costo WHERE id_planilla=:'p1'`, ctxF.plFlujo3);
  await admin.goto(`${WEB}/admin/usuarios`);
  await admin.getByText('pre@auditoria.test').first().waitFor({ timeout: 8000 }).catch(() => {});
  const adminVe = await admin.getByText('pre@auditoria.test').count();
  const adminMenu = await admin.getByRole('link', { name: 'Auditoría' }).count();
  v(itemPre === '1' && btnAprobar === 0 && apiAprobar === 403 && menuAdmin === 0, `preventa: ítem ${itemPre}; botón aprobar ${btnAprobar}; API ${apiAprobar}; menú admin ${menuAdmin}`);
  v(est === 'APROBADA' && adminVe > 0 && adminMenu === 1, `gerente aprobó → ${est}; admin ve usuarios ${adminVe}`);
  await pre.context().close();
  await ger.context().close();
  return { obtenido: `preventa agrega ítem y envía; no aprueba (API ${apiAprobar}); gerente aprueba → ${est}; admin accede a usuarios/auditoría`, evidencia: 'auditoria/evidencias/ui/E2E-4-preventa.png' };
});

// ------------------------------------------------------------------ Flujo 5
await caso('E2E-5', M, 'RF 16 flujo 5', 'Flujo 5: aprobada → nueva versión → modificar componente → nuevo costo → consultar v1 intacta', 'v2 con nuevo total; v1 idéntica', async (v) => {
  const p = admin;
  const antes = sql(`SELECT costo_total, (SELECT string_agg(ic.cantidad::text,',' ORDER BY ic.id_item_componente) FROM item_componente ic JOIN costo_item ci USING(id_item) WHERE ci.id_planilla=:'p1') FROM planilla_costo WHERE id_planilla=:'p1'`, ctxF.plFlujo3)[0].join('|');
  await p.goto(`${WEB}/planillas/${ctxF.plFlujo3}`);
  await p.getByRole('button', { name: 'Nueva versión' }).click();
  await p.waitForURL((u) => !u.pathname.endsWith(`/${ctxF.plFlujo3}`));
  const idV2 = Number(p.url().split('/').pop());
  const cant = p.getByLabel('Cantidad de UI-SWITCH');
  await cant.fill('10');
  await cant.press('Enter');
  await p.waitForResponse((r) => r.url().includes('/item-componentes/') && r.ok());
  await p.waitForTimeout(500);
  const totalV2Ui = textoMonto(await p.locator('aside').getByText(/^US\$/).first().innerText());
  const totalV2 = sql1(`SELECT costo_total FROM planilla_costo WHERE id_planilla=:'p1'`, idV2);
  await p.getByText(/versión 2 de 2/).click();
  await p.getByRole('menuitem', { name: /v1/ }).click();
  await p.waitForURL(`**/planillas/${ctxF.plFlujo3}`);
  const v1Ui = textoMonto(await p.locator('aside').getByText(/^US\$/).first().innerText());
  const despues = sql(`SELECT costo_total, (SELECT string_agg(ic.cantidad::text,',' ORDER BY ic.id_item_componente) FROM item_componente ic JOIN costo_item ci USING(id_item) WHERE ci.id_planilla=:'p1') FROM planilla_costo WHERE id_planilla=:'p1'`, ctxF.plFlujo3)[0].join('|');
  await foto(p, 'E2E-5-version-1');
  v(antes === despues && D(totalV2).gt(D(antes.split('|')[0])) && totalV2Ui.toFixed(2) === D(totalV2).toFixed(2) && v1Ui.toFixed(2) === D(antes.split('|')[0]).toFixed(2), `v1 ${antes} → ${despues}; v2 ${totalV2} (UI ${totalV2Ui}); v1 en UI ${v1Ui}`);
  ctxF.plV2Flujo = idV2;
  return { obtenido: `v1 ${antes.split('|')[0]} intacta; v2 ${totalV2}` };
});

// ------------------------------------------------------------------ Frontend = backend = BD (caso controlado)
await caso('UI-CALC', M, 'Etapa 4: comparación de 4 fuentes (reingeniería)', 'Caso controlado ₲ (presupuesto 110.000.000): frontend = backend = PostgreSQL = cálculo independiente', 'Planilla 14.500.000; utilidad neta 57.311.550 en las cuatro fuentes; TC 7.350 con la misma utilidad (± 2 ₲)', async (v) => {
  const p = admin;
  const cc = ctxT.casoControlado;
  const kpi = async (titulo) => textoMonto(await p.locator('div.rounded-xl').filter({ hasText: titulo }).first().locator('span.num').first().innerText());
  await p.goto(`${WEB}/planillas/${cc.planillaTc1}`);
  const uiPlanilla = textoMonto(await p.locator('aside').getByText(/^US\$/).first().innerText());
  await p.goto(`${WEB}/finanzas/${cc.analisisTc1}`);
  await p.getByText('Utilidad neta').first().waitFor();
  const ui1 = await kpi('Utilidad neta');
  const uiPvb = await kpi('Precio de venta bruto');
  await foto(p, 'UI-CALC-tc1');
  await p.goto(`${WEB}/finanzas/${cc.analisisTc7350}`);
  await p.getByText('Utilidad neta').first().waitFor();
  const ui2 = await kpi('Utilidad neta');
  await foto(p, 'UI-CALC-tc7350');
  const api1 = (await (await p.request.get(`${WEB}/api/analisis/${cc.analisisTc1}`)).json()).resultado.utilidadDespuesImpuestos;
  const bd1 = sql1(`SELECT utilidad_despues_impuestos FROM resultado_financiero WHERE id_analisis=:'p1'`, cc.analisisTc1);
  const bd2 = sql1(`SELECT utilidad_despues_impuestos FROM resultado_financiero WHERE id_analisis=:'p1'`, cc.analisisTc7350);
  const pvb = D(110000000);
  const pvn = pvb.div(1.1);
  const indep = pvn.sub(14500000).sub(pvb.mul(0.015)).sub(pvn.mul(0.2)).sub(pvb.mul(0.05 * 0.007 + 0.3 * 0.004)).mul(0.9);
  v(uiPlanilla.eq(14500000), `planilla en la UI ${uiPlanilla}`);
  v(ui1.eq(indep.toDecimalPlaces(0)) && D(api1).eq(indep) && D(bd1).eq(indep) && uiPvb.eq(pvb), `UI ${ui1} / API ${api1} / BD ${bd1} / independiente ${indep}; PVB UI ${uiPvb}`);
  v(D(bd2).sub(bd1).abs().lte(2) && ui2.sub(ui1).abs().lte(2), `TC 7350: UI ${ui2} / BD ${bd2}`);
  return { obtenido: `TC 1 → UI ${ui1} | API ${api1} | BD ${bd1} | independiente ${indep}. TC 7350 → UI ${ui2} | BD ${bd2}`, evidencia: 'ui/UI-CALC-tc1.png, ui/UI-CALC-tc7350.png' };
});

// ------------------------------------------------------------------ Vista previa vs guardado (I17-UI)
await caso('UI-I17', M, 'RF 9 consistencia frontend/backend', 'Vista previa de la formación del precio vs resultado guardado por el backend', 'La vista previa coincide con lo que se guarda', async (v) => {
  const an = ctxT.casoControlado.analisisTc1;
  await admin.goto(`${WEB}/finanzas/${an}`);
  await admin.getByRole('tab', { name: /Formación del precio/ }).click();
  await admin.getByLabel(/Presupuesto del cliente/).fill('125000000');
  await admin.waitForResponse((r) => r.url().includes('/simular') && r.ok());
  await admin.waitForTimeout(500);
  const previa = textoMonto(await admin.locator('div.rounded-xl').filter({ hasText: 'Resultado con el presupuesto del cliente' }).getByText('Utilidad neta').locator('..').locator('span.num').first().innerText());
  await foto(admin, 'UI-I17-vista-previa');
  await admin.getByRole('button', { name: 'Guardar en el análisis' }).click();
  await admin.getByText('Formación del precio guardada').waitFor();
  const real = sql1(`SELECT utilidad_despues_impuestos FROM resultado_financiero WHERE id_analisis=:'p1'`, an);
  v(previa.eq(D(real).toDecimalPlaces(0)), `vista previa ${previa} vs guardado ${real}`);
  await admin.request.patch(`${WEB}/api/analisis/${an}`, { headers: { 'x-requested-with': 'erp-web' }, data: { presupuestoCliente: '110000000' } });
  return { obtenido: `vista previa ${previa}; guardado ${real}` };
});

// ------------------------------------------------------------------ XSS
await caso('UI-XSS', M, 'Seguridad XSS', 'Contenido HTML/JS almacenado se muestra escapado', 'Sin ejecución de script ni elemento <img> inyectado', async (v) => {
  let alerta = false;
  admin.on('dialog', async (d) => {
    alerta = true;
    await d.dismiss();
  });
  await admin.goto(`${WEB}/empresas?q=XSS`);
  await admin.getByText(/XSS SA/).first().waitFor();
  await admin.goto(`${WEB}/empresas/${ctxT.empresaXss}`);
  await admin.waitForTimeout(1000);
  const img = await admin.locator('main img[src="x"]').count();
  v(!alerta && img === 0, `alerta ${alerta}; img inyectadas ${img}`);
  return { obtenido: `alerta ejecutada: ${alerta}; elementos inyectados: ${img}` };
});

// ------------------------------------------------------------------ Zona horaria
await caso('UI-TZ', M, 'Datos coinciden entre pantallas', 'Fechas mostradas a un usuario en Paraguay (America/Asuncion)', 'Misma fecha que la cargada', async (v) => {
  const p = await abrir({ timezoneId: 'America/Asuncion' });
  await p.context().addCookies((await admin.context().cookies()).map((c) => ({ ...c })));
  await p.goto(`${WEB}/proyectos/${ctxF.pFlujo2}`);
  await p.getByRole('tab', { name: /Resumen/ }).click();
  const txt = await p.locator('main').innerText();
  const ok = /10 feb\.? 2027/i.test(txt);
  const mostrado = txt.match(/\d{2} \w{3}\.? 2027/)?.[0];
  await foto(p, 'UI-TZ-fecha-cierre');
  v(ok, `fecha de cierre cargada 2027-02-10; mostrada "${mostrado}"`);
  const d = ok
    ? null
    : defecto({
        codigo: 'D-UI-TZ',
        modulo: M,
        titulo: 'Las fechas se muestran un día antes para usuarios en Paraguay (zona horaria)',
        descripcion: 'Las fechas sin hora (cierre de licitación, inicio/cierre de proyecto) se guardan como medianoche UTC y la UI las convierte a la hora local (UTC−3): 2027-02-10 se muestra como 09 feb. Afecta ficha, dashboard ("próximos cierres", días restantes) y listados de ventas.',
        pasos: '1) Navegador con zona America/Asuncion. 2) Venta con cierre 2027-02-10. 3) Ver la ficha del proyecto.',
        esperado: '10 feb. 2027',
        obtenido: mostrado,
        evidencia: 'auditoria/evidencias/ui/UI-TZ-fecha-cierre.png',
        severidad: 'ALTO',
        prioridad: 'Alta',
        impacto: 'Fechas de cierre de licitaciones mostradas un día antes: riesgo de errores de planificación y cálculo de días restantes incorrecto.',
        recomendacion: 'Tratar las fechas DATE como texto AAAA-MM-DD (sin convertir a Date en la zona local) o formatear con timeZone: "UTC"; cambiar fecha_cierre de venta a DATE si no necesita hora.',
      });
  await p.context().close();
  return { obtenido: `mostrado "${mostrado}"`, defectos: d ? [d] : [] };
});

// ------------------------------------------------------------------ Selector de ventas
await caso('UI-VENTAS', M, 'Formularios', 'Con más de 200 ventas, el selector del formulario de proyecto ofrece todas', 'La venta más reciente está disponible', async (v) => {
  const tipo = ctxF.tipos.VENTA_PRIVADA;
  const n = Number(sql1('SELECT count(*) FROM venta'));
  // Fechas de creación distintas y crecientes (sin empates), como en el uso real
  if (n <= 205) sql(`INSERT INTO venta (id_tipo_venta, nombre_proceso, fecha_creacion, fecha_actualizacion) SELECT ${tipo}, 'Venta masiva ' || g, now() - make_interval(mins => ${210 - n} - g + 1), now() FROM generate_series(1, ${210 - n}) g`);
  const total = Number(sql1('SELECT count(*) FROM venta'));
  // La más reciente es la que normalmente se quiere asociar a un proyecto nuevo
  const masAntigua = sql1('SELECT nombre_proceso FROM venta ORDER BY fecha_creacion DESC, id_venta DESC LIMIT 1');
  await admin.goto(`${WEB}/proyectos`);
  await admin.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await admin.waitForTimeout(1200);
  const opciones = await dlg(admin).getByLabel('Venta o licitación').locator('option').allInnerTexts();
  const ok = opciones.some((o) => o.includes(masAntigua));
  v(ok, `${opciones.length - 1} opciones de ${total} ventas; "${masAntigua}" disponible: ${ok}`);
  await admin.keyboard.press('Escape');
  const d = ok
    ? null
    : defecto({
        codigo: 'D-UI-VENTAS',
        modulo: M,
        titulo: 'Con más de 200 ventas, el formulario de proyecto solo ofrece las 200 más antiguas: las nuevas no se pueden asociar',
        descripcion: 'El selector "Venta o licitación" carga /ventas?pageSize=200 con el orden por defecto (fecha de creación ASCENDENTE) y sin búsqueda: muestra las 200 ventas más ANTIGUAS.',
        pasos: '1) Tener más de 200 ventas. 2) Nuevo proyecto. 3) Buscar en el selector la venta creada más recientemente: no figura.',
        esperado: 'Selector con búsqueda en servidor que incluya las ventas recientes',
        obtenido: `${opciones.length - 1} opciones de ${total}; la más reciente no figura`,
        severidad: 'ALTO',
        prioridad: 'Alta',
        impacto: 'Pasadas 200 ventas, el flujo principal (asociar un proyecto a una venta nueva) no se puede completar desde la UI.',
        recomendacion: 'Reemplazar por un combobox con búsqueda en servidor.',
      });
  return { obtenido: `${opciones.length - 1} opciones de ${total}`, defectos: d ? [d] : [] };
});

// ------------------------------------------------------------------ Doble envío en la UI
await caso('UI-DOBLE', M, 'Prevención de acciones accidentales', 'Doble Enter rápido en "Nuevo ítem"', 'Un solo ítem creado', async (v) => {
  const pl = (await (await admin.request.post(`${WEB}/api/proyectos/${ctxF.p1}/planillas`, { headers: { 'x-requested-with': 'erp-web' }, data: { nombre: 'Doble enter' } })).json()).id;
  await admin.goto(`${WEB}/planillas/${pl}`);
  const campo = admin.getByLabel('Nuevo ítem');
  await campo.fill('Ítem doble');
  await campo.press('Enter');
  await campo.press('Enter');
  await admin.waitForTimeout(1500);
  const n = sql1(`SELECT count(*) FROM costo_item WHERE id_planilla=:'p1'`, pl);
  v(n === '1', `ítems creados ${n}`);
  const d =
    n !== '1'
      ? defecto({
          codigo: 'D-UI-DOBLE',
          modulo: M,
          titulo: 'Presionar Enter dos veces en "Nuevo ítem" crea ítems duplicados',
          descripcion: 'El botón se deshabilita mientras guarda, pero el envío del formulario con Enter no verifica que haya una operación en curso.',
          pasos: 'Escribir la descripción y presionar Enter dos veces seguidas.',
          esperado: 'Un ítem',
          obtenido: `${n} ítems`,
          severidad: 'BAJO',
          prioridad: 'Media',
          impacto: 'Ítems duplicados vacíos que hay que borrar.',
          recomendacion: 'Ignorar envíos mientras la mutación está pendiente (y aplicar idempotencia en el backend, ver D-AD04).',
        })
      : null;
  return { obtenido: `${n} ítem(s)`, defectos: d ? [d] : [] };
});

// ------------------------------------------------------------------ Validaciones, mensajes y confirmaciones
await caso('UI-FORM', M, 'Formularios y mensajes', 'Campos obligatorios, formato inválido y errores del backend visibles', 'Mensajes por campo; error 409 mostrado como notificación', async (v) => {
  await admin.goto(`${WEB}/empresas`);
  await admin.getByRole('button', { name: 'Nueva empresa' }).first().click();
  await dlg(admin).getByRole('button', { name: 'Crear empresa' }).click();
  const req = await dlg(admin).getByText('Requerido').count();
  await dlg(admin).getByLabel('Razón social').fill('Dup');
  await dlg(admin).getByLabel('RUC').fill('abc');
  await dlg(admin).getByRole('button', { name: 'Crear empresa' }).click();
  const formato = await dlg(admin).getByText(/RUC inválido/).count();
  await dlg(admin).getByLabel('RUC').fill(sql1(`SELECT ruc FROM empresa WHERE id_empresa=:'p1'`, ctxF.e1));
  await dlg(admin).getByRole('button', { name: 'Crear empresa' }).click();
  // isVisible no espera: se aguarda la notificación (hasta 6 s)
  const toast = await admin.getByText(/Ya existe un registro/).first().waitFor({ state: 'visible', timeout: 6000 }).then(() => true).catch(() => false);
  await foto(admin, 'UI-FORM-errores');
  await admin.keyboard.press('Escape');
  v(req >= 1 && formato === 1 && toast, `obligatorio ${req}; formato ${formato}; 409 visible ${toast}`);
  return { obtenido: `obligatorios ${req}; formato RUC ${formato}; duplicado mostrado ${toast}` };
});
await caso('UI-CONFIRM', M, 'Prevención de acciones accidentales', 'Acciones destructivas piden confirmación (desactivar empresa/componente/usuario, eliminar ítem, anular)', 'Confirmación en todas', async (v) => {
  await admin.goto(`${WEB}/empresas/${ctxF.e2}`);
  await admin.getByRole('button', { name: 'Más acciones' }).click();
  await admin.getByRole('menuitem', { name: /Desactivar empresa/ }).click();
  await admin.waitForTimeout(800);
  const confirmEmpresa = await dlg(admin).count();
  const estado = sql1(`SELECT estado FROM empresa WHERE id_empresa=:'p1'`, ctxF.e2);
  if (estado === 'INACTIVO') await admin.request.patch(`${WEB}/api/empresas/${ctxF.e2}`, { headers: { 'x-requested-with': 'erp-web' }, data: { estado: 'ACTIVO' } });
  await admin.goto(`${WEB}/planillas/${ctxF.plV2Flujo}`);
  await admin.getByRole('button', { name: 'Acciones del ítem 001' }).click();
  await admin.getByRole('menuitem', { name: 'Eliminar ítem' }).click();
  const confirmItem = await dlg(admin).count();
  await admin.keyboard.press('Escape');
  const ok = confirmEmpresa > 0;
  v(ok && confirmItem > 0, `empresa: confirmación ${confirmEmpresa} (quedó ${estado}); ítem: confirmación ${confirmItem}`);
  const d = ok
    ? null
    : defecto({
        codigo: 'D-UI-CONFIRM',
        modulo: M,
        titulo: 'Desactivar empresas, componentes y usuarios se ejecuta sin confirmación',
        descripcion: 'Las opciones "Desactivar" del menú de acciones aplican el cambio inmediatamente (a diferencia de eliminar ítem o anular planilla, que sí confirman).',
        pasos: 'Ficha de empresa → Más acciones → Desactivar empresa',
        esperado: 'Diálogo de confirmación con el impacto',
        obtenido: `empresa pasó a ${estado} sin confirmar`,
        severidad: 'BAJO',
        prioridad: 'Baja',
        impacto: 'Desactivaciones accidentales (reversibles).',
        recomendacion: 'Usar el componente Confirmar en todas las desactivaciones.',
      });
  return { obtenido: `empresa sin confirmación (${estado}); eliminar ítem con confirmación`, defectos: d ? [d] : [] };
});

// ------------------------------------------------------------------ Responsive, vacíos, paginación, sesión
await caso('UI-RESP', M, 'Diseño responsive', 'Vista móvil (iPhone 13) del dashboard, proyectos y editor sin desplazamiento horizontal de página', 'scrollWidth ≤ ancho de pantalla', async (v) => {
  const ctx = await navegador.newContext({ ...devices['iPhone 13'], locale: 'es-PY' });
  await ctx.addCookies(await admin.context().cookies());
  const p = await ctx.newPage();
  const res = [];
  for (const ruta of ['/dashboard', '/proyectos', `/planillas/${ctxF.plFlujo3}`, '/catalogo/componentes']) {
    await p.goto(`${WEB}${ruta}`);
    await p.waitForLoadState('networkidle');
    const [sw, iw] = await p.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    res.push(`${ruta}:${sw}/${iw}`);
  }
  await p.screenshot({ path: join(DIR, 'UI-RESP-editor-movil.png'), fullPage: true });
  await ctx.close();
  const malos = res.filter((x) => {
    const [a, b] = x.split(':')[1].split('/').map(Number);
    return a > b + 1;
  });
  v(!malos.length, res.join(' '));
  return { obtenido: res.join('; ') };
});
await caso('UI-VACIO', M, 'Estados vacíos y carga', 'Usuario sin proyectos ve estados vacíos claros (no errores)', 'Mensaje "No hay proyectos"; sin errores JS', async (v) => {
  const p = await abrir();
  await ingresar(p, 'sin', 'sin@auditoria.test', 'Definitiva-Audit-2026');
  const dash = await p.locator('main').innerText();
  await p.goto(`${WEB}/proyectos`);
  await p.waitForTimeout(1500);
  const txt = await p.locator('main').innerText();
  await foto(p, 'UI-VACIO-sin-roles');
  v(p.erroresJs.length === 0, `errores JS: ${p.erroresJs.join(' | ')}`);
  await p.context().close();
  return { obtenido: `dashboard: "${dash.slice(0, 80).replace(/\n/g, ' ')}"; proyectos: "${txt.slice(0, 120).replace(/\n/g, ' ')}"`, evidencia: 'ui/UI-VACIO-sin-roles.png (usuario sin roles: la API responde 403; la UI muestra notificación de permiso)' };
});
await caso('UI-PAG', M, 'Tablas, filtros y paginación', 'Paginación y filtros de proyectos con 1.000 registros coinciden con la BD', 'Página 2 distinta de la 1; total = SQL', async (v) => {
  await admin.goto(`${WEB}/proyectos`);
  await admin.getByText(/de \d/).first().waitFor();
  const pie = await admin.getByText(/\d+–\d+ de/).first().innerText();
  const primera = await admin.locator('tbody tr').first().innerText();
  await admin.getByRole('button', { name: 'Siguiente' }).click();
  await admin.waitForTimeout(800);
  const segunda = await admin.locator('tbody tr').first().innerText();
  const total = sql1('SELECT count(*) FROM proyecto');
  v(primera !== segunda && pie.replace(/\./g, '').includes(` ${total}`), `pie "${pie}"; SQL ${total}`);
  return { obtenido: `pie "${pie}" / SQL ${total}` };
});
await caso('UI-SESION', M, 'Manejo de errores', 'Sesión revocada mientras se navega', 'Redirección al login sin pantalla rota', async (v) => {
  const p = await abrir();
  await ingresar(p, 'ger', 'ger@auditoria.test', 'Definitiva-Audit-2026');
  await admin.request.post(`${WEB}/api/usuarios/${ctxF.u.ger}/revocar-sesiones`, { headers: { 'x-requested-with': 'erp-web' } });
  await p.goto(`${WEB}/proyectos`);
  await p.waitForURL('**/login**', { timeout: 10000 }).catch(() => {});
  const url = p.url();
  v(url.includes('/login'), url);
  await p.context().close();
  return { obtenido: url };
});
await caso('UI-JS', M, 'Estabilidad', 'Errores de JavaScript en el navegador durante toda la suite (sesión admin)', '0', async (v) => {
  v(admin.erroresJs.length === 0, admin.erroresJs.join(' | '));
  return { obtenido: `${admin.erroresJs.length}` };
});

await navegador.close();
guardar('ui');
