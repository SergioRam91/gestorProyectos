/**
 * Especificación «Mejoras y reingeniería del costeo, planillas y análisis financiero».
 * Casos §22 a §28 por la API contra PostgreSQL real (base aislada erp_test). Valores calculados a mano.
 *
 * Planilla con TC 7.350 (luego 7.000):
 *   Bien A     — ₲1.100.000 c/IVA 10 % incluido × 100 = ₲110.000.000 (IVA contenido 10.000.000), rubro BIEN
 *   Servicio S — ₲550.000 c/IVA 10 % incluido × 10   = ₲5.500.000   (IVA contenido 500.000), rubro SERVICIO
 *   Bien B     — USD 100 no gravado, importación directa × 3 = USD 300 → ₲2.205.000 (TC 7.350) / ₲2.100.000 (TC 7.000)
 */
import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { limpiarDatosNegocio, prepararBd } from '../helpers/db';
import { Cliente, cliente, crearApp, ingresar } from '../helpers/app';

const prisma = new PrismaClient();
let app: INestApplication;
let admin: Cliente;
const ids: Record<string, number> = {};
const IVA10 = { condicion: 'GRAVADO', tasa: '10', modo: 'INCLUIDO' };
const NO_GRAVADO = { condicion: 'NO_GRAVADO', tasa: '0', modo: 'INCLUIDO' };

const CONFIG = (extra: object = {}) => ({
  porcentajeAdminInterno: '0',
  porcentajeAdminExterno: '0',
  criterioUtilidad: 'NETO_SOBRE_PRECIO_NETO',
  porcentajeUtilidadDeseada: '20',
  tasaIva: '10',
  tratamientoCredito: 'AUTOMATICO',
  retencionIvaAplica: false,
  porcentajeRetencionIva: '30',
  baseRetencionIva: 'IVA_DEBITO',
  rentaAplica: false,
  tasaRenta: '10',
  retencionDncpAplica: false,
  porcentajeRetencionDncp: '0.5',
  baseRetencionDncp: 'PRECIO_VENTA_NETO',
  tratamientoDncp: 'RETENCION_RECUPERABLE',
  ...extra,
});
const resultado = async (id: number) => (await admin.get(`/analisis/${id}`)).body.resultado.detalle.resultado;
const configurar = async (id: number, extra: object) => {
  const r = await admin.patch(`/analisis/${id}/configuracion`, CONFIG(extra));
  if (r.status !== 200) throw new Error(`configuracion ${r.status}: ${JSON.stringify(r.body)}`);
  return r;
};

beforeAll(async () => {
  prepararBd();
  await limpiarDatosNegocio(prisma);
  app = await crearApp();
  admin = cliente(app);
  await ingresar(admin, process.env.SEED_ADMIN_EMAIL!, process.env.SEED_ADMIN_PASSWORD!);
  ids.unidad = ((await admin.get('/maestros/unidades')).body as { id: number }[])[0].id;
  ids.local = (await admin.post('/maestros/distribuidores', { razonSocial: 'Distribuidor Local SA', ruc: '80055555-5' })).body.id;
  ids.exterior = (await admin.post('/maestros/distribuidores', { razonSocial: 'Miami Supplies LLC', ruc: '80066666-6' })).body.id;
});
afterAll(async () => {
  await prisma.parametroSistema.update({ where: { clave: 'planilla.visualizacion_moneda' }, data: { valor: 'AMBAS' } });
  await app.close();
  await prisma.$disconnect();
});

const componente = async (codigo: string, tipo: 'BIEN' | 'SERVICIO') =>
  (await admin.post('/componentes', { codigoComponente: codigo, descripcion: codigo, tipoComponente: tipo, rubroCosto: tipo, ...(tipo === 'SERVICIO' ? { modoCosto: 'DIRECTO' } : {}), idUnidadMedida: ids.unidad, costoUnitarioReferencia: '0', monedaReferencia: 'PYG' })).body.id as number;

