/**
 * Regresión de los defectos de la auditoría QA del 2026-12-02: cada prueba reproduce el escenario
 * que detectó el defecto y verifica el comportamiento corregido (con consultas a PostgreSQL).
 */
import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import ExcelJS from 'exceljs';
import { limpiarDatosNegocio, prepararBd } from '../helpers/db';
import { Cliente, cliente, crearApp, ingresar } from '../helpers/app';

const prisma = new PrismaClient();
let app: INestApplication;
let admin: Cliente;
const ids: Record<string, number> = {};
const PASS = 'Temporal-Segura-2026';
const PASS2 = 'Definitiva-Segura-2026';

async function usuario(email: string, rolesGlobales: number[] = []) {
  const r = await admin.post('/usuarios', { nombre: 'Usuario', apellido: 'Prueba', email, passwordTemporal: PASS, rolesGlobales });
  expect(r.status).toBe(201);
  const c = cliente(app);
  await ingresar(c, email, PASS);
  await c.post('/auth/password', { actual: PASS, nueva: PASS2, confirmacion: PASS2 });
  return { id: r.body.id as number, c };
}
const rol = async (codigo: string) => ((await admin.get('/roles')).body as { id: number; codigo: string }[]).find((r) => r.codigo === codigo)!.id;

beforeAll(async () => {
  prepararBd();
  await limpiarDatosNegocio(prisma);
  app = await crearApp();
  admin = cliente(app);
  await ingresar(admin, process.env.SEED_ADMIN_EMAIL!, process.env.SEED_ADMIN_PASSWORD!);
  const e = await admin.post('/empresas', { razonSocial: 'Cliente QA SA', ruc: '80088001-1' });
  ids.empresa = e.body.id;
  const tipos = (await admin.get('/tipos-venta')).body as { id: number; codigo: string }[];
  ids.tipoPrivada = tipos.find((t) => t.codigo !== 'LICITACION')!.id;
  const v1 = await admin.post('/ventas', { idTipoVenta: ids.tipoPrivada, nombreProceso: 'Venta proyecto 1', montoReferencial: '100000', monedaMonto: 'USD' });
  const v2 = await admin.post('/ventas', { idTipoVenta: ids.tipoPrivada, nombreProceso: 'Venta proyecto 2 (confidencial)', montoReferencial: '999999', monedaMonto: 'USD' });
  ids.venta1 = v1.body.id;
  ids.venta2 = v2.body.id;
  ids.p1 = (await admin.post('/proyectos', { idEmpresa: ids.empresa, nombre: 'Proyecto 1', idVenta: ids.venta1 })).body.id;
  ids.p2 = (await admin.post('/proyectos', { idEmpresa: ids.empresa, nombre: 'Proyecto 2 confidencial', idVenta: ids.venta2 })).body.id;
  ids.unidad = ((await admin.get('/maestros/unidades')).body as { id: number }[])[0].id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('Seguridad', () => {
  it('DEF-001: un coordinador no puede asignarse a sí mismo ni otorgar roles con más permisos', async () => {
    const coord = await usuario('coord.qa@empresa.test');
    const otro = await usuario('otro.qa@empresa.test');
    await admin.post(`/proyectos/${ids.p1}/miembros`, { idUsuario: coord.id, idRol: await rol('COORDINADOR_PROYECTO') }).expect(201);
    const auto = await coord.c.post(`/proyectos/${ids.p1}/miembros`, { idUsuario: coord.id, idRol: await rol('GERENCIA') });
    expect(auto.status).toBe(403);
    expect(auto.body.codigo).toBe('AUTO_ASIGNACION');
    const escalada = await coord.c.post(`/proyectos/${ids.p1}/miembros`, { idUsuario: otro.id, idRol: await rol('GERENCIA') });
    expect(escalada.status).toBe(403);
    expect(escalada.body.codigo).toBe('ESCALADA_PRIVILEGIOS');
    // Asignar un rol con permisos que sí tiene es válido
    expect((await coord.c.post(`/proyectos/${ids.p1}/miembros`, { idUsuario: otro.id, idRol: await rol('ASESOR_COMERCIAL') })).status).toBe(201);
    expect(await prisma.proyectoUsuario.count({ where: { idUsuario: coord.id, rol: { codigo: 'GERENCIA' } } })).toBe(0);
    ids.coord = coord.id;
  });

  it('DEF-002: un usuario de un solo proyecto no ve ventas, proyectos, trazabilidad ni correos ajenos', async () => {
    const pre = await usuario('pre.qa@empresa.test');
    await admin.post(`/proyectos/${ids.p1}/miembros`, { idUsuario: pre.id, idRol: await rol('INGENIERO_PREVENTA') }).expect(201);
    // Componente usado en ambos proyectos
    const comp = await admin.post('/componentes', { codigoComponente: 'QA-TRZ', descripcion: 'Trazable', tipoComponente: 'BIEN', costoUnitarioReferencia: '10', idUnidadMedida: ids.unidad });
    for (const p of [ids.p1, ids.p2]) {
      const pl = await admin.post(`/proyectos/${p}/planillas`, { nombre: 'P', tipoCambio: '7000' });
      const it = await admin.post(`/planillas/${pl.body.id}/items`, { descripcion: 'I' });
      await admin.post(`/items/${it.body.items[0].id}/componentes`, { idComponente: comp.body.id }).expect(201);
    }
    const ventas = await pre.c.get('/ventas');
    expect(ventas.status).toBe(200);
    expect(ventas.body.datos.map((v: { nombreProceso: string }) => v.nombreProceso)).toEqual(['Venta proyecto 1']);
    expect((await pre.c.get(`/ventas/${ids.venta2}`)).status).toBe(404);
    const emp = await pre.c.get(`/empresas/${ids.empresa}`);
    expect(emp.body.proyectos.map((p: { id: number }) => p.id)).toEqual([ids.p1]);
    const traza = await pre.c.get(`/componentes/${comp.body.id}/trazabilidad`);
    expect(new Set(traza.body.usos.map((u: { proyecto: { id: number } }) => u.proyecto.id))).toEqual(new Set([ids.p1]));
    const opciones = (await pre.c.get('/usuarios/opciones')).body as { email: string }[];
    expect(opciones.map((u) => u.email)).not.toContain(process.env.SEED_ADMIN_EMAIL);
    expect(opciones.length).toBeLessThan((await admin.get('/usuarios/opciones')).body.length);
  });

  it('DEF-009 y DEF-029: fórmulas neutralizadas al exportar y rechazadas al importar', async () => {
    await prisma.componente.create({ data: { codigoComponente: 'CSV-INJ', descripcion: '=HYPERLINK("http://atacante.test","Ver")', tipoComponente: 'BIEN', idUnidadMedida: ids.unidad } });
    const csv = await admin.get('/componentes/exportar?formato=csv');
    const linea = String(csv.text).split('\n').find((l) => l.startsWith('CSV-INJ'))!;
    expect(linea).toContain(`'=HYPERLINK`);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('C');
    ws.addRow(['codigo', 'descripcion', 'tipo', 'unidad']);
    ws.addRow(['FORM-1', "=cmd|' /C calc'!A0", 'BIEN', 'u']);
    const r = await admin.agent.post('/api/componentes/importar').set('x-requested-with', 'erp-web').attach('archivo', Buffer.from(await wb.xlsx.writeBuffer()), 'f.xlsx');
    expect(r.body.resumen.errores).toBe(1);
    expect(JSON.stringify(r.body.resultados)).toMatch(/fórmula/);
  });
});

describe('Integridad, concurrencia y robustez', () => {
  it('DEF-012: una edición del detalle con revisión vieja (If-Match) se rechaza', async () => {
    const pl = await admin.post(`/proyectos/${ids.p1}/planillas`, { nombre: 'Concurrencia', tipoCambio: '7000' });
    const rev = pl.body.revision;
    const a = await admin.agent.post(`/api/planillas/${pl.body.id}/items`).set('x-requested-with', 'erp-web').set('If-Match', String(rev)).send({ descripcion: 'Usuario A' });
    expect(a.status).toBe(201);
    const b = await admin.agent.post(`/api/planillas/${pl.body.id}/items`).set('x-requested-with', 'erp-web').set('If-Match', String(rev)).send({ descripcion: 'Usuario B' });
    expect(b.status).toBe(409);
    expect(b.body.codigo).toBe('REVISION_DESACTUALIZADA');
    expect(await prisma.costoItem.count({ where: { idPlanilla: pl.body.id } })).toBe(1);
    ids.planillaConc = pl.body.id;
  });

  it('DEF-013: un reintento con la misma Idempotency-Key no duplica el alta', async () => {
    const enviar = () => admin.agent.post(`/api/planillas/${ids.planillaConc}/items`).set('x-requested-with', 'erp-web').set('Idempotency-Key', 'item-qa-0001').send({ descripcion: 'Una sola vez' });
    const r1 = await enviar();
    const r2 = await enviar();
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    expect(r2.headers['idempotent-replay']).toBe('true');
    expect(await prisma.costoItem.count({ where: { idPlanilla: ids.planillaConc, descripcion: 'Una sola vez' } })).toBe(1);
    // Envíos simultáneos con la misma clave: uno se ejecuta y el otro no
    const [x, y] = await Promise.all([1, 2].map(() => admin.agent.post(`/api/planillas/${ids.planillaConc}/items`).set('x-requested-with', 'erp-web').set('Idempotency-Key', 'item-qa-0002').send({ descripcion: 'Simultáneo' })));
    expect([x.status, y.status].filter((s) => s === 201).length).toBeGreaterThanOrEqual(1);
    expect(await prisma.costoItem.count({ where: { idPlanilla: ids.planillaConc, descripcion: 'Simultáneo' } })).toBe(1);
  });

  it('DEF-019: el código de un ítem eliminado no se reutiliza', async () => {
    const pl = await admin.post(`/proyectos/${ids.p1}/planillas`, { nombre: 'Códigos', tipoCambio: '7000' });
    for (const d of ['A', 'B', 'C']) await admin.post(`/planillas/${pl.body.id}/items`, { descripcion: d });
    const items = (await admin.get(`/planillas/${pl.body.id}`)).body.items as { id: number; codigoItem: string }[];
    await admin.del(`/items/${items.find((i) => i.codigoItem === '003')!.id}`).expect(200);
    const r = await admin.post(`/planillas/${pl.body.id}/items`, { descripcion: 'D' });
    expect(r.body.items.map((i: { codigoItem: string }) => i.codigoItem).sort()).toEqual(['001', '002', '004']);
  });

  it('DEF-030: 15 altas simultáneas de proyectos generan 15 códigos distintos sin errores', async () => {
    const rs = await Promise.all(Array.from({ length: 15 }, (_, i) => admin.post('/proyectos', { idEmpresa: ids.empresa, nombre: `Simultáneo ${i}` })));
    expect(rs.map((r) => r.status)).toEqual(Array(15).fill(201));
    expect(new Set(rs.map((r) => r.body.codigoProyecto)).size).toBe(15);
  });

  it('DEF-018: desactivar una empresa con proyectos activos exige confirmación', async () => {
    const r = await admin.patch(`/empresas/${ids.empresa}`, { estado: 'INACTIVO' });
    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('CONFIRMACION_REQUERIDA');
    expect((await prisma.empresa.findUniqueOrThrow({ where: { id: ids.empresa } })).estado).toBe('ACTIVO');
    expect((await admin.patch(`/empresas/${ids.empresa}`, { estado: 'INACTIVO', confirmar: true })).status).toBe(200);
    await admin.patch(`/empresas/${ids.empresa}`, { estado: 'ACTIVO' }).expect(200);
  });

  it('DEF-032: el monto de una venta se edita sin reenviar la moneda', async () => {
    const r = await admin.patch(`/ventas/${ids.venta1}`, { montoReferencial: '120000' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ montoReferencial: '120000', monedaMonto: 'USD' });
  });

  it('DEF-021 y DEF-027: valores fuera de rango y archivos dañados se rechazan con mensajes claros (no 500)', async () => {
    const pl = await admin.post(`/proyectos/${ids.p1}/planillas`, { nombre: 'Rango', tipoCambio: '7000' });
    const it = await admin.post(`/planillas/${pl.body.id}/items`, { descripcion: 'X' });
    const comp = await admin.post('/componentes', { codigoComponente: 'QA-RANGO', descripcion: 'x', tipoComponente: 'BIEN', costoUnitarioReferencia: '1', idUnidadMedida: ids.unidad });
    const r = await admin.post(`/items/${it.body.items[0].id}/componentes`, { idComponente: comp.body.id, cantidad: '1000000000000' });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body.detalles)).toMatch(/cantidad/);
    const roto = await admin.agent.post('/api/componentes/importar').set('x-requested-with', 'erp-web').attach('archivo', Buffer.from('esto no es un xlsx'), 'roto.xlsx');
    expect(roto.status).toBe(422);
    expect(roto.body.codigo).toBe('ARCHIVO_ILEGIBLE');
  });

  it('DEF-028: la importación no crea servicios por recursos con costo fijo', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('C');
    ws.addRow(['codigo', 'descripcion', 'tipo', 'modo_costo', 'costo_referencia', 'moneda', 'unidad']);
    ws.addRow(['SRV-REC', 'Servicio', 'SERVICIO', 'POR_RECURSOS', '999', 'PYG', 'u']);
    const r = await admin.agent.post('/api/componentes/importar').set('x-requested-with', 'erp-web').attach('archivo', Buffer.from(await wb.xlsx.writeBuffer()), 'f.xlsx');
    expect(r.body.resumen.errores).toBe(1);
    expect(JSON.stringify(r.body.resultados)).toMatch(/por recursos/);
  });
});

