/**
 * Especificación "Reingeniería del costo de adquisición y análisis financiero PROYECTADO a nivel de proyecto".
 * Casos obligatorios 1 a 8 por la API contra PostgreSQL real (base aislada erp_test). Valores calculados a mano.
 *
 * Planilla en guaraníes con tipo de cambio 1:
 *   Bien A  — distribuidor local ₲33.000.000 con IVA 10 % incluido (IVA contenido 3.000.000), sin crédito cargado
 *   Bien B  — importación ₲10.000.000 no gravado + estimación de importe fijo ₲2.000.000 → 12.000.000
 *   Servicio — ₲11.000.000 con IVA 10 % incluido (IVA contenido 1.000.000)
 *   Consolidado: bienes 45M, servicios 11M, total 56M, IVA contenido 4M.
 */
import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { limpiarDatosNegocio, prepararBd } from '../helpers/db';
import { Cliente, cliente, crearApp, ingresar } from '../helpers/app';

const prisma = new PrismaClient();
let app: INestApplication;
let admin: Cliente;
const ids: Record<string, number> = {};
const M = (n: number) => String(n * 1_000_000);
const IVA10 = { condicion: 'GRAVADO', tasa: '10', modo: 'INCLUIDO' }; // sin acreditabilidad: no se pide en la adquisición
const NO_GRAVADO = { condicion: 'NO_GRAVADO', tasa: '0', modo: 'INCLUIDO' };

const CONFIG = (extra: object = {}) => ({
  porcentajeAdminInterno: '1.5',
  porcentajeAdminExterno: '20',
  criterioUtilidad: 'NETO_SOBRE_PRECIO_NETO',
  porcentajeUtilidadDeseada: '20',
  tasaIva: '10',
  tratamientoCredito: 'PORCENTAJE_UNIFORME',
  porcentajeCreditoUniforme: '100',
  retencionIvaAplica: true,
  porcentajeRetencionIva: '30',
  baseRetencionIva: 'IVA_DEBITO',
  rentaAplica: true,
  tasaRenta: '10',
  retencionDncpAplica: true,
  porcentajeRetencionDncp: '0.5',
  baseRetencionDncp: 'PRECIO_VENTA_NETO',
  tratamientoDncp: 'RETENCION_RECUPERABLE',
  retencionRentaAplica: true,
  porcentajeRetencionRenta: '1',
  baseRetencionRenta: 'PRECIO_VENTA_NETO',
  ...extra,
});
const resultado = async (id: number) => (await admin.get(`/analisis/${id}`)).body.resultado.detalle.resultado;

beforeAll(async () => {
  prepararBd();
  await limpiarDatosNegocio(prisma);
  app = await crearApp();
  admin = cliente(app);
  await ingresar(admin, process.env.SEED_ADMIN_EMAIL!, process.env.SEED_ADMIN_PASSWORD!);
  const u = ((await admin.get('/maestros/unidades')).body as { id: number }[])[0].id;
  ids.unidad = u;
  ids.local = (await admin.post('/maestros/distribuidores', { razonSocial: 'Distribuidor Local SA', ruc: '80055555-5' })).body.id;
  ids.exterior = (await admin.post('/maestros/distribuidores', { razonSocial: 'Miami Supplies LLC', ruc: '80066666-6' })).body.id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

const componente = async (codigo: string, tipo: 'BIEN' | 'SERVICIO') =>
  (await admin.post('/componentes', { codigoComponente: codigo, descripcion: codigo, tipoComponente: tipo, rubroCosto: tipo, ...(tipo === 'SERVICIO' ? { modoCosto: 'DIRECTO' } : {}), idUnidadMedida: ids.unidad, costoUnitarioReferencia: '0', monedaReferencia: 'PYG' })).body.id as number;

describe('Caso 1 — compra local USD 100 con IVA 10 % incluido, sin pedir crédito fiscal', () => {
  it('base imponible 90,91, IVA contenido 9,09, costo bruto 100, sin importación y sin advertencias de crédito', async () => {
    ids.camara = await componente('CAM-LOCAL', 'BIEN');
    const r = await admin.post(`/componentes/${ids.camara}/alternativas`, { idDistribuidor: ids.local, modalidad: 'DISTRIBUIDOR_LOCAL', moneda: 'USD', precioBrutoOrigen: '100', ivaPrecio: IVA10 });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ costoAdquisicion: '100', totalAdicionales: '0', ivaContenido: '9.090909', ivaAcreditabilidad: 'NO_DEFINIDA' });
    expect(r.body.detalleCalculo.advertencias).toEqual([]);
    expect((100 - Number(r.body.ivaContenido)).toFixed(2)).toBe('90.91');
  });
});

