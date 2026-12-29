/**
 * Especificación «Reingeniería del catálogo de recursos, cálculo de servicios y formación del precio»: catálogo
 * centralizado de recursos, servicios por recursos, planilla flexible, snapshots y controles de duplicación (§2–§6, §11).
 * Casos §13 por la API contra PostgreSQL real (erp_test). Valores en guaraníes; TC de las planillas 7.500.
 *
 *   Caso A  PM 10.000.000 / 160 h productivas = 62.500 por hora; 40 h            = 2.500.000
 *   Caso B  bien 5.000.000 + servicio tercerizado 1.500.000 + servicio por recursos 2.000.000
 *           + recurso humano directo 500.000 + recurso operativo 800.000          = 9.800.000
 *   Caso F  un nuevo costo del PM después de aprobar la planilla no altera la planilla aprobada
 */
import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { limpiarDatosNegocio, prepararBd } from '../helpers/db';
import { Cliente, cliente, crearApp, ingresar } from '../helpers/app';

const prisma = new PrismaClient();
let app: INestApplication;
let admin: Cliente;
const ids: Record<string, number> = {};
const PASS = 'Temporal-Segura-2026';
const PASS2 = 'Definitiva-Segura-2026';
const hoy = new Date().toISOString().slice(0, 10);

type Linea = { id: number; tipoLinea: string; codigoSnapshot: string; costoTotalLocal: string; costoUnitarioOriginal: string; monedaOriginal: string; idRecursoCosto: number | null; recursos: Recurso[] };
type Recurso = { id: number; idRecursoInterno: number | null; cantidad: string; cantidadOriginal: string | null; origen: string; eliminado: boolean; costoTotalUsd: string };

async function usuario(email: string, roles: string[] = []) {
  const todos = (await admin.get('/roles')).body as { id: number; codigo: string }[];
  const r = await admin.post('/usuarios', { nombre: 'Usuario', apellido: 'Recursos', email, passwordTemporal: PASS, rolesGlobales: roles.map((c) => todos.find((x) => x.codigo === c)!.id) });
  expect(r.status).toBe(201);
  const c = cliente(app);
  await ingresar(c, email, PASS);
  await c.post('/auth/password', { actual: PASS, nueva: PASS2, confirmacion: PASS2 });
  return c;
}
const unidad = async (abrev: string) => ((await admin.get('/maestros/unidades')).body as { id: number; abreviatura: string }[]).find((u) => u.abreviatura === abrev)!.id;
async function recurso(body: object, costo?: object) {
  const r = await admin.post('/recursos', body);
  expect(r.status).toBe(201);
  if (costo) expect((await admin.post(`/recursos/${r.body.id}/costos`, { vigenteDesde: '2026-01-01', moneda: 'PYG', ...costo })).status).toBe(201);
  return r.body.id as number;
}
async function planilla(nombre: string) {
  const pl = await admin.post(`/proyectos/${ids.proyecto}/planillas`, { nombre, tipoCambio: '7500' });
  expect(pl.status).toBe(201);
  const it = await admin.post(`/planillas/${pl.body.id}/items`, { descripcion: 'Implementación' });
  return { idPlanilla: pl.body.id as number, idItem: it.body.items[0].id as number };
}
const lineas = (p: { items: { componentes: Linea[] }[] }) => p.items[0].componentes;