describe('§22 Conversión de moneda y consolidación en guaraníes', () => {
  it('consolida línea por línea: las líneas en Gs conservan su importe exacto y el total es la suma de las líneas', async () => {
    const a = await componente('BIEN-A', 'BIEN');
    const s = await componente('SERV-S', 'SERVICIO');
    const b = await componente('BIEN-B', 'BIEN');
    const altA = (await admin.post(`/componentes/${a}/alternativas`, { idDistribuidor: ids.local, modalidad: 'DISTRIBUIDOR_LOCAL', moneda: 'PYG', precioBrutoOrigen: '1100000', ivaPrecio: IVA10 })).body.id;
    const altS = (await admin.post(`/componentes/${s}/alternativas`, { idDistribuidor: ids.local, modalidad: 'DISTRIBUIDOR_LOCAL', moneda: 'PYG', precioBrutoOrigen: '550000', ivaPrecio: IVA10 })).body.id;
    const altB = (await admin.post(`/componentes/${b}/alternativas`, { idDistribuidor: ids.exterior, modalidad: 'IMPORTACION_DIRECTA', codigoIncoterm: 'DDP', moneda: 'USD', precioBrutoOrigen: '100', ivaPrecio: NO_GRAVADO, metodoCostos: 'ESTIMACION_IMPORTE_FIJO', importeEstimacion: '0' })).body.id;
    const e = await admin.post('/empresas', { razonSocial: 'Entidad de Prueba Mejoras', ruc: '80088888-8' });
    ids.proyecto = (await admin.post('/proyectos', { idEmpresa: e.body.id, nombre: 'Proyecto mejoras' })).body.id;
    const pl = await admin.post(`/proyectos/${ids.proyecto}/planillas`, { nombre: 'Costeo', tipoCambio: '7350', fuenteTipoCambio: 'BCP referencial' });
    expect(pl.status).toBe(201);
    ids.planilla = pl.body.id;
    expect(pl.body).toMatchObject({ monedaConsolidacion: 'PYG', fuenteTipoCambio: 'BCP referencial', visualizacionMoneda: 'AMBAS' });
    const i1 = (await admin.post(`/planillas/${ids.planilla}/items`, { descripcion: 'Suministro' })).body.items[0].id;
    const i2 = (await admin.post(`/planillas/${ids.planilla}/items`, { descripcion: 'Servicio de instalación' })).body.items[1].id;
    await admin.post(`/items/${i1}/componentes`, { idComponente: a, idAlternativa: altA, cantidad: '100' });
    await admin.post(`/items/${i1}/componentes`, { idComponente: b, idAlternativa: altB, cantidad: '3' });
    const r = await admin.post(`/items/${i2}/componentes`, { idComponente: s, idAlternativa: altS, cantidad: '10' });
    expect(r.status).toBe(201);
    const p = (await admin.get(`/planillas/${ids.planilla}`)).body;
    expect(p.consolidacionLocal).toBe('POR_LINEA');
    expect(p.totalesLocales).toMatchObject({ moneda: 'PYG', costoEjecucion: '117705000', ivaIncluido: '10500000', costoGrupoComponentes: '112205000', costoGrupoServicios: '5500000' });
    const lineas = p.items.flatMap((i: { componentes: unknown[] }) => i.componentes) as { codigoSnapshot: string; costoUnitarioLocal: string; costoTotalLocal: string }[];
    const porCodigo = Object.fromEntries(lineas.map((l) => [l.codigoSnapshot, l]));
    expect(porCodigo['BIEN-A']).toMatchObject({ costoUnitarioLocal: '1100000', costoTotalLocal: '110000000' });
    expect(porCodigo['BIEN-B']).toMatchObject({ costoUnitarioLocal: '735000', costoTotalLocal: '2205000' });
    expect(porCodigo['SERV-S']).toMatchObject({ costoUnitarioLocal: '550000', costoTotalLocal: '5500000' });
    // La suma de las líneas es exactamente el total (sin deriva de redondeo)
    expect(lineas.reduce((t, l) => t + Number(l.costoTotalLocal), 0)).toBe(117705000);
    expect(p.items.map((i: { costoTotalLocal: string }) => i.costoTotalLocal)).toEqual(['112205000', '5500000']);
  });

  it('§26 regla de consistencia: el costo directo del análisis es el consolidado de la planilla; el TC lo fija la planilla', async () => {
    const r = await admin.post(`/proyectos/${ids.proyecto}/analisis`, { idPlanilla: ids.planilla, nombreEscenario: 'Esperado', tipoEscenario: 'ESPERADO', modoCalculo: 'UTILIDAD_DESEADA', moneda: 'PYG', tipoCambio: '9999' });
    expect(r.status).toBe(201);
    ids.analisis = r.body.id;
    expect(r.body.tipoCambio).toBe('7350'); // el TC informado se ignora
    await configurar(ids.analisis, {});
    const x = await resultado(ids.analisis);
    expect(x.costos.costoProyecto).toBe('117705000.0000');
    expect(x.costos.ivaIncluido).toBe('10500000.0000');
    // El TC ya no se edita en el análisis
    const ed = await admin.patch(`/analisis/${ids.analisis}`, { tipoCambio: '8000' });
    expect([200, 400]).toContain(ed.status);
    expect((await admin.get(`/analisis/${ids.analisis}`)).body.tipoCambio).toBe('7350');
  });

  it('al cambiar el TC de la planilla se reconvierten las líneas USD, las líneas Gs no cambian y el análisis en borrador se sincroniza', async () => {
    const r = await admin.patch(`/planillas/${ids.planilla}`, { tipoCambio: '7000', fuenteTipoCambio: 'Cotización bancaria del día' });
    expect(r.status).toBe(200);
    expect(r.body.analisisSincronizados).toEqual(['AF-001 v1']);
    expect(r.body.totalesLocales.costoEjecucion).toBe('117600000');
    const lineas = r.body.items.flatMap((i: { componentes: unknown[] }) => i.componentes) as { codigoSnapshot: string; costoTotalLocal: string }[];
    expect(lineas.find((l) => l.codigoSnapshot === 'BIEN-A')!.costoTotalLocal).toBe('110000000');
    expect(lineas.find((l) => l.codigoSnapshot === 'BIEN-B')!.costoTotalLocal).toBe('2100000');
    const a = (await admin.get(`/analisis/${ids.analisis}`)).body;
    expect(a.tipoCambio).toBe('7000');
    expect(a.costosDesactualizados).toBe(false);
    expect(a.resultado.detalle.resultado.costos.costoProyecto).toBe('117600000.0000');
    const aud = await prisma.auditoria.findMany({ where: { entidad: 'ANALISIS_FINANCIERO', idRegistro: String(ids.analisis), accion: 'SINCRONIZADO_CON_PLANILLA' } });
    expect(aud).toHaveLength(1);
    const audPl = await prisma.auditoria.findFirstOrThrow({ where: { entidad: 'PLANILLA_COSTO', accion: 'CAMBIO_TIPO_CAMBIO' }, orderBy: { id: 'desc' } });
    expect(audPl.valorAnterior).toMatchObject({ fuenteTipoCambio: 'BCP referencial' });
    expect(audPl.valorNuevo).toMatchObject({ fuenteTipoCambio: 'Cotización bancaria del día' });
  });

  it('modalidad de visualización por planilla y predeterminado configurable (no altera planillas existentes)', async () => {
    const v = await admin.put(`/planillas/${ids.planilla}/visualizacion-moneda`, { visualizacionMoneda: 'GUARANIES' });
    expect(v.status).toBe(200);
    expect(v.body.visualizacionMoneda).toBe('GUARANIES');
    expect((await admin.put('/parametros-sistema/planilla.visualizacion_moneda', { valor: 'EUROS' })).status).toBe(422);
    expect((await admin.put('/parametros-sistema/no.existe', { valor: 'X' })).status).toBe(404);
    expect((await admin.put('/parametros-sistema/planilla.visualizacion_moneda', { valor: 'MONEDA_ADQUISICION' })).status).toBe(200);
    const p2 = await admin.post(`/proyectos/${ids.proyecto}/planillas`, { nombre: 'Alternativa', tipoCambio: '7000' });
    expect(p2.body.visualizacionMoneda).toBe('MONEDA_ADQUISICION');
    expect((await admin.get(`/planillas/${ids.planilla}`)).body.visualizacionMoneda).toBe('GUARANIES');
    const params = (await admin.get('/parametros-sistema')).body as { clave: string; valor: string }[];
    expect(params.find((x) => x.clave === 'planilla.visualizacion_moneda')!.valor).toBe('MONEDA_ADQUISICION');
  });
});

