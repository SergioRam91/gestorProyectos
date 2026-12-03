/**
 * Análisis financiero a nivel de PROYECTO sobre un costo consolidado que proviene de alternativas de
 * adquisición. Casos obligatorios 6 (formación del precio), 7 (presupuesto del cliente) y 10
 * (escenarios ligados a una versión de costos), por la API contra PostgreSQL real.
 *
 * Planilla con tipo de cambio 1 (los guaraníes no se alteran al pasar por USD): un equipo comprado a
 * un distribuidor local por ₲66.000.000 con IVA 10 % incluido y 100 % acreditable →
 * costo bruto 66.000.000, crédito 6.000.000, costo económico consolidado 60.000.000.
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
const M = (n: number) => String(n * 1_000_000);
const D = (v: { toString(): string }) => new Decimal(v.toString());
const resultadoBd = (id: number) => prisma.resultadoFinanciero.findUniqueOrThrow({ where: { idAnalisis: id } });

/** Configuración explícita del escenario: ningún porcentaje se toma como regla universal. */
const CONFIG = (extra: object = {}) => ({
  porcentajeAdminInterno: '1.5',
  porcentajeAdminExterno: '20',
  criterioUtilidad: 'NETO_SOBRE_PRECIO_NETO',
  porcentajeUtilidadDeseada: '35',
  tasaIva: '10',
  tratamientoCredito: 'SEGUN_COMPONENTES',
  retencionIvaAplica: false,
  rentaAplica: false,
  retencionDncpAplica: false,
  ...extra,
});