describe('Caso 2 — compra extranjera EXW Miami USD 90', () => {
  it('estimación del 35 %: adicional 31,50, total 121,50', async () => {
    const c = await componente('CAM-EXW', 'BIEN');
    const r = await admin.post(`/componentes/${c}/alternativas`, {
      idDistribuidor: ids.exterior, modalidad: 'IMPORTACION_DIRECTA', codigoIncoterm: 'EXW', lugarConvenido: 'Miami', moneda: 'USD',
      precioBrutoOrigen: '90', ivaPrecio: NO_GRAVADO, metodoCostos: 'ESTIMACION_PORCENTUAL', porcentajeEstimacion: '35',
    });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ costoAdquisicion: '121.5', totalAdicionales: '31.5', estadoCosto: 'ESTIMADO' });
  });
  it('importe fijo estimado: USD 90 + 25 = 115; sin importe → 400 (validación); la BD rechaza el método sin importe', async () => {
    const c = await componente('CAM-FIJO', 'BIEN');
    const base = { idDistribuidor: ids.exterior, modalidad: 'IMPORTACION_DIRECTA', codigoIncoterm: 'EXW', moneda: 'USD', precioBrutoOrigen: '90', ivaPrecio: NO_GRAVADO, metodoCostos: 'ESTIMACION_IMPORTE_FIJO' };
    expect((await admin.post(`/componentes/${c}/alternativas`, base)).status).toBe(400);
    const r = await admin.post(`/componentes/${c}/alternativas`, { ...base, importeEstimacion: '25' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ costoAdquisicion: '115', totalAdicionales: '25', importeEstimacion: '25', estadoCosto: 'ESTIMADO' });
    await expect(prisma.$executeRawUnsafe(`UPDATE componente_distribuidor SET importe_estimacion = NULL WHERE id_componente_distribuidor = ${r.body.id}`)).rejects.toThrow(/chk_alternativa_estimacion/);
  });
});

describe('Caso 3 — planilla con bienes y servicios', () => {
  it('consolida 45M de bienes + 11M de servicios = 56M, IVA contenido 4M, sin duplicar', async () => {
    const a = await componente('BIEN-A', 'BIEN');
    const b = await componente('BIEN-B', 'BIEN');
    const s = await componente('SERV-1', 'SERVICIO');
    const altA = (await admin.post(`/componentes/${a}/alternativas`, { idDistribuidor: ids.local, modalidad: 'DISTRIBUIDOR_LOCAL', moneda: 'PYG', precioBrutoOrigen: M(33), ivaPrecio: IVA10 })).body.id;
    const altB = (await admin.post(`/componentes/${b}/alternativas`, { idDistribuidor: ids.exterior, modalidad: 'IMPORTACION_DIRECTA', codigoIncoterm: 'FOB', moneda: 'PYG', precioBrutoOrigen: M(10), ivaPrecio: NO_GRAVADO, metodoCostos: 'ESTIMACION_IMPORTE_FIJO', importeEstimacion: M(2) })).body.id;
    const altS = (await admin.post(`/componentes/${s}/alternativas`, { idDistribuidor: ids.local, modalidad: 'DISTRIBUIDOR_LOCAL', moneda: 'PYG', precioBrutoOrigen: M(11), ivaPrecio: IVA10 })).body.id;
    const e = await admin.post('/empresas', { razonSocial: 'Entidad Pública de Prueba', ruc: '80077777-7' });
    ids.proyecto = (await admin.post('/proyectos', { idEmpresa: e.body.id, nombre: 'Proyecto proyectado' })).body.id;
    ids.planilla = (await admin.post(`/proyectos/${ids.proyecto}/planillas`, { nombre: 'Costeo', tipoCambio: '1' })).body.id;
    const it = await admin.post(`/planillas/${ids.planilla}/items`, { descripcion: 'Suministro e instalación' });
    const item = it.body.items[0].id;
    await admin.post(`/items/${item}/componentes`, { idComponente: a, idAlternativa: altA, cantidad: '1' });
    await admin.post(`/items/${item}/componentes`, { idComponente: b, idAlternativa: altB, cantidad: '1' });
    const r = await admin.post(`/items/${item}/componentes`, { idComponente: s, idAlternativa: altS, cantidad: '1' });
    expect(r.body).toMatchObject({ costoEjecucion: M(56), costoGrupoComponentes: M(45), costoGrupoServicios: M(11), ivaIncluido: M(4), costoEstimado: M(2), costoConfirmado: M(54) });
  });
});