describe('§23 Criterio de acreditabilidad del IVA (proyección)', () => {
  it('Automático: crédito = 100 % del IVA contenido; IVA no acreditable 0', async () => {
    await configurar(ids.analisis, { tratamientoCredito: 'AUTOMATICO' });
    const x = await resultado(ids.analisis);
    expect(x.costos).toMatchObject({ ivaIncluido: '10500000.0000', creditoFiscal: '10500000.0000', ivaNoRecuperable: '0.0000', costoEconomico: '107100000.0000' });
  });

  it('Conservador 60 %: crédito 6.300.000, no acreditable 4.200.000', async () => {
    await configurar(ids.analisis, { tratamientoCredito: 'PORCENTAJE_UNIFORME', porcentajeCreditoUniforme: '60' });
    const x = await resultado(ids.analisis);
    expect(x.costos).toMatchObject({ creditoFiscal: '6300000.0000', ivaNoRecuperable: '4200000.0000' });
  });

  it('Personalizado: bienes al 50 %, el resto al general (100 %) → 5.000.000 + 500.000', async () => {
    const r = await admin.patch(`/analisis/${ids.analisis}/configuracion`, CONFIG({ tratamientoCredito: 'PERSONALIZADO', porcentajeCreditoUniforme: '100', excepcionesCredito: [{ rubro: 'BIEN', porcentaje: '50' }] }));
    expect(r.status).toBe(200);
    const x = await resultado(ids.analisis);
    expect(x.costos).toMatchObject({ creditoFiscal: '5500000.0000', ivaNoRecuperable: '5000000.0000' });
    // Sin IVA duplicado: el débito se calcula sobre el precio, el crédito solo sobre el IVA contenido de los costos
    expect(new Set(x.fiscal ? [x.fiscal.ivaCredito] : [])).toEqual(new Set(['5500000.0000']));
    // Una misma excepción no puede repetirse
    const dup = await admin.patch(`/analisis/${ids.analisis}/configuracion`, CONFIG({ tratamientoCredito: 'PERSONALIZADO', excepcionesCredito: [{ rubro: 'BIEN', porcentaje: '50' }, { rubro: 'BIEN', porcentaje: '40' }] }));
    expect(dup.status).toBe(400);
  });
});

