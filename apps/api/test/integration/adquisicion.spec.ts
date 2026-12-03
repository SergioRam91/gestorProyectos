/**
 * Costo de adquisición → planilla → costo consolidado del proyecto, por la API contra PostgreSQL real.
 * Casos obligatorios del requerimiento: 1, 2, 3, 4, 5, 8 y 9 (los casos 6, 7 y 10 del análisis
 * financiero están en analisis-proyecto.spec.ts).
 */
import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import Decimal from 'decimal.js';
import { limpiarDatosNegocio, prepararBd } from '../helpers/db';
import { Cliente, cliente, crearApp, ingresar } from '../helpers/app';

const prisma = new PrismaClient();
let app: INestApplication;
let admin: Cliente;
const ids: Record<string, number> = {};

const SIN_IVA = { condicion: 'NO_GRAVADO', tasa: '0', modo: 'INCLUIDO', acreditabilidad: 'NO_ACREDITABLE' };
const IVA10 = (acreditabilidad = 'TOTAL', porcentajeAcreditable?: string) => ({ condicion: 'GRAVADO', tasa: '10', modo: 'INCLUIDO', acreditabilidad, porcentajeAcreditable });
const manual = (categoria: string, importe: string, extra: object = {}) => ({
  descripcion: categoria,
  categoria,
  tipoCalculo: 'IMPORTE_MANUAL',
  importe,
  moneda: 'USD',
  iva: SIN_IVA,
  estado: 'CONFIRMADO',
  ...extra,
});
const DETALLE_EXW = (transporte = '8') => [
  manual('TRANSPORTE_INTERNACIONAL', transporte, { proveedorResponsable: 'Forwarder Miami', documentoRespaldo: 'COT-778' }),
  manual('SEGURO_INTERNACIONAL', '2'),
  manual('DESPACHO_ADUANERO', '5'),
  manual('ARANCELES', '6'),
  manual('IVA_IMPORTACION', '10.5', { iva: { ...SIN_IVA, acreditabilidad: 'TOTAL' } }),
];