describe('Casos 4, 6 y 7 — análisis proyectado con retenciones (presupuesto ₲110.000.000)', () => {
  it('calcula precio, IVA, crédito proyectado, retenciones, renta, utilidad neta y efectivo disponible', async () => {
    const r = await admin.post(`/proyectos/${ids.proyecto}/analisis`, { idPlanilla: ids.planilla, nombreEscenario: 'Esperado', tipoEscenario: 'ESPERADO', modoCalculo: 'PRESUPUESTO_CLIENTE', presupuestoCliente: M(110), presupuestoIncluyeIva: true, moneda: 'PYG' });
    expect(r.status).toBe(201);
    ids.esperado = r.body.id;
    expect((await admin.patch(`/analisis/${ids.esperado}/configuracion`, CONFIG())).status).toBe(200);
    const c = await admin.post(`/analisis/${ids.esperado}/conceptos`, { nombre: 'Retención municipal', modalidad: 'IMPORTE_FIJO', clasificacion: 'RETENCION_RECUPERABLE', valor: M(1) });
    expect(c.status).toBe(201);
    const x = await resultado(ids.esperado);
    expect(x.precio).toMatchObject({ bruto: '110000000.0000', neto: '100000000.0000', ivaDebito: '10000000.0000' });
    expect(x.costos).toMatchObject({ costoProyecto: '56000000.0000', ivaIncluido: '4000000.0000', creditoFiscal: '4000000.0000', costoEconomico: '52000000.0000' });
    // 100 − 52 − 1,65 − 20 = 26,35M; renta 10 % = 2,635M; UN = 23,715M
    expect(x.resultados).toMatchObject({ utilidadAntesImpuestos: '26350000.0000', impuestoRenta: '2635000.0000', utilidadNeta: '23715000.0000', margenNeto: '23.7150' });
    expect(x.fiscal).toMatchObject({ retencionIva: '3000000.0000', ivaAPagar: '3000000.0000', retencionDncp: '500000.0000', retencionRenta: '1000000.0000', rentaAPagar: '1635000.0000', otrasRetencionesRecuperables: '1000000.0000' });
    // Cobrado 104,5M − egresos (56 + 21,65 + 3 + 1,635) = 22,215M; recuperable 1,5M
    expect(x.flujo).toMatchObject({ importeCobrado: '104500000.0000', totalEgresos: '82285000.0000', flujoCaja: '22215000.0000', pendienteRecuperar: '1500000.0000' });
    expect(x.flujo.retenciones.total).toBe('5500000.0000');
    expect(x.flujo.conciliacion.diferencia).toBe('0.0000');
    // Caso 6/7: la utilidad no se reduce por las retenciones recuperables; el efectivo sí, y se informan por separado
    const bd = await prisma.resultadoFinanciero.findUniqueOrThrow({ where: { idAnalisis: ids.esperado } });
    expect(bd.utilidadDespuesImpuestos.toString()).toBe('23715000');
    expect(bd.flujoCaja.toString()).toBe('22215000');
  });
});

describe('Casos 5 y 8 — escenarios con precios distintos y cambio de precio', () => {
  it('un segundo escenario a ₲121M conserva sus propios resultados', async () => {
    const d = await admin.post(`/analisis/${ids.esperado}/duplicar`, { nombreEscenario: 'Optimista', tipoEscenario: 'OPTIMISTA' });
    expect(d.status).toBe(201);
    ids.optimista = d.body.id;
    const p = await admin.patch(`/analisis/${ids.optimista}`, { presupuestoCliente: M(121), revision: d.body.revision });
    expect(p.status).toBe(200);
    const b = await resultado(ids.optimista);
    // PVN 110M; RAI = 110 − 52 − 1,815 − 22 = 34,185M; renta 3,4185M; UN 30,7665M
    expect(b.resultados.utilidadNeta).toBe('30766500.0000');
    // Cobrado 121 − 3,3 − 0,55 − 1,1 − 1 = 115,05M; egresos 56 + 23,815 + 3,7 + 2,3185 = 85,8335M
    expect(b.flujo.flujoCaja).toBe('29216500.0000');
    const a = await resultado(ids.esperado);
    expect(a.resultados.utilidadNeta).toBe('23715000.0000');
    expect(a.flujo.flujoCaja).toBe('22215000.0000');
  });
  it('cambiar el precio recalcula solo lo dependiente del precio; los costos originales no cambian', async () => {
    const antes = await prisma.planillaCosto.findUniqueOrThrow({ where: { id: ids.planilla } });
    const actual = (await admin.get(`/analisis/${ids.optimista}`)).body;
    await admin.patch(`/analisis/${ids.optimista}`, { presupuestoCliente: M(132), revision: actual.revision }).expect(200);
    const b = await resultado(ids.optimista);
    // PVN 120M; RAI = 120 − 52 − 1,98 − 24 = 42,02M; renta 4,202M; UN 37,818M
    expect(b.resultados.utilidadNeta).toBe('37818000.0000');
    expect(b.costos.costoProyecto).toBe('56000000.0000');
    const despues = await prisma.planillaCosto.findUniqueOrThrow({ where: { id: ids.planilla } });
    expect(despues.costoEjecucion.toString()).toBe(antes.costoEjecucion.toString());
    expect((await resultado(ids.esperado)).resultados.utilidadNeta).toBe('23715000.0000');
  });
});