describe('§24 Imprevistos: porcentaje manual y matriz de riesgos', () => {
  it('porcentaje manual 5 % sobre el costo directo: reserva 5.880.000, costo ajustado 123.480.000', async () => {
    await configurar(ids.analisis, { metodoImprevistos: 'PORCENTAJE', porcentajeImprevistos: '5' });
    const x = await resultado(ids.analisis);
    expect(x.costos).toMatchObject({ costoProyecto: '117600000.0000', reservaImprevistos: '5880000.0000', costoAjustado: '123480000.0000', costoEconomico: '112980000.0000' });
    const bd = await prisma.resultadoFinanciero.findUniqueOrThrow({ where: { idAnalisis: ids.analisis } });
    expect(bd.reservaImprevistos.toString()).toBe('5880000');
    expect(bd.costoAjustado!.toString()).toBe('123480000');
  });

  it('matriz de riesgos: exposición = probabilidad × impacto; se persiste por riesgo; los inactivos no suman', async () => {
    const base = { categoria: 'LOGISTICA_TRANSPORTE', nivel: 'MEDIO' };
    const r1 = await admin.post(`/analisis/${ids.analisis}/riesgos`, { ...base, nombre: 'Flete adicional', probabilidad: '30', tipoImpacto: 'IMPORTE_FIJO', importeImpacto: '10000000', monedaImpacto: 'PYG' });
    expect(r1.status).toBe(201);
    await admin.post(`/analisis/${ids.analisis}/riesgos`, { ...base, categoria: 'MANO_OBRA', nombre: 'Horas extra de instalación', probabilidad: '50', tipoImpacto: 'PORCENTAJE_BASE', porcentajeImpacto: '20', baseAfectada: 'SERVICIOS' });
    await admin.post(`/analisis/${ids.analisis}/riesgos`, { ...base, categoria: 'VARIACION_CAMBIARIA', nombre: 'Repuesto importado', probabilidad: '10', tipoImpacto: 'IMPORTE_FIJO', importeImpacto: '1000', monedaImpacto: 'USD' });
    await admin.post(`/analisis/${ids.analisis}/riesgos`, { ...base, nombre: 'Riesgo cerrado', probabilidad: '90', tipoImpacto: 'IMPORTE_FIJO', importeImpacto: '50000000', monedaImpacto: 'PYG', estado: 'CERRADO' });
    await admin.post(`/analisis/${ids.analisis}/riesgos`, { ...base, categoria: 'IMPORTACION_NACIONALIZACION', nombre: 'Aduana', probabilidad: '50', tipoImpacto: 'PORCENTAJE_BASE', porcentajeImpacto: '10', baseAfectada: 'IMPORTADOS' });
    // Sin ítem en la base ITEM → validación
    expect((await admin.post(`/analisis/${ids.analisis}/riesgos`, { ...base, nombre: 'X', probabilidad: '10', tipoImpacto: 'PORCENTAJE_BASE', porcentajeImpacto: '10', baseAfectada: 'ITEM' })).status).toBe(400);
    // Todavía con el método PORCENTAJE: la matriz no se suma
    expect((await resultado(ids.analisis)).costos.reservaImprevistos).toBe('5880000.0000');
    await configurar(ids.analisis, { metodoImprevistos: 'MATRIZ_RIESGOS' });
    // 3.000.000 + 550.000 + (1.000 × 7.000 × 10 % = 700.000) + (2.100.000 × 10 % × 50 % = 105.000) = 4.355.000
    const x = await resultado(ids.analisis);
    expect(x.costos).toMatchObject({ reservaImprevistos: '4355000.0000', costoAjustado: '121955000.0000' });
    const riesgos = await prisma.analisisRiesgo.findMany({ where: { idAnalisis: ids.analisis }, orderBy: { orden: 'asc' } });
    // El riesgo cerrado conserva su exposición informativa (90 % × 50M) pero no integra la reserva
    expect(riesgos.map((r) => r.exposicion.toString())).toEqual(['3000000', '550000', '700000', '45000000', '105000']);
    expect(riesgos[1].baseCalculada!.toString()).toBe('5500000');
  });

  it('ajuste manual de la reserva: exige motivo, conserva el valor calculado y queda auditado', async () => {
    const sin = await admin.patch(`/analisis/${ids.analisis}/configuracion`, CONFIG({ metodoImprevistos: 'MATRIZ_RIESGOS', reservaAjustada: '5000000' }));
    expect(sin.status).toBe(400);
    await configurar(ids.analisis, { metodoImprevistos: 'MATRIZ_RIESGOS', reservaAjustada: '5000000', motivoAjusteReserva: 'Criterio de la gerencia' });
    const x = await resultado(ids.analisis);
    expect(x.costos.reservaImprevistos).toBe('5000000.0000');
    const sim = await admin.post(`/analisis/${ids.analisis}/simular`, {});
    expect(sim.body.imprevistos).toMatchObject({ reservaCalculada: '4355000.0000', ajusteManual: '645000.0000', reserva: '5000000.0000' });
    const aud = await prisma.auditoria.findFirstOrThrow({ where: { entidad: 'ANALISIS_FINANCIERO', idRegistro: String(ids.analisis), accion: 'CONFIGURACION' }, orderBy: { id: 'desc' } });
    expect(aud.valorNuevo).toMatchObject({ reservaAjustada: '5000000', motivoAjusteReserva: 'Criterio de la gerencia' });
  });

  it('§25 utilidad deseada sobre el costo ajustado: PVN = (directo + reserva − crédito) / (1 − 20 %)', async () => {
    await configurar(ids.analisis, { metodoImprevistos: 'MATRIZ_RIESGOS', reservaAjustada: '5000000', motivoAjusteReserva: 'Criterio de la gerencia' });
    const x = await resultado(ids.analisis);
    // (117.600.000 + 5.000.000 − 10.500.000) / 0,8 = 140.125.000
    expect(x.precio.neto).toBe('140125000.0000');
    expect(x.resultados.utilidadNeta).toBe('28025000.0000');
  });

  it('los riesgos se copian al duplicar el escenario y el resultado coincide', async () => {
    const d = await admin.post(`/analisis/${ids.analisis}/duplicar`, { nombreEscenario: 'Copia con riesgos' });
    expect(d.status).toBe(201);
    expect(await prisma.analisisRiesgo.count({ where: { idAnalisis: d.body.id } })).toBe(5);
    expect((await resultado(d.body.id)).costos.reservaImprevistos).toBe('5000000.0000');
    // Editar y eliminar un riesgo recalcula
    const r = await prisma.analisisRiesgo.findFirstOrThrow({ where: { idAnalisis: d.body.id, nombre: 'Flete adicional' } });
    await configurar(d.body.id, { metodoImprevistos: 'MATRIZ_RIESGOS', reservaAjustada: null, motivoAjusteReserva: null });
    expect((await admin.del(`/analisis-riesgos/${r.id}`)).status).toBe(200);
    expect((await resultado(d.body.id)).costos.reservaImprevistos).toBe('1355000.0000');
  });
});