beforeAll(async () => {
  prepararBd();
  await limpiarDatosNegocio(prisma);
  app = await crearApp();
  admin = cliente(app);
  await ingresar(admin, process.env.SEED_ADMIN_EMAIL!, process.env.SEED_ADMIN_PASSWORD!);
  const unidades = (await admin.get('/maestros/unidades')).body as { id: number }[];
  ids.unidad = unidades[0].id;
  ids.local = (await admin.post('/maestros/distribuidores', { razonSocial: 'Distribuidor Local SA', ruc: '80011111-1' })).body.id;
  ids.miami = (await admin.post('/maestros/distribuidores', { razonSocial: 'Exportador Miami LLC' })).body.id;
  const cam = await admin.post('/componentes', { codigoComponente: 'CAM-01', descripcion: 'Cámara IP', tipoComponente: 'BIEN', idUnidadMedida: ids.unidad, costoUnitarioReferencia: '0', monedaReferencia: 'USD' });
  expect(cam.status).toBe(201);
  ids.camara = cam.body.id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('Configuración: Incoterms y estimación', () => {
  it('trae los Incoterms de referencia y permite agregar uno configurable', async () => {
    const r = await admin.get('/incoterms');
    expect(r.body.map((i: { codigo: string }) => i.codigo)).toEqual(['EXW', 'FCA', 'FOB', 'CPT', 'CIP', 'CFR', 'CIF', 'DAP', 'DPU', 'DDP']);
    const n = await admin.put('/incoterms', { codigo: 'fas', nombre: 'Franco al costado del buque', orden: 11 });
    expect(n.status).toBe(200);
    expect(n.body.codigo).toBe('FAS');
  });

  it('la estimación del 35 % es una sugerencia por modalidad, editable y configurable por proveedor', async () => {
    const g = await admin.get('/alternativas/sugerencia-estimacion?modalidad=IMPORTACION_DIRECTA');
    expect(g.body.porcentaje).toBe('35');
    expect(g.body.aviso).toMatch(/no una tasa legal/);
    expect((await admin.get('/alternativas/sugerencia-estimacion?modalidad=DISTRIBUIDOR_LOCAL')).body.porcentaje).toBeNull();
    const p = await admin.post('/parametros-estimacion', { descripcion: 'Miami: historial propio', idDistribuidor: ids.miami, porcentaje: '28' });
    expect(p.status).toBe(201);
    const s = await admin.get(`/alternativas/sugerencia-estimacion?modalidad=IMPORTACION_DIRECTA&idDistribuidor=${ids.miami}`);
    expect(s.body.porcentaje).toBe('28'); // el más específico gana
    await admin.put(`/parametros-estimacion/${p.body.id}`, { descripcion: 'Miami: historial propio', idDistribuidor: ids.miami, porcentaje: '28', estado: 'INACTIVO' });
    expect((await admin.get(`/alternativas/sugerencia-estimacion?modalidad=IMPORTACION_DIRECTA&idDistribuidor=${ids.miami}`)).body.porcentaje).toBe('35');
  });
});

describe('Nivel 1: alternativas de adquisición', () => {
  it('caso 1: distribuidor local USD 100 con IVA incluido → bruto 100, crédito 9,090909, económico 90,909091', async () => {
    const r = await admin.post(`/componentes/${ids.camara}/alternativas`, {
      idDistribuidor: ids.local,
      nombre: 'Distribuidor local',
      modalidad: 'DISTRIBUIDOR_LOCAL',
      moneda: 'USD',
      precioBrutoOrigen: '100',
      ivaPrecio: IVA10('TOTAL'),
    });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ costoAdquisicion: '100', totalAdicionales: '0', ivaContenido: '9.090909', creditoReconocido: '9.090909', costoEconomico: '90.909091', estadoCosto: 'CONFIRMADO', preferida: true, pendienteRevision: false });
    ids.altLocal = r.body.id;
  });

  it('caso 2: EXW Miami USD 90 con estimación del 35 % → 121,50 (estimado)', async () => {
    const r = await admin.post(`/componentes/${ids.camara}/alternativas`, {
      idDistribuidor: ids.miami,
      nombre: 'EXW Miami',
      modalidad: 'IMPORTACION_DIRECTA',
      codigoIncoterm: 'EXW',
      lugarConvenido: 'Miami, FL',
      moneda: 'USD',
      precioBrutoOrigen: '90',
      ivaPrecio: SIN_IVA,
      metodoCostos: 'ESTIMACION_PORCENTUAL',
      porcentajeEstimacion: '35',
    });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ costoAdquisicion: '121.5', totalAdicionales: '31.5', importeEstimado: '31.5', estadoCosto: 'ESTIMADO', preferida: false, incoterm: { codigo: 'EXW' } });
    ids.altMiami = r.body.id;
    // Persistencia: costo bruto en la tabla, detalle del cálculo trazable
    const bd = await prisma.alternativaAdquisicion.findUniqueOrThrow({ where: { id: ids.altMiami } });
    expect(bd.costoAdquisicion.toString()).toBe('121.5');
    expect((bd.detalleCalculo as { estimacion: { activa: boolean } }).estimacion.activa).toBe(true);
  });

  it('caso 4 (parte 1): con estimación activa los conceptos detallados se guardan pero NO se suman', async () => {
    const r = await admin.put(`/alternativas/${ids.altMiami}`, {
      idDistribuidor: ids.miami,
      nombre: 'EXW Miami',
      modalidad: 'IMPORTACION_DIRECTA',
      codigoIncoterm: 'EXW',
      moneda: 'USD',
      precioBrutoOrigen: '90',
      ivaPrecio: SIN_IVA,
      metodoCostos: 'ESTIMACION_PORCENTUAL',
      porcentajeEstimacion: '35',
      conceptos: DETALLE_EXW(),
    });
    expect(r.status).toBe(200);
    expect(r.body.costoAdquisicion).toBe('121.5'); // no 121,5 + 31,5
    expect(r.body.conceptos).toHaveLength(5);
    expect(r.body.conceptos.every((c: { computado: boolean }) => !c.computado)).toBe(true);
  });

  it('caso 3: EXW Miami con costos detallados → 121,50 bruto, 111 económico (IVA de importación acreditable)', async () => {
    const r = await admin.put(`/alternativas/${ids.altMiami}`, {
      idDistribuidor: ids.miami,
      nombre: 'EXW Miami',
      modalidad: 'IMPORTACION_DIRECTA',
      codigoIncoterm: 'EXW',
      lugarConvenido: 'Miami, FL',
      moneda: 'USD',
      precioBrutoOrigen: '90',
      ivaPrecio: SIN_IVA,
      metodoCostos: 'DETALLADO',
      porcentajeEstimacion: '35',
      conceptos: DETALLE_EXW(),
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ costoAdquisicion: '121.5', totalAdicionales: '31.5', ivaContenido: '10.5', creditoReconocido: '10.5', costoEconomico: '111', importeEstimado: '0', estadoCosto: 'CONFIRMADO' });
    expect(r.body.conceptos.map((c: { totalCalculado: string }) => c.totalCalculado)).toEqual(['8', '2', '5', '6', '10.5']);
    expect(r.body.conceptos[0]).toMatchObject({ proveedorResponsable: 'Forwarder Miami', documentoRespaldo: 'COT-778', computado: true });
    const aud = await prisma.auditoria.findFirst({ where: { accion: 'ALTERNATIVA_ADQUISICION_EDITADA' }, orderBy: { id: 'desc' } });
    expect(aud).toBeTruthy();
  });

  it('caso 4 (parte 2): el costo real reemplaza la estimación y la diferencia queda como referencia', async () => {
    const s = await admin.post('/alternativas/simular', {
      moneda: 'USD',
      precioBrutoOrigen: '90',
      ivaPrecio: SIN_IVA,
      metodoCostos: 'DETALLADO',
      porcentajeEstimacion: '35',
      conceptos: DETALLE_EXW('10'),
    });
    expect(s.status).toBe(201);
    expect(s.body.costoTotalBruto).toBe('123.500000');
    expect(s.body.estimacion).toEqual({ activa: false, tipo: 'PORCENTAJE', porcentaje: '35', importe: '31.500000', diferenciaConDetalle: '2.000000' });
  });

  it('caso 8: crédito total, parcial y no acreditable → bruto 143, crédito 11, económico 132', async () => {
    const s = await admin.post('/alternativas/simular', {
      moneda: 'USD',
      precioBrutoOrigen: '110',
      ivaPrecio: IVA10('TOTAL'),
      metodoCostos: 'DETALLADO',
      conceptos: [manual('TRANSPORTE_LOCAL', '22', { iva: IVA10('PARCIAL', '50') }), manual('OTROS_GASTOS', '11', { iva: IVA10('NO_ACREDITABLE') })],
    });
    expect(s.body).toMatchObject({ costoTotalBruto: '143.000000', ivaContenido: '13.000000', creditoReconocido: '11.000000', costoEconomico: '132.000000' });
  });

  it('valida: parcial sin %, fórmula insegura, Incoterm inexistente y modalidad obligatoria', async () => {
    const base = { idDistribuidor: ids.local, modalidad: 'DISTRIBUIDOR_LOCAL', moneda: 'USD', precioBrutoOrigen: '10', ivaPrecio: IVA10('PARCIAL') };
    expect((await admin.post(`/componentes/${ids.camara}/alternativas`, base)).status).toBe(400);
    const formula = await admin.post('/alternativas/simular', {
      moneda: 'USD',
      precioBrutoOrigen: '10',
      ivaPrecio: SIN_IVA,
      conceptos: [{ ...manual('OTROS_GASTOS', '0'), tipoCalculo: 'FORMULA', formula: 'process.exit()' }],
    });
    expect(formula.status).toBe(422);
    const inc = await admin.post(`/componentes/${ids.camara}/alternativas`, { ...base, ivaPrecio: IVA10('TOTAL'), codigoIncoterm: 'XYZ' });
    expect(inc.status).toBe(422);
    const { modalidad: _m, ...sinModalidad } = base;
    expect((await admin.post(`/componentes/${ids.camara}/alternativas`, { ...sinModalidad, ivaPrecio: IVA10('TOTAL') })).status).toBe(400);
    // La base de datos también lo exige (CHECK): una alternativa nueva sin modalidad debe estar pendiente de revisión
    await expect(
      prisma.alternativaAdquisicion.create({ data: { idComponente: ids.camara, idDistribuidor: ids.local, moneda: 'USD', costoAdquisicion: 1, costoEconomico: 1 } }),
    ).rejects.toThrow(/chk_alternativa_modalidad/);
  });

  it('alta simple compatible (PUT /precios) sin modalidad queda PENDIENTE DE REVISIÓN; con varias alternativas exige elegir', async () => {
    const dist3 = (await admin.post('/maestros/distribuidores', { razonSocial: 'Mayorista Tres' })).body.id;
    const r = await admin.put(`/componentes/${ids.camara}/precios`, { idDistribuidor: dist3, costoAdquisicion: '105', moneda: 'USD' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ pendienteRevision: true, estadoCosto: 'PENDIENTE_REVISION', modalidad: null, costoAdquisicion: '105', ivaContenido: '9.545455' });
    // Segunda alternativa del mismo proveedor (permitido) → el alta simple ya no sabe cuál actualizar
    const otra = await admin.post(`/componentes/${ids.camara}/alternativas`, { idDistribuidor: dist3, modalidad: 'PRECIO_LISTA', moneda: 'USD', precioBrutoOrigen: '130', ivaPrecio: IVA10('NO_DEFINIDA') });
    expect(otra.status).toBe(201);
    const c = await admin.put(`/componentes/${ids.camara}/precios`, { idDistribuidor: dist3, costoAdquisicion: '106', moneda: 'USD' });
    expect(c.status).toBe(409);
    expect(c.body.codigo).toBe('VARIAS_ALTERNATIVAS');
    ids.dist3 = dist3;
    const lista = await admin.get(`/componentes/${ids.camara}/alternativas`);
    expect(lista.body).toHaveLength(4);
    expect(lista.body[0].id).toBe(ids.altLocal); // la preferida primero
  });
});