beforeAll(async () => {
  prepararBd();
  await limpiarDatosNegocio(prisma);
  app = await crearApp();
  admin = cliente(app);
  await ingresar(admin, process.env.SEED_ADMIN_EMAIL!, process.env.SEED_ADMIN_PASSWORD!);
  await admin.post('/tipos-cambio', { fecha: '2026-01-01', valor: '7500', fuente: 'Prueba' }).expect(201);
  const empresa = (await admin.post('/empresas', { razonSocial: 'Cliente Recursos SA', ruc: '80088001-1' })).body.id;
  ids.proyecto = (await admin.post('/proyectos', { idEmpresa: empresa, nombre: 'Implementación de red' })).body.id;
  const u = await unidad('u');
  ids.bien = (await admin.post('/componentes', { codigoComponente: 'SW-24', descripcion: 'Switch 24 puertos', tipoComponente: 'BIEN', idUnidadMedida: u, costoUnitarioReferencia: '5000000', monedaReferencia: 'PYG' })).body.id;
  ids.tercerizado = (
    await admin.post('/componentes', { codigoComponente: 'SRV-CERT', descripcion: 'Certificación de cableado (tercerizado)', tipoComponente: 'SERVICIO', modoCosto: 'DIRECTO', idUnidadMedida: u, costoUnitarioReferencia: '1500000', monedaReferencia: 'PYG' })
  ).body.id;
  ids.servicio = (await admin.post('/componentes', { codigoComponente: 'SRV-PM', descripcion: 'Gestión del proyecto', tipoComponente: 'SERVICIO', modoCosto: 'POR_RECURSOS', idUnidadMedida: await unidad('gl') })).body.id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('Catálogo centralizado de recursos (§2–§3)', () => {
  it('caso A: costo por hora = costo laboral mensual total ÷ horas productivas', async () => {
    ids.pm = await recurso({ tipo: 'HUMANO', nombre: 'Project Manager', puesto: 'PM' }, { costoLaboralMensual: '10000000', horasProductivas: '160' });
    ids.tec = await recurso({ tipo: 'HUMANO', nombre: 'Técnico instalador' }, { costoLaboralMensual: '8000000', horasProductivas: '160' });
    ids.viatico = await recurso({ tipo: 'OPERATIVO', nombre: 'Viático diario', idUnidadMedida: await unidad('día') }, { costoUnitario: '200000' });
    const lista = (await admin.get('/recursos')).body as { id: number; codigo: string; tipo: string; condicionIva: string; costoVigente: { costoUnitario: string; costoLaboralMensual: string | null } }[];
    const pm = lista.find((r) => r.id === ids.pm)!;
    expect(pm).toMatchObject({ codigo: 'RH-001', tipo: 'HUMANO', condicionIva: 'NO_GRAVADO' });
    expect(pm.costoVigente.costoUnitario).toBe('62500');
    expect(lista.find((r) => r.id === ids.viatico)).toMatchObject({ codigo: 'RO-001', condicionIva: 'GRAVADO', costoVigente: { costoUnitario: '200000' } });
    // Un humano exige costo laboral y horas; un operativo, costo unitario
    expect((await admin.post(`/recursos/${ids.pm}/costos`, { vigenteDesde: '2026-02-01', costoUnitario: '1' })).body.codigo).toBe('DATOS_INCOMPLETOS');
    expect((await admin.post(`/recursos/${ids.viatico}/costos`, { vigenteDesde: '2026-02-01', costoLaboralMensual: '1', horasProductivas: '1' })).body.codigo).toBe('DATOS_INCOMPLETOS');
    expect((await admin.get('/recursos?tipo=OPERATIVO')).body).toHaveLength(1);
  });

  it('un material puede referenciar un componente del catálogo maestro sin duplicar su costo', async () => {
    ids.material = await recurso({ tipo: 'MATERIAL', nombre: 'Switch (consumo)', idComponente: ids.bien });
    const m = ((await admin.get('/recursos')).body as { id: number; costoDelComponente: boolean; costoVigente: { costoUnitario: string; origen: string } }[]).find((r) => r.id === ids.material)!;
    expect(m).toMatchObject({ costoDelComponente: true, costoVigente: { costoUnitario: '5000000', origen: 'COMPONENTE' } });
    expect((await admin.post(`/recursos/${ids.material}/costos`, { vigenteDesde: '2026-02-01', costoUnitario: '1' })).body.codigo).toBe('COSTO_DEL_COMPONENTE');
    // Un material no puede referenciar un servicio; un humano no puede referenciar un bien
    expect((await admin.post('/recursos', { tipo: 'MATERIAL', nombre: 'x', idComponente: ids.tercerizado })).body.codigo).toBe('COMPONENTE_NO_BIEN');
    expect((await admin.post('/recursos', { tipo: 'HUMANO', nombre: 'x', idComponente: ids.bien })).body.codigo).toBe('COMPONENTE_NO_SERVICIO');
  });

  it('el costo laboral y el costo por hora individual son sensibles; los costos no laborales requieren administrar recursos', async () => {
    const lector = await usuario('lector.recursos@erp.test', ['ASESOR_COMERCIAL']);
    const lista = (await lector.get('/recursos')).body as { id: number; tieneCostoVigente: boolean; costoVigente: unknown; historialCostos: unknown }[];
    expect(lista.find((r) => r.id === ids.pm)).toMatchObject({ tieneCostoVigente: true, costoVigente: null, historialCostos: null });
    expect(lista.find((r) => r.id === ids.viatico)!.costoVigente).not.toBeNull();
    expect((await lector.post('/recursos', { tipo: 'OPERATIVO', nombre: 'x' })).status).toBe(403);
    expect((await lector.post(`/recursos/${ids.pm}/costos`, { vigenteDesde: '2026-03-01', costoLaboralMensual: '1', horasProductivas: '160' })).status).toBe(403);
    expect((await lector.post(`/recursos/${ids.viatico}/costos`, { vigenteDesde: '2026-03-01', costoUnitario: '1' })).status).toBe(403);
    // La auditoría del costo laboral no guarda importes
    const aud = await prisma.auditoria.findFirst({ where: { entidad: 'RECURSO_COSTO', idRegistro: String((await prisma.recursoCosto.findFirst({ where: { idRecurso: ids.pm } }))!.id) } });
    expect(aud).not.toBeNull();
    expect(JSON.stringify(aud!.valorNuevo)).not.toMatch(/10000000/);
  });
});

describe('Servicios por recursos (§4)', () => {
  it('«Agregar recurso» usa el catálogo de recursos y el costo es Σ cantidad × costo unitario', async () => {
    const r = await admin.put(`/componentes/${ids.servicio}/recursos`, { recursos: [{ idRecurso: ids.pm, cantidad: '32' }] });
    expect(r.status).toBe(200);
    // 32 h × 62.500 = 2.000.000 Gs ÷ 7.500 = 266,6667 USD
    expect(r.body.costoUnitarioReferencia).toBe('266.6667');
    const ficha = (await admin.get(`/componentes/${ids.servicio}`)).body;
    expect(ficha.recursos[0]).toMatchObject({ idRecurso: null, idRecursoInterno: ids.pm });
    expect(ficha.desgloseRecursos?.hojas?.[0] ?? ficha.desglose?.hojas?.[0]).toMatchObject({ clase: 'RECURSO', codigo: 'RH-001', costoOriginal: '62500', moneda: 'PYG' });
    expect((await admin.put(`/componentes/${ids.servicio}/recursos`, { recursos: [{ idComponente: ids.bien, cantidad: '1' }] })).body.codigo).toBe('RECURSO_NO_CATALOGO');
  });

  it('un nuevo costo del recurso actualiza el costo de referencia del servicio', async () => {
    const otro = await admin.post('/componentes', { codigoComponente: 'SRV-INST', descripcion: 'Instalación', tipoComponente: 'SERVICIO', modoCosto: 'POR_RECURSOS', idUnidadMedida: await unidad('gl') });
    await admin.put(`/componentes/${otro.body.id}/recursos`, { recursos: [{ idRecurso: ids.viatico, cantidad: '1' }] }).expect(200);
    expect((await admin.get(`/componentes/${otro.body.id}`)).body.costoUnitarioReferencia).toBe('26.6667');
    const c = await admin.post(`/recursos/${ids.viatico}/costos`, { vigenteDesde: hoy, moneda: 'PYG', costoUnitario: '225000' });
    expect(c.status).toBe(201);
    expect((await admin.get(`/componentes/${otro.body.id}`)).body.costoUnitarioReferencia).toBe('30');
    ids.viaticoNuevo = 225000;
  });
});

describe('Planilla flexible (§5) — caso B, composición editable y snapshots', () => {
  it('caso B: bienes, servicio tercerizado, servicio por recursos y recursos directos en un mismo ítem = 9.800.000', async () => {
    const { idPlanilla, idItem } = await planilla('Caso B');
    ids.planillaB = idPlanilla;
    await admin.post(`/items/${idItem}/componentes`, { idComponente: ids.bien, usarCostoReferencia: true }).expect(201);
    await admin.post(`/items/${idItem}/componentes`, { idComponente: ids.tercerizado, usarCostoReferencia: true }).expect(201);
    await admin.post(`/items/${idItem}/componentes`, { idComponente: ids.servicio }).expect(201);
    await admin.post(`/items/${idItem}/recursos`, { idRecurso: ids.pm, cantidad: '8' }).expect(201);
    const r = await admin.post(`/items/${idItem}/recursos`, { idRecurso: ids.viatico, cantidad: '4' });
    expect(r.status).toBe(201);
    const ls = lineas(r.body);
    expect(ls.map((l) => [l.codigoSnapshot, l.costoTotalLocal])).toEqual([
      ['SW-24', '5000000'],
      ['SRV-CERT', '1500000'],
      ['SRV-PM', '2000000'],
      ['RH-001', '500000'],
      ['RO-001', '900000'],
    ]);
    // El viático tomó el costo vigente hoy (225.000); con 200.000 por día el total del caso B es 9.800.000
    await admin.patch(`/item-componentes/${ls[4].id}`, { costoUnitarioOriginal: '200000', monedaOriginal: 'PYG' }).expect(200);
    const p = (await admin.get(`/planillas/${idPlanilla}`)).body;
    expect(p.items[0].costoTotalLocal).toBe('9800000');
    expect(lineas(p)[3]).toMatchObject({ tipoLinea: 'RECURSO', monedaOriginal: 'PYG', costoUnitarioOriginal: '62500', tipoRecursoSnapshot: 'HUMANO', condicionIva: 'NO_GRAVADO' });
    expect(lineas(p)[3].idRecursoCosto).not.toBeNull();
  });

  it('la composición del servicio se copia y se personaliza sin alterar el catálogo (§4.3, §5.1)', async () => {
    const { idItem } = await planilla('Composición editable');
    let p = (await admin.post(`/items/${idItem}/componentes`, { idComponente: ids.servicio })).body;
    const linea = lineas(p)[0];
    expect(linea.recursos).toHaveLength(1);
    expect(linea.recursos[0]).toMatchObject({ origen: 'ESTANDAR', cantidad: '32', cantidadOriginal: '32', eliminado: false });
    // Cantidad personalizada (la original se conserva) y un recurso agregado
    p = (await admin.patch(`/item-componente-recursos/${linea.recursos[0].id}`, { cantidad: '40' })).body;
    p = (await admin.post(`/item-componentes/${linea.id}/recursos`, { idRecurso: ids.tec, cantidad: '16' })).body;
    let l = lineas(p)[0];
    expect(l.recursos.map((r) => [r.origen, r.cantidad, r.cantidadOriginal])).toEqual([
      ['ESTANDAR', '40', '32'],
      ['AGREGADO', '16', null],
    ]);
    // 40 × 62.500 + 16 × 50.000 = 3.300.000
    expect(l.costoTotalLocal).toBe('3300000');
    expect((await admin.post(`/item-componentes/${linea.id}/recursos`, { idRecurso: ids.tec, cantidad: '1' })).body.codigo).toBe('RECURSO_DUPLICADO');
    // Quitar el estándar lo marca (se conserva para comparar); quitar el agregado lo borra
    p = (await admin.del(`/item-componente-recursos/${l.recursos[0].id}`)).body;
    l = lineas(p)[0];
    expect(l.recursos[0].eliminado).toBe(true);
    expect(l.costoTotalLocal).toBe('800000');
    expect((await admin.del(`/item-componente-recursos/${l.recursos[1].id}`)).body.codigo).toBe('SERVICIO_SIN_RECURSOS');
    p = (await admin.patch(`/item-componente-recursos/${l.recursos[0].id}`, { eliminado: false })).body;
    p = (await admin.del(`/item-componente-recursos/${lineas(p)[0].recursos[1].id}`)).body;
    l = lineas(p)[0];
    expect(l.recursos).toHaveLength(1);
    expect(l.costoTotalLocal).toBe('2500000'); // caso A: 40 h × 62.500
    // El catálogo no cambió
    const ficha = (await admin.get(`/componentes/${ids.servicio}`)).body;
    expect(ficha.recursos).toHaveLength(1);
    expect(ficha.recursos[0].cantidad).toBe('32');
  });

  it('caso F: un nuevo costo del recurso no altera la planilla aprobada', async () => {
    const { idPlanilla, idItem } = await planilla('Caso F');
    await admin.post(`/items/${idItem}/recursos`, { idRecurso: ids.pm, cantidad: '40' }).expect(201);
    await admin.post(`/planillas/${idPlanilla}/enviar-revision`).expect(201);
    const ap = await admin.post(`/planillas/${idPlanilla}/aprobar`);
    expect(ap.status).toBe(201);
    expect((await admin.post(`/recursos/${ids.pm}/costos`, { vigenteDesde: hoy, moneda: 'PYG', costoLaboralMensual: '12000000', horasProductivas: '160' })).status).toBe(201);
    const p = (await admin.get(`/planillas/${idPlanilla}`)).body;
    expect(lineas(p)[0]).toMatchObject({ costoUnitarioOriginal: '62500', costoTotalLocal: '2500000' });
    // Una planilla nueva toma el costo vigente (75.000 por hora)
    const nueva = await planilla('Posterior');
    const r = await admin.post(`/items/${nueva.idItem}/recursos`, { idRecurso: ids.pm, cantidad: '40' });
    expect(lineas(r.body)[0]).toMatchObject({ costoUnitarioOriginal: '75000', costoTotalLocal: '3000000' });
    // El servicio del catálogo se recalculó con el nuevo costo; la planilla del caso B conserva el anterior
    expect((await admin.get(`/componentes/${ids.servicio}`)).body.costoUnitarioReferencia).toBe('320'); // 32 × 75.000 / 7.500
    expect((await admin.get(`/planillas/${ids.planillaB}`)).body.items[0].costoTotalLocal).toBe('9800000');
  });
});

describe('Controles de duplicación (§6, §11)', () => {
  it('advierte el mismo recurso como línea directa y dentro de un servicio del ítem, y el servicio repetido', async () => {
    const { idItem } = await planilla('Duplicaciones');
    await admin.post(`/items/${idItem}/componentes`, { idComponente: ids.servicio }).expect(201);
    await admin.post(`/items/${idItem}/componentes`, { idComponente: ids.servicio }).expect(201);
    const r = await admin.post(`/items/${idItem}/recursos`, { idRecurso: ids.pm, cantidad: '4' });
    const codigos = (r.body.advertenciasDuplicacion as { codigo: string }[]).map((a) => a.codigo);
    expect(codigos).toEqual(expect.arrayContaining(['SERVICIO_REPETIDO', 'RECURSO_EN_SERVICIO']));
  });

  it('las mismas horas como costo directo y como gasto indirecto quedan para revisión', async () => {
    const cat = (await admin.get('/indirectos/catalogo')).body as { conceptos: { id: number; codigo: string }[] }[];
    const pre = cat.flatMap((c) => c.conceptos).find((c) => c.codigo === 'PRE-01')!.id;
    const g = await admin.post(`/proyectos/${ids.proyecto}/indirectos`, { idConcepto: pre, descripcion: 'Coordinación general', horas: [{ idRecurso: ids.pm, actividad: 'Coordinación', horas: '10' }] });
    expect(g.status).toBe(201);
    expect(g.body.gasto.revision.estado).toBe('PENDIENTE');
    expect(g.body.gasto.revision.motivo).toMatch(/horas directas|recurso del servicio/);
    const p = (await admin.get(`/planillas/${ids.planillaB}`)).body;
    expect((p.advertenciasDuplicacion as { codigo: string }[]).some((a) => a.codigo === 'HORAS_DIRECTAS_E_INDIRECTAS')).toBe(true);
    // Solo los recursos humanos tienen horas en los gastos indirectos
    const op = await admin.post(`/proyectos/${ids.proyecto}/indirectos`, { idConcepto: pre, descripcion: 'x', horas: [{ idRecurso: ids.viatico, actividad: 'x', horas: '1' }] });
    expect(op.body.codigo).toBe('RECURSO_NO_HUMANO');
  });
});

describe('Migración (§12)', () => {
  it('las composiciones anteriores (componentes como recursos) se conservan, calculan igual y se pueden convertir', async () => {
    // Simula una composición anterior a la reingeniería: un componente usado como recurso
    const hora = await admin.post('/componentes', { codigoComponente: 'HH-OLD', descripcion: 'Hora técnica (anterior)', tipoComponente: 'SERVICIO', modoCosto: 'DIRECTO', costoUnitarioReferencia: '75000', monedaReferencia: 'PYG', idUnidadMedida: await unidad('h') });
    const srv = await admin.post('/componentes', { codigoComponente: 'SRV-OLD', descripcion: 'Servicio anterior', tipoComponente: 'SERVICIO', modoCosto: 'POR_RECURSOS', idUnidadMedida: await unidad('gl') });
    await prisma.servicioRecurso.create({ data: { idServicio: srv.body.id, idRecurso: hora.body.id, cantidad: '10' } });
    // Se conserva y se puede ajustar la línea anterior, pero no agregar otros componentes
    const r = await admin.put(`/componentes/${srv.body.id}/recursos`, { recursos: [{ idComponente: hora.body.id, cantidad: '10' }] });
    expect(r.status).toBe(200);
    expect(r.body.costoUnitarioReferencia).toBe('100'); // 10 × 75.000 / 7.500
    // Conversión: se reemplaza por un recurso del catálogo que referencia o representa al mismo costo
    const conv = await admin.put(`/componentes/${srv.body.id}/recursos`, { recursos: [{ idRecurso: ids.tec, cantidad: '10' }] });
    expect(conv.status).toBe(200);
    expect(conv.body.recursos).toHaveLength(1);
    expect(conv.body.recursos[0].idRecursoInterno).toBe(ids.tec);
  });
});