describe('§27 Estados: lo aprobado no cambia en silencio', () => {
  it('una planilla aprobada no admite cambiar el TC, pero sí la visualización', async () => {
    expect((await admin.post(`/planillas/${ids.planilla}/enviar-revision`)).status).toBe(201);
    expect((await admin.post(`/planillas/${ids.planilla}/aprobar`)).status).toBe(201);
    expect((await admin.patch(`/planillas/${ids.planilla}`, { tipoCambio: '7500' })).status).toBe(409);
    const v = await admin.put(`/planillas/${ids.planilla}/visualizacion-moneda`, { visualizacionMoneda: 'AMBAS' });
    expect(v.status).toBe(200);
    expect(v.body.tipoCambio).toBe('7000');
    // La nueva versión conserva TC, fuente y visualización
    const nv = await admin.post(`/planillas/${ids.planilla}/nueva-version`);
    expect(nv.body).toMatchObject({ tipoCambio: '7000', fuenteTipoCambio: 'Cotización bancaria del día', visualizacionMoneda: 'AMBAS' });
    expect(nv.body.totalesLocales.costoEjecucion).toBe('117600000');
    ids.nueva = nv.body.id;
  });
});

describe('§28 Unidad de medida y presentación por perfil de entidad', () => {
  it('los perfiles base existen sin reglas y pendientes de validación', async () => {
    const perfiles = (await admin.get('/perfiles-entidad')).body as { codigo: string; estadoValidacion: string; combinaciones: unknown[] }[];
    expect(perfiles.map((p) => p.codigo)).toEqual(expect.arrayContaining(['DNCP', 'ITAIPU', 'PTI_FPTI', 'BID', 'PNUD', 'UNOPS']));
    expect(perfiles.every((p) => p.estadoValidacion === 'PENDIENTE_VALIDACION')).toBe(true);
  });

  it('carga combinaciones, propone la predeterminada al crear un ítem y registra la edición manual', async () => {
    const unidades = (await admin.get('/maestros/unidades')).body as { id: number; nombre: string }[];
    const pres = (await admin.get('/maestros/presentaciones')).body as { id: number; nombre: string }[];
    const u = (n: string) => unidades.find((x) => x.nombre === n)!.id;
    const pz = (n: string) => pres.find((x) => x.nombre === n)!.id;
    const perfiles = (await admin.get('/perfiles-entidad')).body as { id: number; codigo: string; nombre: string }[];
    const dncp = perfiles.find((p) => p.codigo === 'DNCP')!;
    // Validar sin fuente documental → rechazo
    expect((await admin.put(`/perfiles-entidad/${dncp.id}`, { codigo: 'DNCP', nombre: dncp.nombre, estadoValidacion: 'VALIDADO' })).status).toBe(400);
    const r = await admin.put(`/perfiles-entidad/${dncp.id}`, {
      codigo: 'DNCP', nombre: dncp.nombre,
      combinaciones: [
        { idUnidad: u('Global'), idPresentacion: pz('Global'), predeterminada: true },
        { idUnidad: u('Unidad'), idPresentacion: pz('Unidad'), predeterminada: false },
      ],
    });
    expect(r.status).toBe(200);
    expect(r.body.combinaciones).toHaveLength(2);
    expect((await admin.patch(`/proyectos/${ids.proyecto}`, { idPerfilEntidad: dncp.id })).status).toBe(200);
    const it = await admin.post(`/planillas/${ids.nueva}/items`, { descripcion: 'Ítem contractual' });
    expect(it.status).toBe(201);
    const nuevo = it.body.items.find((i: { descripcion: string }) => i.descripcion === 'Ítem contractual');
    expect(nuevo).toMatchObject({ unidadContractualSnapshot: 'Global', presentacionSnapshot: 'Global', cantidadContractual: '1', unidadEditadaManual: false, advertenciaPerfil: null });
    // Edición manual con una combinación fuera del perfil: se permite, se advierte y queda auditada
    const ed = await admin.patch(`/items/${nuevo.id}`, { idUnidadContractual: u('Lote'), idPresentacion: pz('Caja'), cantidadContractual: '2', motivoCambioUnidad: 'Pliego pide lote' });
    expect(ed.status).toBe(200);
    const despues = ed.body.items.find((i: { id: number }) => i.id === nuevo.id);
    expect(despues).toMatchObject({ unidadContractualSnapshot: 'Lote', presentacionSnapshot: 'Caja', cantidadContractual: '2', unidadEditadaManual: true });
    expect(despues.advertenciaPerfil).toMatch(/no figura en el perfil DNCP/);
    const aud = await prisma.auditoria.findFirstOrThrow({ where: { accion: 'ITEM_UNIDAD_CONTRACTUAL' }, orderBy: { id: 'desc' } });
    expect(aud.valorAnterior).toMatchObject({ unidad: 'Global', presentacion: 'Global' });
    expect(aud.valorNuevo).toMatchObject({ unidad: 'Lote', presentacion: 'Caja', motivo: 'Pliego pide lote' });
    // La cantidad contractual no altera las cantidades ni los costos de los componentes
    const pl = (await admin.get(`/planillas/${ids.nueva}`)).body;
    expect(pl.totalesLocales.costoEjecucion).toBe('117600000');
  });

  it('exporta a Excel con las columnas en guaraníes y de presentación contractual', async () => {
    const x = await admin.get(`/planillas/${ids.nueva}/exportar/excel`).buffer(true).parse((res, cb) => {
      const partes: Buffer[] = [];
      res.on('data', (c: Buffer) => partes.push(c));
      res.on('end', () => cb(null, Buffer.concat(partes)));
    });
    expect(x.status).toBe(200);
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(x.body as Buffer);
    const cab = wb.getWorksheet('Planilla')!.getRow(8).values as string[];
    expect(cab).toEqual(expect.arrayContaining(['Unitario Gs', 'Total Gs', 'Unidad contractual', 'Presentación', 'Cant. contractual']));
    const pdf = await admin.get(`/planillas/${ids.nueva}/exportar/pdf`);
    expect(pdf.status).toBe(200);
  });
});