describe('Nivel 2: planilla con alternativas (casos 5 y 9)', () => {
  it('caso 5: incorpora la misma cámara por dos alternativas y consolida sin duplicar IVA', async () => {
    const e = await admin.post('/empresas', { razonSocial: 'Cliente Cámaras SA', ruc: '80022222-2' });
    const p = await admin.post('/proyectos', { idEmpresa: e.body.id, nombre: 'Videovigilancia' });
    ids.proyecto = p.body.id;
    const pl = await admin.post(`/proyectos/${ids.proyecto}/planillas`, { nombre: 'Costeo cámaras', tipoCambio: '7300' });
    ids.planilla = pl.body.id;
    const it = await admin.post(`/planillas/${ids.planilla}/items`, { descripcion: 'Cámaras' });
    ids.item = it.body.items[0].id;
    // 2 cámaras importadas (EXW Miami, detallado): 2 × 121,50 = 243; IVA 2 × 10,50 = 21 (no 243 − 243/1,1 = 22,09)
    const a = await admin.post(`/items/${ids.item}/componentes`, { idComponente: ids.camara, idAlternativa: ids.altMiami, cantidad: '2' });
    expect(a.status).toBe(201);
    // 1 cámara local (alternativa preferida, elegida por defecto): 100, IVA 9,0909
    const b = await admin.post(`/items/${ids.item}/componentes`, { idComponente: ids.camara, cantidad: '1' });
    expect(b.status).toBe(201);
    const [lImp, lLoc] = b.body.items[0].componentes;
    expect(lImp).toMatchObject({ idAlternativa: ids.altMiami, modalidadSnapshot: 'IMPORTACION_DIRECTA', incotermSnapshot: 'EXW', precioOrigenSnapshot: '90', costosAdicionalesSnapshot: '31.5', ivaUnitarioSnapshot: '10.5', creditoUnitarioSnapshot: '10.5', costoEconomicoUnitarioSnapshot: '111', estadoCosto: 'CONFIRMADO', costoTotal: '243', ivaIncluido: '21', creditoFiscal: '21', costoEconomico: '222' });
    expect(lLoc).toMatchObject({ idAlternativa: ids.altLocal, modalidadSnapshot: 'DISTRIBUIDOR_LOCAL', costoTotal: '100', ivaIncluido: '9.0909', creditoFiscal: '9.0909', costoEconomico: '90.9091' });
    expect(b.body).toMatchObject({ costoEjecucion: '343', ivaIncluido: '30.0909', creditoFiscal: '30.0909', costoEconomico: '312.9091', costoConfirmado: '343', costoEstimado: '0' });
    ids.lineaImp = lImp.id;
    ids.lineaLoc = lLoc.id;
  });

  it('una línea sin alternativa (costo de referencia) queda pendiente de confirmación', async () => {
    const s = await admin.post('/componentes', { codigoComponente: 'SRV-INST', descripcion: 'Instalación', tipoComponente: 'SERVICIO', modoCosto: 'DIRECTO', idUnidadMedida: ids.unidad, costoUnitarioReferencia: '55', monedaReferencia: 'USD', porcentajeCreditoFiscal: '100' });
    const r = await admin.post(`/items/${ids.item}/componentes`, { idComponente: s.body.id, cantidad: '2' });
    expect(r.status).toBe(201);
    const l = r.body.items[0].componentes[2];
    expect(l).toMatchObject({ idAlternativa: null, estadoCosto: null, ivaUnitarioSnapshot: null, costoTotal: '110', ivaIncluido: '10' });
    expect(r.body).toMatchObject({ costoEjecucion: '453', costoConfirmado: '343', costoEstimado: '0' });
    // pendiente = 453 − 343 − 0 = 110 (se deriva, no se guarda)
    const pl = await prisma.planillaCosto.findUniqueOrThrow({ where: { id: ids.planilla } });
    expect(pl.costoEjecucion.sub(pl.costoConfirmado).sub(pl.costoEstimado).toString()).toBe('110');
  });

  it('el proveedor con varias alternativas exige elegir una; el tributo de una línea con composición no se edita en la planilla', async () => {
    const r = await admin.post(`/items/${ids.item}/componentes`, { idComponente: ids.camara, idDistribuidor: ids.dist3, cantidad: '1' });
    expect(r.status).toBe(422);
    expect(r.body.codigo).toBe('VARIAS_ALTERNATIVAS');
    expect(r.body.detalles.alternativas).toHaveLength(2);
    const t = await admin.patch(`/item-componentes/${ids.lineaImp}`, { tasaIva: '5' });
    expect(t.status).toBe(422);
    expect(t.body.codigo).toBe('TRIBUTO_DE_COMPOSICION');
  });

  it('cambiar la alternativa de una línea rehace su snapshot (estimación → costo estimado)', async () => {
    // Una alternativa estimada adicional para el mismo proveedor de Miami
    const est = await admin.post(`/componentes/${ids.camara}/alternativas`, {
      idDistribuidor: ids.miami,
      nombre: 'FOB Miami (estimado)',
      modalidad: 'IMPORTACION_DIRECTA',
      codigoIncoterm: 'FOB',
      moneda: 'USD',
      precioBrutoOrigen: '90',
      ivaPrecio: SIN_IVA,
      metodoCostos: 'ESTIMACION_PORCENTUAL',
      porcentajeEstimacion: '35',
    });
    ids.altEstimada = est.body.id;
    const r = await admin.patch(`/item-componentes/${ids.lineaImp}`, { idAlternativa: ids.altEstimada });
    expect(r.status).toBe(200);
    const l = r.body.items[0].componentes.find((c: { id: number }) => c.id === ids.lineaImp);
    expect(l).toMatchObject({ idAlternativa: ids.altEstimada, incotermSnapshot: 'FOB', estadoCosto: 'ESTIMADO', costoTotal: '243', ivaIncluido: '0', creditoFiscal: '0' });
    // 2 × 31,50 = 63 estimados; el resto confirmado
    expect(r.body).toMatchObject({ costoEjecucion: '453', costoEstimado: '63', costoConfirmado: '280' });
    // volver a la alternativa detallada
    await admin.patch(`/item-componentes/${ids.lineaImp}`, { idAlternativa: ids.altMiami });
  });

  it('caso 9: cambios posteriores del costo de adquisición no alteran la planilla aprobada (snapshot congelado)', async () => {
    await admin.post(`/planillas/${ids.planilla}/enviar-revision`);
    const ap = await admin.post(`/planillas/${ids.planilla}/aprobar`);
    expect(ap.body.estado).toBe('APROBADA');
    const antes = await prisma.planillaCosto.findUniqueOrThrow({ where: { id: ids.planilla } });
    const lineaAntes = await prisma.itemComponente.findUniqueOrThrow({ where: { id: ids.lineaImp } });
    // El flete real subió: 8 → 20 (bruto 133,50)
    const r = await admin.put(`/alternativas/${ids.altMiami}`, {
      idDistribuidor: ids.miami,
      nombre: 'EXW Miami',
      modalidad: 'IMPORTACION_DIRECTA',
      codigoIncoterm: 'EXW',
      moneda: 'USD',
      precioBrutoOrigen: '90',
      ivaPrecio: SIN_IVA,
      metodoCostos: 'DETALLADO',
      conceptos: DETALLE_EXW('20'),
    });
    expect(r.body.costoAdquisicion).toBe('133.5');
    const despues = await prisma.planillaCosto.findUniqueOrThrow({ where: { id: ids.planilla } });
    const lineaDespues = await prisma.itemComponente.findUniqueOrThrow({ where: { id: ids.lineaImp } });
    expect(despues).toEqual(antes);
    expect(lineaDespues).toEqual(lineaAntes);
    const snap = lineaDespues.composicionSnapshot as { conceptos: { categoria: string; total: string }[]; costoTotalBruto: string };
    expect(snap.costoTotalBruto).toBe('121.5');
    expect(snap.conceptos.find((c) => c.categoria === 'TRANSPORTE_INTERNACIONAL')!.total).toBe('8');
    // Una nueva versión copia el snapshot; actualizar costos toma el valor vigente de la MISMA alternativa
    const v2 = await admin.post(`/planillas/${ids.planilla}/nueva-version`);
    expect(v2.status).toBe(201);
    ids.planillaV2 = v2.body.id;
    expect(v2.body.costoEjecucion).toBe('453');
    const act = await admin.post(`/planillas/${ids.planillaV2}/actualizar-costos`);
    expect(act.status).toBe(201);
    expect(act.body.costoEjecucion).toBe('477'); // 453 + 2 × 12
    const lineaV2 = act.body.items[0].componentes.find((c: { idAlternativa: number; cantidad: string }) => c.idAlternativa === ids.altMiami && new Decimal(c.cantidad).eq(2));
    expect(lineaV2).toMatchObject({ costoTotal: '267', ivaIncluido: '21' });
    // La v1 sigue intacta
    expect((await prisma.planillaCosto.findUniqueOrThrow({ where: { id: ids.planilla } })).costoEjecucion.toString()).toBe('453');
  });

  it('la base de datos impide alterar la calidad del costo de una planilla aprobada', async () => {
    await expect(prisma.planillaCosto.update({ where: { id: ids.planilla }, data: { costoEstimado: 1 } })).rejects.toThrow(/no puede modificarse/);
  });

  it('una alternativa usada en planillas no puede borrarse físicamente', async () => {
    await expect(prisma.alternativaAdquisicion.delete({ where: { id: ids.altMiami } })).rejects.toThrow();
  });
});