describe('Costeo: precios del catálogo', () => {
  it('DEF-014 y DEF-017: no se usan precios de distribuidores inactivos ni cotizaciones vencidas', async () => {
    const dist = await admin.post('/maestros/distribuidores', { razonSocial: 'Distribuidor QA' });
    const comp = await admin.post('/componentes', { codigoComponente: 'QA-PRE', descripcion: 'x', tipoComponente: 'BIEN', costoUnitarioReferencia: '100', idUnidadMedida: ids.unidad });
    await admin.put(`/componentes/${comp.body.id}/precios`, { idDistribuidor: dist.body.id, costoAdquisicion: '90', moneda: 'USD', vigenteDesde: '2025-01-01', vigenteHasta: '2025-03-31' }).expect(200);
    const pl = await admin.post(`/proyectos/${ids.p1}/planillas`, { nombre: 'Precios', tipoCambio: '7000' });
    const it = await admin.post(`/planillas/${pl.body.id}/items`, { descripcion: 'X' });
    const vencida = await admin.post(`/items/${it.body.items[0].id}/componentes`, { idComponente: comp.body.id, idDistribuidor: dist.body.id });
    expect(vencida.status).toBe(422);
    expect(vencida.body.message).toMatch(/venció/);
    await admin.put(`/componentes/${comp.body.id}/precios`, { idDistribuidor: dist.body.id, costoAdquisicion: '90', moneda: 'USD', vigenteHasta: '2099-12-31' }).expect(200);
    await admin.patch(`/maestros/distribuidores/${dist.body.id}`, { estado: 'INACTIVO' }).expect(200);
    const inactivo = await admin.post(`/items/${it.body.items[0].id}/componentes`, { idComponente: comp.body.id, idDistribuidor: dist.body.id });
    expect(inactivo.status).toBe(422);
    expect(inactivo.body.message).toMatch(/inactivo/);
  });

  it('DEF-016 y DEF-026: restaurar respeta el distribuidor de la línea; "actualizar costos" informa omisiones', async () => {
    const d1 = await admin.post('/maestros/distribuidores', { razonSocial: 'Preferido QA' });
    const d2 = await admin.post('/maestros/distribuidores', { razonSocial: 'Alternativo QA' });
    const comp = await admin.post('/componentes', { codigoComponente: 'QA-RES', descripcion: 'x', tipoComponente: 'BIEN', costoUnitarioReferencia: '500', idUnidadMedida: ids.unidad, idDistribuidor: d1.body.id });
    await admin.put(`/componentes/${comp.body.id}/precios`, { idDistribuidor: d1.body.id, costoAdquisicion: '400', moneda: 'USD' }).expect(200);
    await admin.put(`/componentes/${comp.body.id}/precios`, { idDistribuidor: d2.body.id, costoAdquisicion: '450', moneda: 'USD' }).expect(200);
    const pl = await admin.post(`/proyectos/${ids.p1}/planillas`, { nombre: 'Restaurar', tipoCambio: '7000' });
    const it = await admin.post(`/planillas/${pl.body.id}/items`, { descripcion: 'X' });
    const l = await admin.post(`/items/${it.body.items[0].id}/componentes`, { idComponente: comp.body.id, idDistribuidor: d2.body.id });
    const linea = l.body.items[0].componentes[0].id;
    await admin.patch(`/item-componentes/${linea}`, { costoUnitarioOriginal: '300' }).expect(200);
    const r = await admin.patch(`/item-componentes/${linea}`, { restaurarCosto: true });
    expect(r.body.items[0].componentes[0]).toMatchObject({ idDistribuidor: d2.body.id, costoUnitarioSnapshot: '450', costoModificado: false });
    // Componente inactivado: "actualizar costos" lo informa
    await admin.patch(`/componentes/${comp.body.id}`, { estado: 'INACTIVO' }).expect(200);
    const act = await admin.post(`/planillas/${pl.body.id}/actualizar-costos`);
    expect(act.body.actualizacion.lineasOmitidas).toHaveLength(1);
    expect(act.body.actualizacion.lineasOmitidas[0].motivo).toMatch(/inactivo/);
  });

  it('DEF-008 y DEF-020: el servicio por recursos usa la misma regla en catálogo y planilla y se actualiza con el TC', async () => {
    const hora = await admin.post('/componentes', { codigoComponente: 'QA-HORA', descripcion: 'Hora técnica', tipoComponente: 'SERVICIO', modoCosto: 'DIRECTO', costoUnitarioReferencia: '2580000', monedaReferencia: 'PYG', idUnidadMedida: ids.unidad });
    await admin.post('/tipos-cambio', { fecha: '2026-11-01', valor: '7350', fuente: 'QA' }).expect(201);
    const srv = await admin.post('/componentes', { codigoComponente: 'QA-SRV', descripcion: 'Servicio', tipoComponente: 'SERVICIO', modoCosto: 'POR_RECURSOS', idUnidadMedida: ids.unidad });
    await admin.put(`/componentes/${srv.body.id}/recursos`, { recursos: [{ idRecurso: hora.body.id, cantidad: '1' }] }).expect(200);
    const antes = (await admin.get(`/componentes/${srv.body.id}`)).body.costoUnitarioReferencia;
    expect(antes).toBe('351.0204'); // 2.580.000 / 7350 = 351,020408 → línea a 4 decimales
    await admin.post('/tipos-cambio', { fecha: new Date().toISOString().slice(0, 10), valor: '7500', fuente: 'QA' }).expect(201);
    const despues = (await admin.get(`/componentes/${srv.body.id}`)).body.costoUnitarioReferencia;
    expect(despues).toBe('344'); // 2.580.000 / 7500
    const pl = await admin.post(`/proyectos/${ids.p1}/planillas`, { nombre: 'Servicio', tipoCambio: '7500' });
    const it = await admin.post(`/planillas/${pl.body.id}/items`, { descripcion: 'S' });
    const l = await admin.post(`/items/${it.body.items[0].id}/componentes`, { idComponente: srv.body.id });
    expect(l.body.items[0].componentes[0].costoUnitarioSnapshot).toBe(despues);
  });
});
