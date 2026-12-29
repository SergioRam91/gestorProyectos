/**
 * Especificación «Módulo de gastos indirectos por proyecto»: casos §13 por la API contra PostgreSQL real (erp_test),
 * permisos por área (§11), controles de duplicación (§9), etapa real, cierre y comparación (§6 y §8). Valores en Gs.
 *
 * Recurso «Ingeniero de preventa»: costo laboral 8.000.000 / 160 h productivas = 50.000 por hora.
 * Proyecto A (oferta): planilla con costo directo 100.000.000 (no gravado), TC 7.350.
 *   Caso 1  PRE-01 · 30 h                         = 1.500.000
 *   Caso 2  LEG-07 · consultoría legal directa     = 1.200.000 (sin comprobante: sin IVA)
 *   Caso 3  EST-01 · 10 % del gasto general 20 M   = 2.000.000
 *   Caso 4  total                                  = 4.700.000
 *   Caso 8  + ADM-09 3.300.000 → indirectos 8 M; imprevistos 3 % del directo → 100 + 8 + 3 = 111.000.000
 * Proyecto B (ejecución): mismos 3 gastos; reales 1.700.000 + 1.500.000 + 2.000.000 = 5.200.000 → caso 5 (+500.000, 10,64 %).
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
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');

async function usuario(email: string) {
  const r = await admin.post('/usuarios', { nombre: 'Usuario', apellido: 'Indirectos', email, passwordTemporal: PASS, rolesGlobales: [] });
  expect(r.status).toBe(201);
  const c = cliente(app);
  await ingresar(c, email, PASS);
  await c.post('/auth/password', { actual: PASS, nueva: PASS2, confirmacion: PASS2 });
  return { id: r.body.id as number, c };
}
const rol = async (codigo: string) => ((await admin.get('/roles')).body as { id: number; codigo: string }[]).find((r) => r.codigo === codigo)!.id;
const concepto = (codigo: string) => ids[`c_${codigo}`];
const indirectos = async (idProyecto: number, c: Cliente = admin) => (await c.get(`/proyectos/${idProyecto}/indirectos`)).body;

async function proyectoConPlanilla(nombre: string) {
  const p = await admin.post('/proyectos', { idEmpresa: ids.empresa, nombre });
  const pl = await admin.post(`/proyectos/${p.body.id}/planillas`, { nombre: 'Costeo', tipoCambio: '7350', fuenteTipoCambio: 'BCP referencial' });
  const it = (await admin.post(`/planillas/${pl.body.id}/items`, { descripcion: 'Suministro' })).body.items[0].id;
  const r = await admin.post(`/items/${it}/componentes`, { idComponente: ids.bien, idAlternativa: ids.alternativa, cantidad: '100' });
  expect(r.status).toBe(201);
  return { idProyecto: p.body.id as number, idPlanilla: pl.body.id as number };
}

async function gastosBase(idProyecto: number) {
  const g1 = await admin.post(`/proyectos/${idProyecto}/indirectos`, {
    idConcepto: concepto('PRE-01'),
    descripcion: 'Relevamiento en sitio',
    horas: [{ idRecurso: ids.recurso, actividad: 'Relevamiento técnico', horas: '30' }],
  });
  expect(g1.status).toBe(201);
  const g2 = await admin.post(`/proyectos/${idProyecto}/indirectos`, { idConcepto: concepto('LEG-07'), descripcion: 'Revisión del contrato', proveedor: 'Estudio jurídico', monto: '1200000', condicionTributaria: 'SIN_COMPROBANTE' });
  expect(g2.status).toBe(201);
  const g3 = await admin.post(`/proyectos/${idProyecto}/indirectos`, { idConcepto: concepto('EST-01'), descripcion: 'Administración general asignada' });
  expect(g3.status).toBe(201);
  return [g1.body.gasto, g2.body.gasto, g3.body.gasto];
}

beforeAll(async () => {
  prepararBd();
  await limpiarDatosNegocio(prisma);
  app = await crearApp();
  admin = cliente(app);
  await ingresar(admin, process.env.SEED_ADMIN_EMAIL!, process.env.SEED_ADMIN_PASSWORD!);
  ids.empresa = (await admin.post('/empresas', { razonSocial: 'Cliente Indirectos SA', ruc: '80077001-1' })).body.id;
  const unidad = ((await admin.get('/maestros/unidades')).body as { id: number }[])[0].id;
  const dist = (await admin.post('/maestros/distribuidores', { razonSocial: 'Proveedor Local SA', ruc: '80077002-2' })).body.id;
  ids.bien = (await admin.post('/componentes', { codigoComponente: 'EQ-IND', descripcion: 'Equipo', tipoComponente: 'BIEN', rubroCosto: 'BIEN', idUnidadMedida: unidad, costoUnitarioReferencia: '0', monedaReferencia: 'PYG' })).body.id;
  ids.alternativa = (
    await admin.post(`/componentes/${ids.bien}/alternativas`, { idDistribuidor: dist, modalidad: 'DISTRIBUIDOR_LOCAL', moneda: 'PYG', precioBrutoOrigen: '1000000', ivaPrecio: { condicion: 'NO_GRAVADO', tasa: '0', modo: 'INCLUIDO' } })
  ).body.id;
  ids.servicioMo = (await admin.post('/componentes', { codigoComponente: 'MO-ING', descripcion: 'Hora de ingeniería', tipoComponente: 'SERVICIO', rubroCosto: 'SERVICIO', modoCosto: 'DIRECTO', idUnidadMedida: unidad, costoUnitarioReferencia: '0', monedaReferencia: 'PYG' })).body.id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('Configuración: catálogo inicial, recursos y costo por hora', () => {
  it('siembra las 4 categorías con sus 37 conceptos (9 + 8 + 12 + 8), cada uno con su método', async () => {
    const cat = (await admin.get('/indirectos/catalogo')).body as { codigo: string; area: string; conceptos: { id: number; codigo: string; metodo: string }[] }[];
    expect(cat.map((c) => [c.codigo, c.conceptos.length])).toEqual([
      ['ADM', 9],
      ['LEG', 8],
      ['PRE', 12],
      ['EST', 8],
    ]);
    for (const c of cat.flatMap((x) => x.conceptos)) ids[`c_${c.codigo}`] = c.id;
    expect(cat.find((c) => c.codigo === 'EST')!.conceptos.every((c) => c.metodo === 'DISTRIBUCION')).toBe(true);
  });

  it('caso 1 (configuración): costo por hora = 8.000.000 / 160 = 50.000, con vigencia', async () => {
    ids.recurso = (await admin.post('/indirectos/recursos', { nombre: 'Ingeniero de preventa', puesto: 'Ingeniero', idComponente: ids.servicioMo })).body.id;
    const c = await admin.post(`/indirectos/recursos/${ids.recurso}/costos`, {
      vigenteDesde: '2026-01-01',
      costoLaboralMensual: '8000000',
      horasProductivas: '160',
      desglose: [
        { concepto: 'Salario', importe: '6500000' },
        { concepto: 'Cargas sociales y beneficios', importe: '1500000' },
      ],
    });
    expect(c.status).toBe(201);
    expect(c.body.costoHora).toBe('50000');
    // Horas productivas imposibles se rechazan
    expect((await admin.post(`/indirectos/recursos/${ids.recurso}/costos`, { vigenteDesde: '2026-02-01', costoLaboralMensual: '1', horasProductivas: '800' })).status).toBe(400);
    // Una vigencia anterior o igual a la existente se rechaza
    expect((await admin.post(`/indirectos/recursos/${ids.recurso}/costos`, { vigenteDesde: '2026-01-01', costoLaboralMensual: '9000000', horasProductivas: '160' })).status).toBe(422);
  });

  it('caso 3 (configuración): política de distribución con su base, vigencia y aprobación', async () => {
    const p = await admin.post('/indirectos/politicas', {
      idConcepto: concepto('EST-01'),
      base: 'POOL_PERIODO',
      porcentaje: '10',
      montoPool: '20000000',
      vigenteDesde: '2026-01-01',
      descripcion: 'Administración general del período: 10 % por proyecto activo',
      documentoSustento: 'Acta de gerencia 2026-01',
    });
    expect(p.status).toBe(201);
    expect(p.body.estado).toBe('BORRADOR');
    ids.politica = p.body.id;
    expect((await admin.post(`/indirectos/politicas/${ids.politica}/aprobar`)).status).toBe(201);
    // Regla 10: aprobada, no se modifica (servicio y trigger)
    expect((await admin.patch(`/indirectos/politicas/${ids.politica}`, { porcentaje: '15' })).status).toBe(422);
    await expect(prisma.$executeRawUnsafe(`UPDATE politica_distribucion SET porcentaje = 15 WHERE id_politica = ${ids.politica}`)).rejects.toThrow(/no se modifica/);
    // Una política sin la base requerida es inválida
    expect((await admin.post('/indirectos/politicas', { idConcepto: concepto('EST-02'), base: 'POOL_PERIODO', porcentaje: '5', vigenteDesde: '2026-01-01', descripcion: 'x' })).status).toBe(400);
  });
});

describe('§13 casos 1 a 4 y 8: etapa de oferta e integración con el análisis', () => {
  let g: { id: number; version: number }[];
  it('casos 1, 2 y 3: horas, directo y distribución', async () => {
    const a = await proyectoConPlanilla('Proyecto A — oferta');
    ids.pA = a.idProyecto;
    ids.plA = a.idPlanilla;
    g = await gastosBase(ids.pA);
    const r = await indirectos(ids.pA);
    const porConcepto = Object.fromEntries((r.gastos as { concepto: { codigo: string }; estimado: { importe: string }; metodo: string }[]).map((x) => [x.concepto.codigo, x]));
    expect(porConcepto['PRE-01'].estimado.importe).toBe('1500000');
    expect(porConcepto['PRE-01'].metodo).toBe('HORAS');
    expect(porConcepto['LEG-07'].estimado.importe).toBe('1200000');
    expect(porConcepto['EST-01'].estimado.importe).toBe('2000000');
    // Snapshot del costo por hora usado en la estimación
    expect(r.gastos[0].horas[0]).toMatchObject({ horasEstimadas: '30', costoHoraEstimado: '50000' });
    // Cada gasto se identifica como estimado (no real)
    expect(r.gastos.every((x: { estado: string; real: unknown }) => x.estado === 'ESTIMADO' && x.real === null)).toBe(true);
  });

  it('caso 4: subtotales por área y total general 4.700.000', async () => {
    const r = await indirectos(ids.pA);
    expect(r.totales.estimado).toBe('4700000.0000');
    expect(Object.fromEntries(r.totales.areas.map((a: { area: string; estimado: string }) => [a.area, a.estimado]))).toEqual({
      ADMINISTRACION: '0.0000',
      LEGAL: '1200000.0000',
      PREVENTA_INGENIERIA: '1500000.0000',
      ESTRUCTURA: '2000000.0000',
    });
  });

  it('tratamiento tributario: IVA incluido separa base, IVA y crédito potencial (sin duplicar IVA)', async () => {
    const r = await admin.post(`/proyectos/${ids.pA}/indirectos`, { idConcepto: concepto('ADM-09'), descripcion: 'Gastos de impresión', monto: '3300000', condicionTributaria: 'IVA_INCLUIDO', tasaIva: '10' });
    expect(r.status).toBe(201);
    expect(r.body.gasto.estimado).toMatchObject({ importe: '3300000', baseImponible: '3000000', iva: '300000', creditoPotencial: '300000' });
    ids.gImpresion = r.body.gasto.id;
  });

  it('caso 8: costo económico base = 100.000.000 + 8.000.000; ajustado = base + imprevistos 3.000.000 = 111.000.000', async () => {
    const an = await admin.post(`/proyectos/${ids.pA}/analisis`, { idPlanilla: ids.plA, nombreEscenario: 'Esperado', tipoEscenario: 'ESPERADO', modoCalculo: 'UTILIDAD_DESEADA', moneda: 'PYG' });
    expect(an.status).toBe(201);
    ids.anA = an.body.id;
    // D5: los análisis nuevos forman el precio sobre costos directos
    expect(an.body.configuracion.escenarioPrecio).toBe('DIRECTO');
    expect(an.body.resultado.escenarioPrecio).toBe('DIRECTO');
    const conf = await admin.patch(`/analisis/${ids.anA}/configuracion`, {
      porcentajeAdminInterno: '0',
      porcentajeAdminExterno: '0',
      criterioUtilidad: 'NETO_SOBRE_PRECIO_NETO',
      porcentajeUtilidadDeseada: '20',
      tasaIva: '10',
      tratamientoCredito: 'SIN_CREDITO',
      retencionIvaAplica: false,
      porcentajeRetencionIva: '30',
      baseRetencionIva: 'IVA_DEBITO',
      rentaAplica: false,
      tasaRenta: '10',
      retencionDncpAplica: false,
      porcentajeRetencionDncp: '0.5',
      baseRetencionDncp: 'PRECIO_VENTA_NETO',
      tratamientoDncp: 'RETENCION_RECUPERABLE',
      metodoImprevistos: 'PORCENTAJE',
      porcentajeImprevistos: '3',
      // Este caso verifica la formación INTEGRAL (el precio recupera los indirectos); los análisis nuevos son DIRECTO
      escenarioPrecio: 'INTEGRAL',
    });
    expect(conf.status).toBe(200);
    const a = (await admin.get(`/analisis/${ids.anA}`)).body;
    const x = a.resultado.detalle.resultado;
    expect(x.costos.costoProyecto).toBe('100000000.0000');
    expect(x.costos.gastosIndirectos).toBe('8000000.0000');
    expect(x.costos.costoBase).toBe('108000000.0000');
    expect(x.costos.reservaImprevistos).toBe('3000000.0000'); // la reserva conserva su base: el costo directo
    expect(x.costos.costoAjustado).toBe('111000000.0000');
    // Sin crédito: el IVA de los indirectos (300.000) queda como costo y no se agrega dos veces
    expect(x.costos.ivaIndirectos).toBe('300000.0000');
    expect(x.costos.costoEconomico).toBe('111000000.0000');
    // Formación del precio antes de la utilidad: PVB = 111.000.000 / 0,8 × 1,1
    expect(x.precio.bruto).toBe('152625000.0000');
    expect(x.resumen.desglose.gastosIndirectos).toBe('8000000.0000');
    expect(x.indirectos).toMatchObject({ importe: '8000000.0000', porcentajeSobreCostoDirecto: '8.0000' });
    expect(a.resultado.gastosIndirectos).toBe('8000000');
    // Persistidos: escenario y cascada (PVN 138,75 M − directos 100 M = margen 38,75 M; resultado = 38,75 − 3 − 8 = 27,75 M)
    expect(a.resultado.escenarioPrecio).toBe('INTEGRAL');
    expect(a.resultado.margenContribucion).toBe('38750000');
    expect(a.resultado.resultadoDespuesIndirectos).toBe('27750000');
    expect(a.resultado.detalle.indirectos).toHaveLength(4);
    // El IVA de los indirectos no hace aparecer la planilla como modificada; sin % de administración no se advierte cobertura
    expect(a.costosDesactualizados).toBe(false);
    expect(a.indirectosDesactualizados).toBe(false);
    expect(a.vinculoPlanilla.estado).toBe('VIGENTE');
    expect(x.advertencias.join(' ')).not.toMatch(/administración interna/);
  });

  it('comparación de escenarios: directo 103 M / 0,8 × 1,1 = 141.625.000; integral 152.625.000; diferencia 11.000.000', async () => {
    const c = await admin.get(`/analisis/${ids.anA}/escenarios`);
    expect(c.status).toBe(200);
    expect(c.body.escenarioActual).toBe('INTEGRAL');
    expect(c.body.directo.precioBrutoRequerido).toBe('141625000.0000');
    expect(c.body.integral.precioBrutoRequerido).toBe('152625000.0000');
    expect(c.body.diferenciaPrecioBruto).toBe('11000000.0000');
    // Directo: los 8 M de indirectos (con su IVA no recuperable) reducen la utilidad; integral: utilidad = 20 % del PVN
    expect(c.body.integral.utilidadNeta).toBe('27750000.0000');
    expect(c.body.directo.utilidadNeta).toBe('17750000.0000');
    expect(c.body.directo.tratamientoIndirectos).toBe('INFORMATIVO');
  });

  it('crédito fiscal de indirectos según el criterio del análisis (automático: 300.000)', async () => {
    const conf = (await admin.get(`/analisis/${ids.anA}`)).body.configuracion;
    const r = await admin.post(`/analisis/${ids.anA}/simular`, { configuracion: { ...conf, tratamientoCredito: 'AUTOMATICO' } });
    expect(r.status).toBe(201);
    expect(r.body.resultado.costos.creditoIndirectos).toBe('300000.0000');
    expect(r.body.resultado.costos.costoEconomico).toBe('110700000.0000');
  });

  it('un cambio en la estimación marca el análisis en borrador como desactualizado', async () => {
    const actual = (await indirectos(ids.pA)).gastos.find((x: { id: number }) => x.id === ids.gImpresion);
    const e = await admin.patch(`/indirectos/gastos/${ids.gImpresion}`, { version: actual.version, monto: '3520000' });
    expect(e.status).toBe(200);
    const a = (await admin.get(`/analisis/${ids.anA}`)).body;
    expect(a.indirectosDesactualizados).toBe(true);
    expect(a.vinculoPlanilla.motivos.join(' ')).toMatch(/gastos indirectos/);
  });

  it('caso 7: mismo recurso y misma actividad en dos categorías → advertencia y revisión obligatoria', async () => {
    const r = await admin.post(`/proyectos/${ids.pA}/indirectos`, {
      idConcepto: concepto('LEG-01'),
      descripcion: 'Apoyo técnico al contrato',
      horas: [{ idRecurso: ids.recurso, actividad: 'relevamiento  TECNICO', horas: '4' }],
    });
    expect(r.status).toBe(201);
    const v = await indirectos(ids.pA);
    const pend = v.gastos.filter((x: { revision: { estado: string } }) => x.revision.estado === 'PENDIENTE');
    expect(pend.map((x: { concepto: { codigo: string } }) => x.concepto.codigo).sort()).toEqual(['LEG-01', 'PRE-01']);
    expect(v.advertencias.some((a: { codigo: string }) => a.codigo === 'DUPLICACION_PENDIENTE')).toBe(true);
    // Regla 9.1: el recurso también es un componente de mano de obra… (no está en la planilla: sin esa advertencia)
    expect(pend[0].revision.motivo).toMatch(/categorías distintas/);
    // La aprobación del análisis queda bloqueada hasta revisar
    await admin.post(`/planillas/${ids.plA}/enviar-revision`).expect(201);
    await admin.post(`/planillas/${ids.plA}/aprobar`).expect(201);
    const ap = await admin.post(`/analisis/${ids.anA}/aprobar`);
    expect(ap.status).toBe(422);
    expect(ap.body.codigo).toBe('DUPLICACION_PENDIENTE');
    // La confirmación de la estimación también
    expect((await admin.post(`/proyectos/${ids.pA}/indirectos/confirmar-estimacion`)).body.codigo).toBe('DUPLICACION_PENDIENTE');
    for (const x of pend) {
      const rv = await admin.post(`/indirectos/gastos/${x.id}/revision`, { comentario: 'Actividades distintas: relevamiento de sitio vs. apoyo al contrato' });
      expect(rv.status).toBe(201);
      expect(rv.body.revision).toMatchObject({ estado: 'REVISADA' });
    }
    const ok = await admin.post(`/analisis/${ids.anA}/aprobar`);
    expect(ok.status).toBe(201);
    // El análisis aprobado conserva el snapshot de los indirectos que usó
    ids.indAprobado = Number(ok.body.resultado.gastosIndirectos);
  });

  it('regla 9.1: un recurso vinculado a un componente de mano de obra de la planilla exige revisión', async () => {
    const b = await proyectoConPlanilla('Proyecto C — mano de obra');
    const it = (await admin.get(`/planillas/${b.idPlanilla}`)).body.items[0].id;
    const distAlt = (await admin.post(`/componentes/${ids.servicioMo}/alternativas`, { idDistribuidor: (await admin.get('/maestros/distribuidores')).body.datos?.[0]?.id ?? (await admin.get('/maestros/distribuidores')).body[0].id, modalidad: 'DISTRIBUIDOR_LOCAL', moneda: 'PYG', precioBrutoOrigen: '50000', ivaPrecio: { condicion: 'NO_GRAVADO', tasa: '0', modo: 'INCLUIDO' } })).body.id;
    expect((await admin.post(`/items/${it}/componentes`, { idComponente: ids.servicioMo, idAlternativa: distAlt, cantidad: '30' })).status).toBe(201);
    const r = await admin.post(`/proyectos/${b.idProyecto}/indirectos`, { idConcepto: concepto('PRE-03'), descripcion: 'Diseño', horas: [{ idRecurso: ids.recurso, actividad: 'Diseño de solución', horas: '10' }] });
    expect(r.body.gasto.revision.estado).toBe('PENDIENTE');
    expect(r.body.gasto.revision.motivo).toMatch(/también es costo directo/);
  });
});

describe('§11 permisos por área y dato sensible', () => {
  it('Legal registra gastos legales pero no de preventa; sin permiso de costo laboral no ve el costo por hora', async () => {
    const legal = await usuario('legal@indirectos.local');
    await admin.post(`/proyectos/${ids.pA}/miembros`, { idUsuario: legal.id, idRol: await rol('LEGAL') }).expect(201);
    const ok = await legal.c.post(`/proyectos/${ids.pA}/indirectos`, { idConcepto: concepto('LEG-05'), descripcion: 'Certificación de firmas', monto: '150000', condicionTributaria: 'IVA_INCLUIDO', tasaIva: '10' });
    expect(ok.status).toBe(201);
    const no = await legal.c.post(`/proyectos/${ids.pA}/indirectos`, { idConcepto: concepto('PRE-02'), descripcion: 'x', horas: [{ idRecurso: ids.recurso, actividad: 'x', horas: '1' }] });
    expect(no.status).toBe(403);
    const v = await indirectos(ids.pA, legal.c);
    expect(v.permisos).toMatchObject({ verCostoLaboral: false, areas: ['LEGAL'] });
    expect(v.gastos.find((x: { metodo: string }) => x.metodo === 'HORAS').horas[0].costoHoraEstimado).toBeNull();
    // Los recursos se listan sin importes
    const rec = (await legal.c.get('/indirectos/recursos')).body[0];
    expect(rec).toMatchObject({ tieneCostoVigente: true, costoVigente: null, historialCostos: null });
    // No configura ni aprueba políticas, ni registra costos laborales
    expect((await legal.c.post(`/indirectos/recursos/${ids.recurso}/costos`, { vigenteDesde: '2027-01-01', costoLaboralMensual: '1', horasProductivas: '160' })).status).toBe(403);
    expect((await legal.c.post('/indirectos/politicas', {})).status).toBe(403);
  });

  it('un usuario sin rol en el proyecto no ve sus indirectos', async () => {
    const otro = await usuario('ajeno@indirectos.local');
    expect((await otro.c.get(`/proyectos/${ids.pA}/indirectos`)).status).toBe(403);
  });
});

describe('§6 etapa real, casos 5 y 6, no previstos, comprobantes y cierre', () => {
  let g: { id: number; version: number }[];
  it('la etapa real solo se habilita con el proyecto en ejecución o cerrado', async () => {
    const b = await proyectoConPlanilla('Proyecto B — ejecución');
    ids.pB = b.idProyecto;
    g = await gastosBase(ids.pB);
    const r = await admin.post(`/indirectos/gastos/${g[1].id}/real`, { version: g[1].version, fecha: '2026-12-20', monto: '1500000' });
    expect(r.status).toBe(422);
    expect(r.body.codigo).toBe('ETAPA_REAL_NO_HABILITADA');
    expect((await admin.patch(`/proyectos/${ids.pB}`, { estado: 'EN_EJECUCION' })).status).toBe(200);
  });

  it('confirmar la estimación congela el estimado (no se sobrescribe: servicio y trigger)', async () => {
    const c = await admin.post(`/proyectos/${ids.pB}/indirectos/confirmar-estimacion`);
    expect(c.status).toBe(201);
    expect(c.body.confirmados).toBe(3);
    const v = await indirectos(ids.pB);
    g = v.gastos;
    const e = await admin.patch(`/indirectos/gastos/${g[1].id}`, { version: g[1].version, monto: '999' });
    expect(e.status).toBe(422);
    expect(e.body.codigo).toBe('ESTIMACION_CONFIRMADA');
    await expect(prisma.$executeRawUnsafe(`UPDATE gasto_indirecto SET est_importe = 1 WHERE id_gasto = ${g[1].id}`)).rejects.toThrow(/no se sobrescribe/);
    await expect(prisma.$executeRawUnsafe(`DELETE FROM gasto_indirecto WHERE id_gasto = ${g[1].id}`)).rejects.toThrow(/no se eliminan/);
    expect(v.gastos.every((x: { auditoria: { confirmadoPor: unknown } }) => x.auditoria.confirmadoPor)).toBe(true);
  });

  it('caso 5: estimado 4.700.000, real 5.200.000 → desviación 500.000 (10,64 %)', async () => {
    const horas = await admin.post(`/indirectos/gastos/${g[0].id}/real`, {
      version: g[0].version,
      fecha: '2026-12-20',
      horas: [{ idLinea: (g[0] as unknown as { horas: { id: number }[] }).horas[0].id, horas: '34' }],
      usarCostoVigente: false,
    });
    expect(horas.status).toBe(201);
    expect(horas.body.real.importe).toBe('1700000');
    expect(horas.body.estimado.importe).toBe('1500000'); // el estimado se conserva
    expect(horas.body.horas[0]).toMatchObject({ horasEstimadas: '30', horasReales: '34', costoHoraEstimado: '50000', costoHoraReal: '50000' });
    const legal = await admin.post(`/indirectos/gastos/${g[1].id}/real`, { version: g[1].version, fecha: '2026-12-21', monto: '1500000', justificacion: 'Se agregó una segunda revisión del contrato' });
    expect(legal.status).toBe(201);
    expect(legal.body.desviacion).toEqual({ absoluta: '300000.0000', porcentaje: '25.00', clasificacion: 'CON_DESVIACION' });
    expect((await admin.post(`/indirectos/gastos/${g[2].id}/real`, { version: g[2].version, fecha: '2026-12-22', monto: '2000000' })).status).toBe(201);
    const c = (await admin.get(`/proyectos/${ids.pB}/indirectos/comparacion`)).body;
    expect(c.totales.estimado).toBe('4700000.0000');
    expect(c.totales.real).toBe('5200000.0000');
    expect(c.totales.desviacion).toEqual({ absoluta: '500000.0000', porcentaje: '10.64', clasificacion: 'CON_DESVIACION' });
    expect(c.indicadores.categoriaMayorDesviacion.area).toBe('LEGAL');
    expect(c.indicadores.recursosMayorConsumo[0]).toEqual({ recurso: 'Ingeniero de preventa', horasEstimadas: '30.00', horasReales: '34.00' });
  });

  it('caso 6: estimado 1.000.000 y real 0 → no ejecutado, −100 %', async () => {
    const n = await admin.post(`/proyectos/${ids.pB}/indirectos`, { idConcepto: concepto('LEG-06'), descripcion: 'Certificación de documentos', monto: '1000000', condicionTributaria: 'SIN_COMPROBANTE' });
    expect(n.status).toBe(201);
    const r = await admin.post(`/indirectos/gastos/${n.body.gasto.id}/no-ejecutado`, { version: n.body.gasto.version, justificacion: 'La entidad no exigió la certificación' });
    expect(r.status).toBe(201);
    expect(r.body.estado).toBe('NO_EJECUTADO');
    expect(r.body.desviacion).toEqual({ absoluta: '-1000000.0000', porcentaje: '-100.00', clasificacion: 'NO_EJECUTADO' });
    const c = (await admin.get(`/proyectos/${ids.pB}/indirectos/comparacion`)).body;
    expect(c.indicadores.noEjecutados.map((x: { descripcion: string }) => x.descripcion)).toEqual(['Certificación de documentos']);
  });

  it('gasto no previsto: estimado 0, variación no aplicable y justificación obligatoria', async () => {
    const sinJ = await admin.post(`/proyectos/${ids.pB}/indirectos/no-previstos`, { idConcepto: concepto('LEG-05'), descripcion: 'Escribanía', monto: '330000', fecha: '2026-12-23' });
    expect(sinJ.status).toBe(400);
    const r = await admin.post(`/proyectos/${ids.pB}/indirectos/no-previstos`, {
      idConcepto: concepto('LEG-05'),
      descripcion: 'Escribanía',
      monto: '330000',
      condicionTributaria: 'IVA_INCLUIDO',
      tasaIva: '10',
      fecha: '2026-12-23',
      justificacion: 'La entidad exigió poder notarial',
    });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ origen: 'NO_PREVISTO', estado: 'EJECUTADO' });
    expect(r.body.real).toMatchObject({ importe: '330000', iva: '30000' });
    expect(r.body.desviacion).toEqual({ absoluta: '330000.0000', porcentaje: null, clasificacion: 'NO_PREVISTO' });
    ids.gNoPrevisto = r.body.id;
  });

  it('comprobantes: PDF o imagen ≤ 10 MB en la base, con firma verificada; se descarga igual', async () => {
    const ok = await admin.agent.post(`/api/indirectos/gastos/${ids.gNoPrevisto}/documentos`).set('x-requested-with', 'erp-web').field('etapa', 'REAL').field('tipo', 'Factura').field('numero', '001-001-0000123').attach('archivo', PDF, { filename: 'factura.pdf', contentType: 'application/pdf' });
    expect(ok.status).toBe(201);
    expect(ok.body.sha256).toHaveLength(64);
    const falso = await admin.agent.post(`/api/indirectos/gastos/${ids.gNoPrevisto}/documentos`).set('x-requested-with', 'erp-web').field('etapa', 'REAL').field('tipo', 'Factura').attach('archivo', Buffer.from('MZ ejecutable'), { filename: 'x.pdf', contentType: 'application/pdf' });
    expect(falso.status).toBe(422);
    const d = await admin.agent.get(`/api/indirectos/documentos/${ok.body.id}`).buffer(true).parse((res, cb) => {
      const partes: Buffer[] = [];
      res.on('data', (x: Buffer) => partes.push(x));
      res.on('end', () => cb(null, Buffer.concat(partes)));
    });
    expect(d.status).toBe(200);
    expect(Buffer.compare(d.body as Buffer, PDF)).toBe(0);
  });

  it('cierre: exige real o no ejecutado en todos; congela la comparación y bloquea cambios; reapertura auditada', async () => {
    const pend = await admin.post(`/proyectos/${ids.pB}/indirectos`, { idConcepto: concepto('ADM-09'), descripcion: 'Pendiente', monto: '1000', condicionTributaria: 'SIN_COMPROBANTE' });
    const bloqueado = await admin.post(`/proyectos/${ids.pB}/indirectos/cerrar`);
    expect(bloqueado.status).toBe(422);
    expect(bloqueado.body.codigo).toBe('GASTOS_SIN_REAL');
    await admin.post(`/indirectos/gastos/${pend.body.gasto.id}/cancelar`, { motivo: 'Cargado por error' }).expect(201);
    const c = await admin.post(`/proyectos/${ids.pB}/indirectos/cerrar`);
    expect(c.status).toBe(201);
    expect(c.body.comparacion.totales.real).toBe('5530000.0000');
    const comp = (await admin.get(`/proyectos/${ids.pB}/indirectos/comparacion`)).body;
    expect(comp.congelado).toBe(true);
    // Regla 9: cerrado, nada cambia (servicio y trigger)
    const nuevo = await admin.post(`/proyectos/${ids.pB}/indirectos`, { idConcepto: concepto('ADM-09'), descripcion: 'x', monto: '1', condicionTributaria: 'SIN_COMPROBANTE' });
    expect(nuevo.body.codigo).toBe('INDIRECTOS_CERRADOS');
    await expect(prisma.$executeRawUnsafe(`UPDATE gasto_indirecto SET observaciones = 'x' WHERE id_gasto = ${g[1].id}`)).rejects.toThrow(/están cerrados/);
    // Reapertura con motivo, auditada con los totales congelados
    expect((await admin.post(`/proyectos/${ids.pB}/indirectos/reabrir`, {})).status).toBe(400);
    expect((await admin.post(`/proyectos/${ids.pB}/indirectos/reabrir`, { motivo: 'Llegó una factura tardía' })).status).toBe(201);
    const aud = await prisma.auditoria.findFirst({ where: { entidad: 'INDIRECTOS_CIERRE', accion: 'REABRIR' } });
    expect((aud!.valorAnterior as { totales: unknown }).totales).toBeTruthy();
  });

  it('un nuevo costo laboral no altera las estimaciones históricas (snapshot del costo por hora)', async () => {
    const c = await admin.post(`/indirectos/recursos/${ids.recurso}/costos`, { vigenteDesde: '2026-12-01', costoLaboralMensual: '9600000', horasProductivas: '160' });
    expect(c.status).toBe(201);
    expect(c.body.costoHora).toBe('60000');
    const v = await indirectos(ids.pA);
    expect(v.gastos.find((x: { concepto: { codigo: string } }) => x.concepto.codigo === 'PRE-01').estimado.importe).toBe('1500000');
    await expect(prisma.$executeRawUnsafe(`UPDATE recurso_costo SET costo_laboral_mensual = 1 WHERE id_recurso = ${ids.recurso}`)).rejects.toThrow(/no se modifica/);
    // El análisis aprobado conserva su snapshot aunque cambien los indirectos
    expect(Number((await admin.get(`/analisis/${ids.anA}`)).body.resultado.gastosIndirectos)).toBe(ids.indAprobado);
  });
});

describe('§8 consolidado por categoría, departamento, tipo de proyecto y período', () => {
  it('suma en guaraníes los gastos de todos los proyectos visibles', async () => {
    const r = await admin.get('/indirectos/consolidado');
    expect(r.status).toBe(200);
    const legal = r.body.porCategoria.find((x: { clave: string }) => x.clave === 'Gastos legales');
    expect(legal).toBeTruthy();
    expect(r.body.porPeriodo.length).toBeGreaterThan(0);
    expect(r.body.porTipoProyecto.map((x: { clave: string }) => x.clave)).toContain('Sin venta');
    const filtrado = await admin.get(`/indirectos/consolidado?idCategoria=${(await admin.get('/indirectos/catalogo')).body.find((c: { codigo: string }) => c.codigo === 'EST').id}`);
    expect(filtrado.body.porCategoria.map((x: { clave: string }) => x.clave)).toEqual(['Estructura y soporte corporativo']);
  });
});