beforeAll(async () => {
  prepararBd();
  await limpiarDatosNegocio(prisma);
  app = await crearApp();
  admin = cliente(app);
  await ingresar(admin, process.env.SEED_ADMIN_EMAIL!, process.env.SEED_ADMIN_PASSWORD!);
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('Preparación: costo consolidado desde la adquisición', () => {
  it('alternativa local en guaraníes → planilla con bruto 66M, crédito 6M y económico 60M', async () => {
    const unidades = (await admin.get('/maestros/unidades')).body as { id: number }[];
    const dist = (await admin.post('/maestros/distribuidores', { razonSocial: 'Integrador Local SA', ruc: '80033333-3' })).body.id;
    const c = await admin.post('/componentes', { codigoComponente: 'EQ-66M', descripcion: 'Equipamiento', tipoComponente: 'BIEN', idUnidadMedida: unidades[0].id, costoUnitarioReferencia: '0', monedaReferencia: 'PYG' });
    ids.componente = c.body.id;
    const alt = await admin.post(`/componentes/${ids.componente}/alternativas`, {
      idDistribuidor: dist,
      modalidad: 'DISTRIBUIDOR_LOCAL',
      moneda: 'PYG',
      precioBrutoOrigen: M(66),
      ivaPrecio: { condicion: 'GRAVADO', tasa: '10', modo: 'INCLUIDO', acreditabilidad: 'TOTAL' },
    });
    expect(alt.body).toMatchObject({ costoAdquisicion: M(66), ivaContenido: M(6), creditoReconocido: M(6), costoEconomico: M(60) });
    ids.alternativa = alt.body.id;
    const e = await admin.post('/empresas', { razonSocial: 'Ministerio de Prueba', ruc: '80044444-4' });
    ids.proyecto = (await admin.post('/proyectos', { idEmpresa: e.body.id, nombre: 'Licitación equipamiento' })).body.id;
    ids.planilla = (await admin.post(`/proyectos/${ids.proyecto}/planillas`, { nombre: 'Costeo', tipoCambio: '1' })).body.id;
    const it = await admin.post(`/planillas/${ids.planilla}/items`, { descripcion: 'Suministro' });
    const r = await admin.post(`/items/${it.body.items[0].id}/componentes`, { idComponente: ids.componente, idAlternativa: ids.alternativa, cantidad: '1' });
    expect(r.body).toMatchObject({ costoEjecucion: M(66), ivaIncluido: M(6), creditoFiscal: M(6), costoEconomico: M(60), costoConfirmado: M(66), costoEstimado: '0', lineasSinCredito: 0 });
  });
});

describe('Caso 6 — formación del precio de venta por cálculo inverso', () => {
  it('resuelve el precio para 35 % sobre el precio neto con AI 1,5 % del bruto, AE 20 % del neto y pólizas ₲500.000', async () => {
    const r = await admin.post(`/proyectos/${ids.proyecto}/analisis`, {
      idPlanilla: ids.planilla,
      nombreEscenario: 'Utilidad objetivo 35 %',
      tipoEscenario: 'UTILIDAD_OBJETIVO',
      modoCalculo: 'UTILIDAD_DESEADA',
      moneda: 'PYG',
    });
    expect(r.status).toBe(201);
    ids.caso6 = r.body.id;
    expect(r.body.tipoEscenario).toBe('UTILIDAD_OBJETIVO');
    expect((await admin.patch(`/analisis/${ids.caso6}/configuracion`, CONFIG())).status).toBe(200);
    const tipos = (await admin.get('/finanzas/tipos-poliza')).body as { id: number; codigo: string }[];
    const pz = await admin.post(`/analisis/${ids.caso6}/polizas`, { idTipoPoliza: tipos.find((t) => t.codigo === 'FIEL_CUMPLIMIENTO')!.id, modalidadCalculo: 'IMPORTE_FIJO', costoCotizado: '500000', monedaCotizacion: 'PYG' });
    expect(pz.status).toBe(201);

    const res = await resultadoBd(ids.caso6);
    const pvb = D(res.precioVentaBruto);
    const pvn = D(res.precioVentaNeto);
    // Base: costo económico consolidado (el crédito de la composición, sin duplicar IVA)
    expect(res.costoProyecto.toString()).toBe(M(66));
    expect(res.creditoFiscal.toString()).toBe(M(6));
    expect(res.costoEconomico.toString()).toBe(M(60));
    // Reglas invariables
    expect(pvb.sub(pvn.mul('1.1')).abs().lte('0.0001')).toBe(true); // PVB = PVN × (1 + IVA)
    expect(D(res.costoAdministrativoInterno).sub(pvb.mul('0.015')).abs().lte('0.0001')).toBe(true); // AI = PVB × 1,5 %
    expect(D(res.costoAdministrativoExterno).sub(pvn.mul('0.2')).abs().lte('0.0001')).toBe(true); // AE = PVN × 20 %
    expect(res.costoPolizas.toString()).toBe('500000');
    // Solución analítica: PVN × (1 − 0,0165 − 0,20 − 0,35) = 60.500.000 → PVN ≈ 139.561.707
    const pvnTeorico = new Decimal(60_500_000).div('0.4335');
    expect(pvn.sub(pvnTeorico).abs().lt(1)).toBe(true);
    // La utilidad alcanzada cumple el objetivo y se verifica con los importes persistidos
    const rai = pvn.sub(res.costoEconomico.toString()).sub(res.costoAdministrativoInterno.toString()).sub(res.costoAdministrativoExterno.toString()).sub(res.costoPolizas.toString());
    expect(rai.toString()).toBe(res.utilidadAntesImpuestos.toString());
    expect(D(res.utilidadDespuesImpuestos).gte(pvn.mul('0.35').toDecimalPlaces(4))).toBe(true);
    const a = await admin.get(`/analisis/${ids.caso6}`);
    expect(a.body.cumpleObjetivo).toBe(true);
    // Detalle de cada concepto y calidad del costo
    expect(a.body.administraciones.map((x: { tipoAdministracion: string; baseCalculo: string }) => `${x.tipoAdministracion}:${x.baseCalculo}`).sort()).toEqual(['EXTERNA:PRECIO_VENTA_NETO', 'INTERNA:PRECIO_VENTA_BRUTO']);
    expect(a.body.calidadCosto).toMatchObject({ costoBruto: '66000000.0000', creditoFiscal: '6000000.0000', costoEconomico: '60000000.0000', confirmado: '66000000.0000', estimado: '0.0000', pendiente: '0.0000', porcentajeConfirmado: '100.00' });
    expect(a.body.vinculoPlanilla).toMatchObject({ estado: 'VIGENTE', motivos: [], planillaVigente: null });
  });

  it('la utilidad deseada no es permanente: otro escenario del mismo proyecto usa 20 %', async () => {
    const d = await admin.post(`/analisis/${ids.caso6}/duplicar`, { nombreEscenario: 'Conservador 20 %', tipoEscenario: 'CONSERVADOR' });
    expect(d.status).toBe(201);
    await admin.patch(`/analisis/${d.body.id}/configuracion`, CONFIG({ porcentajeUtilidadDeseada: '20' })).expect(200);
    const r20 = await resultadoBd(d.body.id);
    const r35 = await resultadoBd(ids.caso6);
    expect(D(r20.precioVentaNeto).lt(D(r35.precioVentaNeto))).toBe(true);
    expect(D(r20.utilidadDespuesImpuestos).gte(D(r20.precioVentaNeto).mul('0.2').toDecimalPlaces(4))).toBe(true);
    ids.caso6b = d.body.id;
  });
});

describe('Caso 7 — presupuesto del cliente ₲110.000.000 con IVA incluido', () => {
  it('calcula la rentabilidad real sin duplicar IVA ni crédito', async () => {
    const r = await admin.post(`/proyectos/${ids.proyecto}/analisis`, {
      idPlanilla: ids.planilla,
      nombreEscenario: 'Presupuesto máximo del cliente',
      tipoEscenario: 'PRESUPUESTO_CLIENTE',
      modoCalculo: 'PRESUPUESTO_CLIENTE',
      presupuestoCliente: M(110),
      presupuestoIncluyeIva: true,
      moneda: 'PYG',
    });
    expect(r.status).toBe(201);
    ids.caso7 = r.body.id;
    // Impuesto a la renta configurado expresamente para este escenario
    await admin.patch(`/analisis/${ids.caso7}/configuracion`, CONFIG({ rentaAplica: true, tasaRenta: '10', baseRenta: 'RESULTADO_ANTES_IMPUESTOS' })).expect(200);
    const tipos = (await admin.get('/finanzas/tipos-poliza')).body as { id: number; codigo: string }[];
    await admin.post(`/analisis/${ids.caso7}/polizas`, { idTipoPoliza: tipos.find((t) => t.codigo === 'FIEL_CUMPLIMIENTO')!.id, modalidadCalculo: 'IMPORTE_FIJO', costoCotizado: '500000', monedaCotizacion: 'PYG' }).expect(201);
    const res = await resultadoBd(ids.caso7);
    expect(res.precioVentaBruto.toString()).toBe(M(110));
    expect(res.precioVentaNeto.toString()).toBe(M(100));
    expect(res.costoAdministrativoInterno.toString()).toBe('1650000'); // 1,5 % × 110M
    expect(res.costoAdministrativoExterno.toString()).toBe(M(20)); // 20 % × 100M
    expect(res.costoEconomico.toString()).toBe(M(60));
    // 100M − 60M − 1,65M − 20M − 0,5M = 17,85M; renta 10 % = 1,785M; utilidad neta 16,065M
    expect(res.utilidadAntesImpuestos.toString()).toBe('17850000');
    expect(res.impuestosDefinitivos.toString()).toBe('1785000');
    expect(res.utilidadDespuesImpuestos.toString()).toBe('16065000');
    const f = await prisma.resultadoFiscal.findUniqueOrThrow({ where: { idAnalisis: ids.caso7 } });
    // IVA: débito 10M − crédito de la composición 6M = 4M a pagar (el crédito no se resta dos veces)
    expect(f.ivaDebito.toString()).toBe(M(10));
    expect(f.ivaNeto.toString()).toBe(M(4));
    const a = await admin.get(`/analisis/${ids.caso7}`);
    expect(a.body.cumpleObjetivo).toBe(false); // 16,065 % < 35 % deseado
    expect(D(a.body.resultado.precioMinimoAceptable).gt(0)).toBe(true);
  });
});

describe('Caso 10 — escenarios ligados a una versión de costos', () => {
  it('al cambiar los costos (nueva versión) los escenarios anteriores conservan sus resultados y quedan marcados', async () => {
    const antes = await Promise.all([ids.caso6, ids.caso6b, ids.caso7].map(resultadoBd));
    // Se aprueba la v1 y se genera la v2 con un costo mayor (cambio de la alternativa + actualización)
    await admin.post(`/planillas/${ids.planilla}/enviar-revision`).expect(201);
    await admin.post(`/planillas/${ids.planilla}/aprobar`).expect(201);
    const v2 = await admin.post(`/planillas/${ids.planilla}/nueva-version`);
    ids.planillaV2 = v2.body.id;
    await admin.put(`/alternativas/${ids.alternativa}`, {
      idDistribuidor: (await prisma.alternativaAdquisicion.findUniqueOrThrow({ where: { id: ids.alternativa } })).idDistribuidor,
      modalidad: 'DISTRIBUIDOR_LOCAL',
      moneda: 'PYG',
      precioBrutoOrigen: M(77),
      ivaPrecio: { condicion: 'GRAVADO', tasa: '10', modo: 'INCLUIDO', acreditabilidad: 'TOTAL' },
    }).expect(200);
    const act = await admin.post(`/planillas/${ids.planillaV2}/actualizar-costos`);
    expect(act.body).toMatchObject({ costoEjecucion: M(77), costoEconomico: M(70) });

    // Resultados históricos intactos
    const despues = await Promise.all([ids.caso6, ids.caso6b, ids.caso7].map(resultadoBd));
    expect(despues).toEqual(antes);
    // Marcados como vinculados a una versión anterior
    const a = await admin.get(`/analisis/${ids.caso6}`);
    expect(a.body.vinculoPlanilla.estado).toBe('DESACTUALIZADO');
    expect(a.body.vinculoPlanilla.motivos.join(' ')).toMatch(/versión posterior/);
    expect(a.body.vinculoPlanilla.planilla.version).toBe(1);
    const lista = await admin.get(`/proyectos/${ids.proyecto}/analisis`);
    expect(lista.body.every((x: { costosVersionAnterior: boolean }) => x.costosVersionAnterior)).toBe(true);
  });

  it('se proyecta un escenario nuevo con la versión vigente; el original no cambia', async () => {
    // Mientras la v2 está en borrador, la versión vigente sigue siendo la v1 aprobada
    expect((await admin.post(`/analisis/${ids.caso6}/proyectar-version-vigente`)).body.codigo).toBe('SIN_VERSION_POSTERIOR');
    await admin.post(`/planillas/${ids.planillaV2}/enviar-revision`).expect(201);
    await admin.post(`/planillas/${ids.planillaV2}/aprobar`).expect(201);
    const a = await admin.get(`/analisis/${ids.caso6}`);
    expect(a.body.vinculoPlanilla.motivos.join(' ')).toMatch(/reemplazada/);
    expect(a.body.vinculoPlanilla.planillaVigente).toMatchObject({ id: ids.planillaV2, version: 2, estado: 'APROBADA' });
    const antes = await resultadoBd(ids.caso6);
    const p = await admin.post(`/analisis/${ids.caso6}/proyectar-version-vigente`);
    expect(p.status).toBe(201);
    expect(p.body).toMatchObject({ idPlanilla: ids.planillaV2, tipoEscenario: 'UTILIDAD_OBJETIVO', version: 1 });
    expect(p.body.codigoAnalisis).not.toBe(a.body.codigoAnalisis);
    const nuevo = await resultadoBd(p.body.id);
    expect(nuevo.costoEconomico.toString()).toBe(M(70));
    expect(D(nuevo.precioVentaNeto).gt(D(antes.precioVentaNeto))).toBe(true);
    expect(await resultadoBd(ids.caso6)).toEqual(antes);
    const nv = await admin.get(`/analisis/${p.body.id}`);
    expect(nv.body.vinculoPlanilla.estado).toBe('VIGENTE');
  });

  it('el análisis es solo del proyecto: no existe rentabilidad por componente', async () => {
    const a = await admin.get(`/analisis/${ids.caso7}`);
    const texto = JSON.stringify(a.body);
    expect(texto).not.toMatch(/utilidadComponente|margenComponente|rentabilidadComponente/);
    const cols = await prisma.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns
       WHERE table_name IN ('item_componente', 'componente_distribuidor', 'concepto_costo_adquisicion')
         AND (column_name LIKE '%utilidad%' OR column_name LIKE '%margen%' OR column_name LIKE '%precio_venta%')`;
    expect(cols).toEqual([]);
  });
});
