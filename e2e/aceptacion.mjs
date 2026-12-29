/**
 * Prueba de aceptación de punta a punta por la interfaz (navegador real → Next → API → PostgreSQL).
 * Recorre los criterios de aceptación y guarda capturas de cada pantalla en e2e/capturas/.
 *
 * Requisitos: API y web levantadas (web en BASE_URL) sobre una base con migraciones + seed.
 *   ADMIN_EMAIL / ADMIN_PASSWORD: credenciales del administrador semilla (primer ingreso: enrola TOTP).
 * Uso: node e2e/aceptacion.mjs
 */
import { createRequire } from 'module';
import { mkdirSync, statSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const aqui = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const { authenticator } = require(resolve(aqui, '../apps/api/node_modules/otplib'));

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@erp.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) throw new Error('Defina ADMIN_PASSWORD');
const CAPTURAS = join(aqui, 'capturas');
const DESCARGAS = join(aqui, 'test-results');
mkdirSync(CAPTURAS, { recursive: true });
mkdirSync(DESCARGAS, { recursive: true });

let nFoto = 0;
const resultados = [];
const totp = (secreto, pasos = 0) => authenticator.clone({ epoch: Date.now() + pasos * 30_000 }).generate(secreto);
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function paso(nombre, fn) {
  const t = Date.now();
  try {
    await fn();
    resultados.push({ nombre, ok: true });
    console.log(`  ✓ ${nombre} (${Date.now() - t} ms)`);
  } catch (e) {
    resultados.push({ nombre, ok: false, error: e.message });
    console.log(`  ✗ ${nombre}\n      ${e.message.split('\n')[0]}`);
    throw e;
  }
}
function afirmar(cond, msg) {
  if (!cond) throw new Error(`Falló: ${msg}`);
}

const navegador = await chromium.launch();
const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'es-PY', acceptDownloads: true, colorScheme: 'light' });
const page = await ctx.newPage();
page.setDefaultTimeout(15_000);
const erroresConsola = [];
page.on('pageerror', (e) => erroresConsola.push(e.message));

async function foto(nombre, opciones = {}) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await esperar(250);
  const archivo = join(CAPTURAS, `${String(++nFoto).padStart(2, '0')}-${nombre}.png`);
  await (opciones.pagina ?? page).screenshot({ path: archivo, fullPage: opciones.completa ?? false });
}

/** Llamadas directas a la API con la sesión del navegador (para cargar datos de contexto). */
async function api(metodo, url, body, p = page) {
  const r = await p.request.fetch(`${BASE}/api${url}`, {
    method: metodo,
    headers: { 'x-requested-with': 'erp-web', 'content-type': 'application/json' },
    data: body ? JSON.stringify(body) : undefined,
  });
  const json = await r.json().catch(() => null);
  if (!r.ok()) throw new Error(`${metodo} ${url} → ${r.status()}: ${json?.message}`);
  return json;
}
async function apiEstado(metodo, url, body, p = page) {
  const r = await p.request.fetch(`${BASE}/api${url}`, { method: metodo, headers: { 'x-requested-with': 'erp-web', 'content-type': 'application/json' }, data: body ? JSON.stringify(body) : undefined });
  return r.status();
}

async function ingresar(p, email, password, { secreto, cambiarA } = {}) {
  await p.goto(`${BASE}/login`);
  await p.getByLabel('Correo').fill(email);
  await p.getByLabel('Contraseña').fill(password);
  await p.getByRole('button', { name: 'Continuar' }).click();
  if (!secreto) {
    await p.getByText('Configure su autenticador').waitFor();
    secreto = (await p.locator('code').innerText()).trim();
    if (p === page) await foto('login-enrolar-mfa');
    await p.getByLabel('Código de verificación').fill(totp(secreto));
    await p.getByTestId('codigos-recuperacion').waitFor();
    if (p === page) await foto('login-codigos-recuperacion');
    await p.getByRole('button', { name: 'Ya los guardé, continuar' }).click();
  } else {
    await p.getByText('Verificación en dos pasos').waitFor();
    await p.getByLabel('Código de verificación').fill(totp(secreto, 1));
  }
  if (cambiarA) {
    await p.waitForURL('**/cambiar-password');
    await p.getByLabel('Contraseña temporal').fill(password);
    await p.getByLabel('Nueva contraseña').fill(cambiarA);
    await p.getByLabel('Confirmar contraseña').fill(cambiarA);
    await p.getByRole('button', { name: 'Guardar y continuar' }).click();
  }
  await p.waitForURL('**/dashboard');
  return secreto;
}

console.log(`\nPrueba de aceptación contra ${BASE}\n`);
const ids = {};
let secretoAdmin;

try {
  // ------------------------------------------------------------ 5. MFA
  await paso('5. Autenticación con doble factor (enrolamiento TOTP + códigos de recuperación)', async () => {
    await page.goto(`${BASE}/login`);
    await foto('login');
    await page.getByLabel('Correo').fill(ADMIN_EMAIL);
    await page.getByLabel('Contraseña').fill('incorrecta');
    await page.getByRole('button', { name: 'Continuar' }).click();
    await page.getByText('Credenciales inválidas').waitFor();
    secretoAdmin = await ingresar(page, ADMIN_EMAIL, ADMIN_PASSWORD);
    afirmar(/^[A-Z2-7]{16,}$/.test(secretoAdmin), 'secreto TOTP base32');
  });

  // ------------------------------------------------ Catálogo: maestros
  await paso('Maestros: tipo de cambio por UI; marcas y distribuidores', async () => {
    await page.goto(`${BASE}/catalogo/maestros`);
    await page.getByRole('tab', { name: 'Tipos de cambio' }).click();
    await page.getByLabel('PYG por 1 USD').fill('7350');
    await page.getByRole('button', { name: 'Registrar' }).click();
    await page.getByText('Tipo de cambio registrado').waitFor();
    for (const nombre of ['Fortinet', 'Hikvision', 'Ubiquiti', 'APC']) ids[`m_${nombre}`] = (await api('POST', '/maestros/marcas', { nombre })).id;
    for (const [k, rs, ruc] of [['tech', 'Distribuidora Tech SA', '80031415-9'], ['may', 'Mayorista Redes SRL', '80027182-8'], ['sec', 'SecurNet Paraguay SA', '80016180-3']]) {
      ids[`d_${k}`] = (await api('POST', '/maestros/distribuidores', { razonSocial: rs, ruc, contacto: 'Ventas corporativas' })).id;
    }
    await page.reload();
    await page.getByRole('tab', { name: 'Distribuidores' }).click();
    await foto('maestros-distribuidores');
  });

  // ---------------------------------------------- 6. Componentes
  await paso('6. Cargar componentes en el catálogo (formulario + API)', async () => {
    const un = Object.fromEntries((await api('GET', '/maestros/unidades')).map((u) => [u.abreviatura, u.id]));
    const pais = Object.fromEntries((await api('GET', '/maestros/paises')).map((u) => [u.codigo, u.id]));
    // Alta por la interfaz
    await page.goto(`${BASE}/catalogo/componentes`);
    await page.getByRole('button', { name: 'Nuevo componente' }).click();
    await page.getByRole('dialog').getByLabel('Código interno').fill('FG-50G');
    await page.getByRole('dialog').getByLabel('Unidad de medida').selectOption({ label: 'Unidad (u)' });
    await page.getByRole('dialog').getByLabel('Descripción').fill('Firewall FortiGate 50G — NGFW, 5×GE RJ45');
    await page.getByRole('dialog').getByLabel('Costo unitario de referencia').fill('650');
    await page.getByRole('dialog').getByLabel('Marca').selectOption({ label: 'Fortinet' });
    await page.getByRole('dialog').getByLabel('Modelo').fill('FG-50G');
    await page.getByRole('dialog').getByLabel('Distribuidor preferido').selectOption({ label: 'Distribuidora Tech SA' });
    await page.getByRole('dialog').getByLabel('Procedencia').selectOption({ label: 'Taiwán' });
    await foto('catalogo-nuevo-componente');
    await page.getByRole('button', { name: 'Crear componente' }).click();
    await page.waitForURL('**/catalogo/componentes/*');
    ids.FG50 = Number(new URL(page.url()).pathname.split('/').pop());
    // El alta continúa directamente con el costo de adquisición (primera alternativa)
    await page.getByRole('dialog').getByText('Nueva alternativa de adquisición').waitFor();
    afirmar((await page.getByRole('dialog').getByRole('combobox', { name: 'Proveedor', exact: true }).inputValue()) === String(ids.d_tech), 'proveedor preferido preseleccionado');
    await foto('catalogo-alta-continua-con-adquisicion');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();
    await page.getByText('Falta el costo de adquisición').waitFor();
    afirmar(!new URL(page.url()).search.includes('nuevaAlternativa'), 'al recargar no se reabre el formulario');
    const C = async (cod, d) => (ids[cod] = (await api('POST', '/componentes', { codigoComponente: cod, ...d })).id);
    await C('FC-50G-3Y', { descripcion: 'FortiCare Premium 3 años para FortiGate 50G', tipoComponente: 'BIEN', costoUnitarioReferencia: '310.50', idUnidadMedida: un.lic, idMarca: ids.m_Fortinet, modelo: 'FC-10-0050G-247-02-36', idDistribuidor: ids.d_tech, idPaisProcedencia: pais.US });
    await C('FG-100F', { descripcion: 'Firewall FortiGate 100F — 22×GE, 2×10GE SFP+', tipoComponente: 'BIEN', costoUnitarioReferencia: '2850', idUnidadMedida: un.u, idMarca: ids.m_Fortinet, modelo: 'FG-100F', idDistribuidor: ids.d_tech, idPaisProcedencia: pais.TW });
    await C('HK-DOMO-4MP', { descripcion: 'Cámara IP domo 4 MP, IR 30 m, IP67, PoE', tipoComponente: 'BIEN', costoUnitarioReferencia: '118', idUnidadMedida: un.u, idMarca: ids.m_Hikvision, modelo: 'DS-2CD2143G2-I', idDistribuidor: ids.d_sec, idPaisProcedencia: pais.CN });
    await C('HK-NVR-16', { descripcion: 'NVR 16 canales 4K, 2 bahías HDD', tipoComponente: 'BIEN', costoUnitarioReferencia: '420', idUnidadMedida: un.u, idMarca: ids.m_Hikvision, modelo: 'DS-7616NI-K2', idDistribuidor: ids.d_sec, idPaisProcedencia: pais.CN });
    await C('UB-USW-24P', { descripcion: 'Switch gestionable 24 puertos PoE+ 250 W', tipoComponente: 'BIEN', costoUnitarioReferencia: '379', idUnidadMedida: un.u, idMarca: ids.m_Ubiquiti, modelo: 'USW-24-POE', idDistribuidor: ids.d_may, idPaisProcedencia: pais.US });
    await C('UPS-3KVA', { descripcion: 'UPS online 3 kVA rack 2U', tipoComponente: 'BIEN', costoUnitarioReferencia: '1480', idUnidadMedida: un.u, idMarca: ids.m_APC, modelo: 'SRT3KRMXLI', idDistribuidor: ids.d_may, idPaisProcedencia: pais.US });
    // Recursos (catálogo propio, separado de los bienes y servicios que se venden): costo laboral ÷ horas productivas
    const R = async (cod, d, costo) => {
      ids[cod] = (await api('POST', '/recursos', { codigo: cod, ...d })).id;
      await api('POST', `/recursos/${ids[cod]}/costos`, { vigenteDesde: '2026-01-01', ...costo });
    };
    await R('HH-ING', { tipo: 'HUMANO', nombre: 'Hora de ingeniero especialista' }, { moneda: 'PYG', costoLaboralMensual: '28800000', horasProductivas: '160' });
    await R('HH-TEC', { tipo: 'HUMANO', nombre: 'Hora de técnico instalador' }, { moneda: 'PYG', costoLaboralMensual: '14400000', horasProductivas: '160' });
    await R('VIAT', { tipo: 'OPERATIVO', nombre: 'Viáticos por persona y día', idUnidadMedida: un['día'], rubroCosto: 'VIATICOS', condicionIva: 'NO_GRAVADO' }, { moneda: 'USD', costoUnitario: '40' });
    await R('TRANSP', { tipo: 'OPERATIVO', nombre: 'Transporte de equipos y personal', idUnidadMedida: un.gl, rubroCosto: 'TRANSPORTE' }, { moneda: 'PYG', costoUnitario: '650000' });
    await C('SRV-INST-FW', { descripcion: 'Instalación y configuración de firewall', tipoComponente: 'SERVICIO', modoCosto: 'POR_RECURSOS', idUnidadMedida: un.gl });
    await C('SRV-INST-CCTV', { descripcion: 'Instalación de sistema CCTV (por cámara)', tipoComponente: 'SERVICIO', modoCosto: 'POR_RECURSOS', idUnidadMedida: un.u });
    await api('PUT', `/componentes/${ids.FG50}/precios`, { idDistribuidor: ids.d_tech, costoAdquisicion: '620', moneda: 'USD', codigoProveedor: 'FG-50G-BDL' });
    await api('PUT', `/componentes/${ids.FG50}/precios`, { idDistribuidor: ids.d_may, costoAdquisicion: '641.90', moneda: 'USD' });
    await api('PUT', `/componentes/${ids['HK-DOMO-4MP']}/precios`, { idDistribuidor: ids.d_sec, costoAdquisicion: '112', moneda: 'USD' });
    await api('PUT', `/componentes/${ids['SRV-INST-CCTV']}/recursos`, { recursos: [{ idRecurso: ids['HH-TEC'], cantidad: '2.5' }, { idRecurso: ids['HH-ING'], cantidad: '0.5' }, { idRecurso: ids.TRANSP, cantidad: '0.05' }] });
  });

  await paso('10a. Definir un servicio con recursos asociados (UI)', async () => {
    await page.goto(`${BASE}/catalogo/componentes/${ids['SRV-INST-FW']}`);
    for (const [cod, cant] of [['HH-ING', '8'], ['HH-TEC', '4'], ['VIAT', '1']]) {
      await page.getByRole('button', { name: 'Agregar recurso' }).first().click();
      await page.getByRole('dialog').getByLabel('Buscar recurso').fill(cod);
      await page.getByRole('dialog').getByRole('button').filter({ hasText: cod }).first().click();
      await page.getByLabel(`Cantidad de ${cod}`).first().fill(cant);
    }
    await page.getByRole('button', { name: 'Guardar' }).first().click();
    await page.getByText('Composición guardada').waitFor();
    // 8 × 180.000/7.350 + 4 × 90.000/7.350 + 40 = 195,918368 + 48,979592 + 40
    await page.getByText('US$ 284,90').first().waitFor();
    await foto('catalogo-servicio-por-recursos');
  });

  await paso('Catálogo: listado con filtros', async () => {
    await page.goto(`${BASE}/catalogo/componentes`);
    await page.getByText('HK-DOMO-4MP').waitFor();
    await foto('catalogo-componentes');
    await page.goto(`${BASE}/catalogo/componentes/${ids.FG50}`);
    await page.getByText('Alternativas de adquisición', { exact: true }).waitFor();
    await page.getByText(/alternativas migradas están pendientes de revisión/).waitFor();
    await foto('catalogo-ficha-componente');
  });

  // ------------------------------------------------- 1. Empresa (UI)
  await paso('1. Crear una empresa (UI)', async () => {
    await page.goto(`${BASE}/empresas`);
    await page.getByRole('button', { name: 'Nueva empresa' }).first().click();
    await page.getByRole('dialog').getByLabel('Razón social').fill('Hospital Central SA');
    await page.getByRole('dialog').getByLabel('Nombre comercial').fill('Hospital Central');
    await page.getByRole('dialog').getByLabel('RUC').fill('80012345-6');
    await page.getByRole('dialog').getByLabel('Dirección').fill('Av. Mariscal López 1234, Asunción');
    await page.getByRole('dialog').getByLabel('Teléfono').fill('+595 21 600 000');
    await page.getByRole('dialog').getByLabel('Correo').fill('compras@hospitalcentral.com.py');
    await page.getByRole('button', { name: 'Crear empresa' }).click();
    await page.waitForURL(/\/empresas\/\d+$/);
    ids.empresa = Number(page.url().split('/').pop());
    for (const [rs, ruc] of [['Cooperativa Agroindustrial del Este Ltda.', '80098765-1'], ['Logística Mercosur SRL', '80054321-0'], ['Universidad Tecnológica del Sur', '80011223-4']]) {
      ids[`e_${ruc}`] = (await api('POST', '/empresas', { razonSocial: rs, ruc })).id;
    }
    await page.goto(`${BASE}/empresas`);
    await page.getByText('Logística Mercosur SRL').waitFor();
    await foto('empresas');
  });

  // ----------------------------------------------- 2-3. Proyecto + venta
  await paso('2-3. Crear venta (licitación DNCP) y proyecto asociado; otro sin venta (UI)', async () => {
    const tipos = await api('GET', '/tipos-venta');
    const ent = await api('GET', '/entidades-licitantes');
    const lic = tipos.find((t) => t.codigo === 'LICITACION').id;
    const priv = tipos.find((t) => t.codigo === 'VENTA_PRIVADA').id;
    ids.venta = (await api('POST', '/ventas', { idTipoVenta: lic, idEntidad: ent.find((e) => e.nombre === 'DNCP').id, numeroReferencia: 'ID 452871', nombreProceso: 'LPN 12/2026 — Red de datos, seguridad perimetral y CCTV', fechaPublicacion: '2026-11-10', fechaCierre: '2026-12-06', montoReferencial: '1250000000', monedaMonto: 'PYG', estado: 'EN_PREPARACION' })).id;
    const v2 = (await api('POST', '/ventas', { idTipoVenta: lic, idEntidad: ent.find((e) => e.nombre === 'ITAIPU').id, numeroReferencia: 'CI 1187/2026', nombreProceso: 'Ampliación de data center y UPS', fechaCierre: '2027-01-28', montoReferencial: '480000', monedaMonto: 'USD', estado: 'PUBLICADA' })).id;
    const v3 = (await api('POST', '/ventas', { idTipoVenta: priv, nombreProceso: 'Cotización directa — videovigilancia de depósitos' })).id;
    await page.goto(`${BASE}/proyectos`);
    await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
    await page.getByRole('dialog').getByLabel('Empresa').selectOption({ label: 'Hospital Central SA' });
    await page.getByRole('dialog').getByLabel('Nombre del proyecto').fill('Red de datos, firewall y CCTV — Hospital Central');
    await page.getByRole('dialog').getByLabel('Estado').selectOption({ label: 'Preventa' });
    await page.getByRole('dialog').getByLabel('Prioridad').selectOption({ label: 'Alta' });
    await page.getByRole('dialog').getByLabel('Venta o licitación').selectOption({ index: 1 });
    await page.getByRole('dialog').getByLabel('Inicio').fill('2026-11-15');
    await page.getByRole('dialog').getByLabel('Descripción').fill('Renovación de la seguridad perimetral, red de acceso PoE y videovigilancia de 24 cámaras para el edificio central.');
    await foto('proyecto-nuevo');
    await page.getByRole('button', { name: 'Crear proyecto' }).click();
    await page.waitForURL(/\/proyectos\/\d+$/);
    ids.proyecto = Number(page.url().split('/').pop());
    const yo = (await api('GET', '/auth/me')).id;
    ids.p2 = (await api('POST', '/proyectos', { idEmpresa: ids['e_80098765-1'], idVenta: v2, nombre: 'Data center y energía — planta industrial', estado: 'PREVENTA', prioridad: 'CRITICA', idResponsable: yo })).id;
    ids.p3 = (await api('POST', '/proyectos', { idEmpresa: ids['e_80054321-0'], idVenta: v3, nombre: 'Videovigilancia de depósitos', estado: 'PROPUESTA_PRESENTADA', prioridad: 'MEDIA', idResponsable: yo })).id;
    ids.p4 = (await api('POST', '/proyectos', { idEmpresa: ids['e_80011223-4'], nombre: 'Wi-Fi campus — análisis preliminar', estado: 'IDENTIFICADO', prioridad: 'BAJA' })).id;
    await api('PATCH', `/proyectos/${ids.proyecto}`, { idResponsable: yo });
  });

  // ----------------------------------------------------- 4. Equipo
  await paso('4. Asignar usuarios y roles al proyecto (UI)', async () => {
    const roles = await api('GET', '/roles');
    const rol = (c) => roles.find((r) => r.codigo === c).id;
    ids.uPreventa = (await api('POST', '/usuarios', { nombre: 'Lucía', apellido: 'Benítez', email: 'lucia.benitez@erp.local', passwordTemporal: 'Temporal-Lucia-2026', rolesGlobales: [] })).id;
    ids.uAsesor = (await api('POST', '/usuarios', { nombre: 'Martín', apellido: 'Giménez', email: 'martin.gimenez@erp.local', passwordTemporal: 'Temporal-Martin-2026', rolesGlobales: [rol('ASESOR_COMERCIAL')] })).id;
    await page.goto(`${BASE}/proyectos/${ids.proyecto}`);
    await page.getByRole('tab', { name: /Equipo/ }).click();
    await page.getByLabel('Usuario', { exact: true }).selectOption({ label: 'Lucía Benítez · lucia.benitez@erp.local' });
    await page.getByLabel('Rol en el proyecto').selectOption({ label: 'Ingeniero de preventa' });
    await page.getByRole('button', { name: 'Asignar' }).click();
    await page.getByText('Miembro asignado').waitFor();
    await page.getByLabel('Usuario', { exact: true }).selectOption({ label: 'Martín Giménez · martin.gimenez@erp.local' });
    await page.getByLabel('Rol en el proyecto').selectOption({ label: 'Asesor comercial' });
    await page.getByRole('button', { name: 'Asignar' }).click();
    await page.locator('li').filter({ hasText: 'Martín Giménez' }).waitFor();
    await foto('proyecto-equipo');
    // La misma persona con otro rol en otro proyecto
    await api('POST', `/proyectos/${ids.p2}/miembros`, { idUsuario: ids.uPreventa, idRol: rol('COORDINADOR_PROYECTO') });
  });

  // ----------------------------------------------------- 7. Planilla
  await paso('7. Crear una planilla de costos para el proyecto (UI)', async () => {
    await page.getByRole('tab', { name: /Costeo/ }).click();
    await page.getByText('Proyecto pendiente de costeo').waitFor();
    await foto('proyecto-costeo-vacio');
    await page.getByRole('button', { name: 'Nueva planilla' }).first().click();
    await page.getByRole('dialog').getByLabel('Nombre').fill('Seguridad perimetral, red PoE y CCTV');
    await page.getByRole('button', { name: 'Crear y abrir editor' }).click();
    await page.waitForURL(/\/planillas\/\d+$/);
    ids.planilla = Number(page.url().split('/').pop());
  });

  const agregarItem = async (desc) => {
    await page.getByLabel('Nuevo ítem').fill(desc);
    await page.getByRole('button', { name: 'Agregar ítem' }).click();
    await page.getByLabel(new RegExp(`Descripción del ítem`)).last().waitFor();
    await page.waitForFunction((d) => [...document.querySelectorAll('input')].some((i) => i.value === d), desc);
  };
  const agregarComp = async (codItem, cod, { cantidad = '1', dist, ro, nro } = {}) => {
    await page.getByRole('button', { name: `Acciones del ítem ${codItem}` }).click();
    await page.getByRole('menuitem', { name: 'Agregar componente' }).click();
    await page.getByRole('dialog').getByLabel('Buscar componente').fill(cod);
    await page.getByRole('option').filter({ hasText: cod }).first().click();
    if (dist) await page.getByRole('dialog').locator('label').filter({ hasText: dist }).click();
    await page.getByRole('dialog').getByLabel(/Cantidad \(/).fill(cantidad);
    if (ro) {
      await page.getByRole('dialog').getByLabel('Registro de oportunidad').check();
      if (nro) await page.getByRole('dialog').getByPlaceholder('N.º de registro (opcional)').fill(nro);
    }
    await page.getByRole('dialog').getByRole('button', { name: 'Agregar', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
  };

  await paso('8. Ítem con un componente (precio del distribuidor preferido)', async () => {
    await agregarItem('Firewall perimetral — sede central');
    await page.getByRole('button', { name: 'Acciones del ítem 001' }).click();
    await page.getByRole('menuitem', { name: 'Agregar componente' }).click();
    await page.getByLabel('Buscar componente').fill('FG-50G');
    await page.getByRole('option').filter({ hasText: 'FG-50G' }).first().click();
    await page.getByRole('dialog').getByText('Alternativa de adquisición', { exact: true }).waitFor();
    await foto('planilla-agregar-componente');
    await page.getByRole('dialog').getByRole('button', { name: 'Agregar', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await page.getByText('US$ 620,00').first().waitFor();
  });

  await paso('9 + 12. Ítem con varios componentes y registro de oportunidad', async () => {
    await agregarItem('FortiGate 50G + FortiCare 3 años — sucursales');
    await agregarComp('002', 'FG-50G', { cantidad: '2', dist: 'Mayorista Redes SRL', ro: true, nro: 'DR-FTNT-2026-0912' });
    await agregarComp('002', 'FC-50G-3Y', { cantidad: '2' });
    // 2 × 641,90 + 2 × 310,50 = 1.904,80
    await page.getByText('US$ 1.904,80').first().waitFor();
    await page.getByText('RO parcial').waitFor();
  });

  await paso('10b-11. Ítem de servicio con recursos; cantidades y costos', async () => {
    await agregarItem('Instalación y puesta en marcha de firewalls');
    await agregarComp('003', 'SRV-INST-FW', { cantidad: '3' });
    await page.getByLabel('Ver recursos').first().click();
    await page.getByText('Hora de ingeniero especialista').waitFor();
    // Más ítems por API para una planilla realista
    const p = await api('GET', `/planillas/${ids.planilla}`);
    const it4 = (await api('POST', `/planillas/${ids.planilla}/items`, { descripcion: 'Videovigilancia IP — 24 cámaras domo 4 MP' })).items.at(-1).id;
    await api('POST', `/items/${it4}/componentes`, { idComponente: ids['HK-DOMO-4MP'], idDistribuidor: ids.d_sec, cantidad: '24' });
    await api('POST', `/items/${it4}/componentes`, { idComponente: ids['HK-NVR-16'], cantidad: '2' });
    await api('POST', `/items/${it4}/componentes`, { idComponente: ids['SRV-INST-CCTV'], cantidad: '24' });
    const it5 = (await api('POST', `/planillas/${ids.planilla}/items`, { descripcion: 'Red de acceso PoE y respaldo de energía' })).items.at(-1).id;
    await api('POST', `/items/${it5}/componentes`, { idComponente: ids['UB-USW-24P'], cantidad: '3' });
    await api('POST', `/items/${it5}/componentes`, { idComponente: ids['UPS-3KVA'], cantidad: '1' });
    afirmar(p.items.length === 3, 'tres ítems creados por UI');
    await page.reload();
    await page.getByLabel('Cantidad de UB-USW-24P').waitFor();
    // Edición de cantidad en línea
    const cant = page.getByLabel('Cantidad de UB-USW-24P');
    await cant.fill('4');
    await cant.press('Enter');
    await page.getByText('US$ 1.516,00').first().waitFor(); // 4 × 379
    await foto('planilla-editor-items', { completa: true });
  });

  await paso('13-14. Cálculo automático de ítems y total de componentes', async () => {
    const p = await api('GET', `/planillas/${ids.planilla}`);
    const tot = (i) => Number(p.items[i].costoTotal);
    afirmar(tot(0) === 620, `ítem 1 = 620 (${tot(0)})`);
    afirmar(Math.abs(tot(1) - 1904.8) < 1e-9, `ítem 2 = 1904,80 (${tot(1)})`);
    const suma = p.items.filter((i) => i.estado === 'ACTIVO').reduce((s, i) => s + Number(i.costoTotal), 0);
    afirmar(Math.abs(suma - Number(p.costoComponentes)) < 1e-6, 'suma de ítems = costo de componentes');
  });

  await paso('15. Costo de ejecución con IVA incluido (UI)', async () => {
    const p = await api('GET', `/planillas/${ids.planilla}`);
    afirmar(p.modeloCalculo === 'EJECUCION_V2', 'planilla de costo de ejecución');
    afirmar(p.costoTotal === p.costoEjecucion && Number(p.costoGestiones) === 0, 'el costo total es solo ejecución (sin administración ni pólizas)');
    afirmar(Math.abs(Number(p.baseImponible) + Number(p.ivaIncluido) - Number(p.costoTotal)) < 0.0001, 'base imponible + IVA incluido = costo (no se suma IVA)');
    ids.total = p.costoTotal;
    await page.getByRole('tab', { name: 'Resumen' }).click();
    await page.getByText('IVA contenido en los costos').waitFor();
    await foto('planilla-resumen-iva', { completa: true });
    await page.getByRole('tab', { name: /Ítems y componentes/ }).click();
  });

  await paso('16. Análisis financiero: precio, administración y pólizas (UI)', async () => {
    await page.goto(`${BASE}/finanzas?proyecto=${ids.proyecto}`);
    await page.getByRole('button', { name: 'Nuevo análisis' }).first().click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Planilla de costos de referencia').locator('option').first().waitFor({ state: 'attached' });
    await d.getByLabel('Nombre del escenario').fill('Escenario esperado');
    await foto('finanzas-nuevo-analisis');
    await d.getByRole('button', { name: 'Crear análisis' }).click();
    await page.waitForURL(/\/finanzas\/\d+$/);
    ids.analisis = Number(page.url().split('/').pop());
    await page.getByTestId('indicadores').getByText('Precio de venta bruto').waitFor();
    // Pólizas (Pantalla 3): fiel cumplimiento con los valores sugeridos del tipo
    await page.getByRole('tab', { name: /Pólizas/ }).click();
    await page.getByRole('button', { name: 'Agregar póliza' }).first().click();
    await page.getByRole('dialog').getByLabel('Tipo de póliza').selectOption({ label: 'Garantía de fiel cumplimiento' });
    await page.getByRole('dialog').getByRole('button', { name: 'Agregar póliza' }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await page.getByText('Total pólizas').waitFor();
    await foto('finanzas-polizas');
    const a = await api('GET', `/analisis/${ids.analisis}`);
    const pvb = Number(a.resultado.precioVentaBruto);
    const pvn = Number(a.resultado.precioVentaNeto);
    afirmar(Math.abs(pvn * 1.1 - pvb) < 0.01, `PV bruto = PV neto × 1,10 (${pvb} / ${pvn})`);
    afirmar(Math.abs(Number(a.resultado.costoAdministrativoInterno) - pvb * 0.015) < 0.01, 'administración interna = 1,5 % del PV bruto');
    afirmar(Math.abs(Number(a.resultado.costoAdministrativoExterno) - pvn * 0.2) < 0.01, 'administración externa = 20 % del PV neto');
    afirmar(Math.abs(Number(a.polizas[0].costoCalculado) - pvb * 0.3 * 0.004) < 0.01, 'fiel cumplimiento = PV bruto × 30 % × 0,4 %');
    const un = Number(a.resultado.utilidadDespuesImpuestos);
    afirmar(un >= pvn * 0.35 - 0.01 && un - pvn * 0.35 < 1, `utilidad neta ≈ 35 % del PV neto (${un} / ${pvn * 0.35})`);
    for (const [tab, nombre] of [['Resumen', 'finanzas-resumen'], ['Configuración', 'finanzas-configuracion'], ['Formación del precio', 'finanzas-formacion-precio'], ['Rentabilidad', 'finanzas-rentabilidad'], ['Comparación', 'finanzas-comparacion']]) {
      await page.getByRole('tab', { name: new RegExp(tab) }).click();
      await esperar(400);
      await foto(nombre, { completa: true });
    }
    // Simulador (Pantalla 6): cambia un parámetro sin guardar
    await page.getByRole('tab', { name: /Simulador/ }).click();
    await page.locator('#sim-porcentajeAdminExterno').fill('15');
    await page.waitForResponse((r) => r.url().includes('/simular') && r.ok());
    await esperar(400);
    await foto('finanzas-simulador', { completa: true });
    const despues = await api('GET', `/analisis/${ids.analisis}`);
    afirmar(despues.resultado.costoAdministrativoExterno === a.resultado.costoAdministrativoExterno, 'el simulador no guarda');
    ids.pvb = a.resultado.precioVentaBruto;
  });

  await paso('17-18. Persistencia: recargar y consultar luego', async () => {
    await page.goto(`${BASE}/proyectos/${ids.proyecto}`);
    await page.getByText('Planilla activa').waitFor();
    await foto('proyecto-costeo-resumen');
    await page.goto(`${BASE}/planillas/${ids.planilla}`);
    const p = await api('GET', `/planillas/${ids.planilla}`);
    afirmar(p.costoTotal === ids.total && p.items.length === 5 && p.costosAdmin.length === 0, 'datos persistidos');
    const a = await api('GET', `/analisis/${ids.analisis}`);
    afirmar(a.resultado.precioVentaBruto === ids.pvb && a.polizas.length === 1, 'análisis financiero persistido');
  });

  await paso('Flujo de aprobación: enviar a revisión y aprobar (UI)', async () => {
    await page.getByRole('button', { name: 'Enviar a revisión' }).click();
    await page.getByText('Planilla enviada a revisión').waitFor();
    await page.getByRole('button', { name: 'Aprobar', exact: true }).click();
    await foto('planilla-confirmar-aprobacion');
    await page.getByRole('button', { name: 'Aprobar planilla' }).click();
    await page.getByText('Planilla aprobada').waitFor();
    await page.getByText(/No puede modificarse/).waitFor();
    afirmar((await page.getByLabel('Nuevo ítem').count()) === 0, 'sin edición en planilla aprobada');
    await foto('planilla-aprobada');
  });

  await paso('19. Nueva versión sin perder la anterior (UI)', async () => {
    await page.getByRole('button', { name: 'Nueva versión' }).click();
    await page.waitForURL((u) => !u.pathname.endsWith(`/${ids.planilla}`));
    ids.v2 = Number(page.url().split('/').pop());
    await page.getByText('versión 2 de 2').waitFor();
    // Cambio en la v2: reemplazar el UPS por 2 unidades
    const cant = page.getByLabel('Cantidad de UPS-3KVA');
    await cant.fill('2');
    await cant.press('Enter');
    await page.waitForResponse((r) => r.url().includes('/item-componentes/') && r.ok());
    const v1 = await api('GET', `/planillas/${ids.planilla}`);
    const v2 = await api('GET', `/planillas/${ids.v2}`);
    afirmar(v1.estado === 'APROBADA' && v1.costoTotal === ids.total, 'v1 intacta');
    afirmar(Number(v2.costoTotal) > Number(v1.costoTotal), 'v2 con cambios');
    await page.getByText(/versión 2 de 2/).click();
    await foto('planilla-versiones');
    await page.keyboard.press('Escape');
  });

  await paso('20. Exportar la planilla a Excel y PDF (UI)', async () => {
    for (const [fmt, ext, magia] of [['Excel (.xlsx)', 'xlsx', 'PK'], ['PDF', 'pdf', '%PDF']]) {
      await page.getByRole('button', { name: 'Exportar' }).click();
      const [descarga] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: fmt }).click()]);
      const destino = join(DESCARGAS, `planilla-v2.${ext}`);
      await descarga.saveAs(destino);
      const { readFileSync } = await import('fs');
      afirmar(readFileSync(destino).subarray(0, magia.length).toString() === magia, `${ext} válido`);
      afirmar(statSync(destino).size > 3000, `${ext} con contenido`);
    }
  });

  await paso('Trazabilidad histórica: el FortiGate 50G en varios proyectos', async () => {
    // Otro proyecto usa el mismo equipo (aprobado) para alimentar el historial
    const pl = await api('POST', `/proyectos/${ids.p3}/planillas`, { nombre: 'Firewall depósito central', tipoCambio: '7280' });
    const it = (await api('POST', `/planillas/${pl.id}/items`, { descripcion: 'FortiGate 50G + FortiCare' })).items[0].id;
    await api('POST', `/items/${it}/componentes`, { idComponente: ids.FG50, idDistribuidor: ids.d_tech, cantidad: '1', registroOportunidad: true, numeroRegistro: 'DR-FTNT-2026-0877' });
    await api('POST', `/items/${it}/componentes`, { idComponente: ids['FC-50G-3Y'], cantidad: '1' });
    await api('POST', `/planillas/${pl.id}/enviar-revision`);
    await api('POST', `/planillas/${pl.id}/aprobar`);
    await page.goto(`${BASE}/catalogo/componentes/${ids.FG50}?tab=traza`);
    await page.getByText('Historial de uso en planillas').waitFor();
    await page.getByText('Cotizado junto con').waitFor();
    await foto('trazabilidad-componente', { completa: true });
    await page.goto(`${BASE}/trazabilidad`);
    await page.getByText('FG-50G').first().waitFor();
    await foto('trazabilidad-buscador');
  });

  await paso('21. Un usuario sin permisos no puede realizar acciones restringidas', async () => {
    const ctx2 = await navegador.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'es-PY' });
    const p2 = await ctx2.newPage();
    await ingresar(p2, 'martin.gimenez@erp.local', 'Temporal-Martin-2026', { cambiarA: 'Definitiva-Martin-2026' });
    await p2.goto(`${BASE}/planillas/${ids.v2}`);
    await p2.getByText('Seguridad perimetral, red PoE y CCTV').first().waitFor();
    afirmar((await p2.getByLabel('Nuevo ítem').count()) === 0, 'asesor no ve edición');
    afirmar((await p2.getByRole('button', { name: 'Enviar a revisión' }).count()) === 0, 'asesor no puede enviar a revisión');
    afirmar((await apiEstado('POST', `/planillas/${ids.v2}/items`, { descripcion: 'x' }, p2)) === 403, 'API: editar → 403');
    afirmar((await apiEstado('POST', `/planillas/${ids.v2}/aprobar`, undefined, p2)) === 403, 'API: aprobar → 403');
    afirmar((await apiEstado('GET', '/usuarios', undefined, p2)) === 403, 'API: usuarios → 403');
    afirmar((await p2.getByRole('link', { name: 'Usuarios' }).count()) === 0, 'menú de administración oculto');
    await p2.screenshot({ path: join(CAPTURAS, `${String(++nFoto).padStart(2, '0')}-permisos-asesor-solo-lectura.png`) });
    await ctx2.close();
  });

  await paso('Dashboard con datos reales y filtros', async () => {
    await api('POST', `/planillas/${ids.v2}/enviar-revision`);
    await page.goto(`${BASE}/dashboard`);
    await page.getByText('Costo total aprobado').waitFor();
    await page.getByText('Planillas en revisión').first().waitFor();
    await foto('dashboard');
    await page.goto(`${BASE}/proyectos`);
    await page.getByText('Wi-Fi campus — análisis preliminar').waitFor();
    await foto('proyectos');
    await page.goto(`${BASE}/proyectos/${ids.proyecto}`);
    await page.getByRole('tab', { name: /Resumen/ }).click();
    await foto('proyecto-ficha');
    await page.goto(`${BASE}/ventas`);
    await foto('ventas');
    await page.goto(`${BASE}/admin/roles`);
    await foto('roles-permisos');
    await page.goto(`${BASE}/admin/auditoria`);
    await page.getByText('APROBAR').first().waitFor();
    await foto('auditoria');
  });

  await paso('Tema oscuro y vista móvil', async () => {
    const oscuro = await navegador.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'es-PY', colorScheme: 'dark', storageState: await ctx.storageState() });
    const po = await oscuro.newPage();
    await po.goto(`${BASE}/planillas/${ids.v2}`);
    await po.getByText('Seguridad perimetral, red PoE y CCTV').first().waitFor();
    await po.waitForLoadState('networkidle');
    await po.screenshot({ path: join(CAPTURAS, `${String(++nFoto).padStart(2, '0')}-planilla-tema-oscuro.png`) });
    await po.goto(`${BASE}/dashboard`);
    await po.getByText('Costo total aprobado').waitFor();
    await po.waitForLoadState('networkidle');
    await po.screenshot({ path: join(CAPTURAS, `${String(++nFoto).padStart(2, '0')}-dashboard-tema-oscuro.png`) });
    await oscuro.close();
    const movil = await navegador.newContext({ ...devices['iPhone 13'], locale: 'es-PY', storageState: await ctx.storageState() });
    const pm = await movil.newPage();
    await pm.goto(`${BASE}/dashboard`);
    await pm.getByText('Costo total aprobado').waitFor();
    await pm.waitForLoadState('networkidle');
    await pm.screenshot({ path: join(CAPTURAS, `${String(++nFoto).padStart(2, '0')}-dashboard-movil.png`), fullPage: true });
    await movil.close();
  });
} catch {
  await page.screenshot({ path: join(DESCARGAS, 'error.png'), fullPage: true }).catch(() => {});
}

await navegador.close();
const fallidos = resultados.filter((r) => !r.ok);
if (erroresConsola.length) console.log(`\nErrores de JavaScript en el navegador:\n  ${erroresConsola.join('\n  ')}`);
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} pasos correctos · ${nFoto} capturas en e2e/capturas/`);
process.exit(fallidos.length || erroresConsola.length ? 1 : 0);
