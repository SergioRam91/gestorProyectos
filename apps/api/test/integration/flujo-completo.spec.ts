/**
 * Prueba de integración de la API contra PostgreSQL real: recorre los criterios de aceptación
 * (autenticación con MFA, core, catálogo, costeo, versionado, exportación, permisos, trazabilidad).
 * Los pasos son secuenciales y comparten estado.
 */
import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { limpiarDatosNegocio, prepararBd } from '../helpers/db';
import { Cliente, cliente, crearApp, ingresar, totp } from '../helpers/app';

const prisma = new PrismaClient();
let app: INestApplication;
let admin: Cliente;
let adminSecreto: string;
let adminCodigos: string[];
const ids: Record<string, number> = {};
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL!;
const ADMIN_PASS = process.env.SEED_ADMIN_PASSWORD!;
const PASS_TEMP = 'Temporal-Segura-2026';
const PASS_NUEVA = 'Definitiva-Segura-2026';

beforeAll(async () => {
  prepararBd();
  await limpiarDatosNegocio(prisma);
  app = await crearApp();
  admin = cliente(app);
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('1. Autenticación con doble factor', () => {
  it('rechaza contraseña incorrecta sin revelar si el usuario existe', async () => {
    const a = await admin.post('/auth/login', { email: ADMIN_EMAIL, password: 'incorrecta' });
    const b = await admin.post('/auth/login', { email: 'nadie@x.com', password: 'incorrecta' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.message).toBe(b.body.message);
  });

  it('exige la cabecera anti-CSRF en solicitudes con cookie', async () => {
    const r = await admin.agent.post('/api/auth/login').send({ email: ADMIN_EMAIL, password: ADMIN_PASS });
    expect(r.status).toBe(403);
    expect(r.body.codigo).toBe('CSRF');
  });

  it('el primer ingreso obliga a enrolar TOTP (QR) y entrega códigos de recuperación', async () => {
    const r = await ingresar(admin, ADMIN_EMAIL, ADMIN_PASS);
    adminSecreto = r.secreto;
    adminCodigos = r.codigos;
    expect(adminCodigos).toHaveLength(10);
    const me = await admin.get('/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.mfaHabilitado).toBe(true);
    expect(me.body.permisos).toContain('costeo.planilla.aprobar');
    // El secreto se guarda cifrado, nunca en texto plano
    const u = await prisma.usuario.findUniqueOrThrow({ where: { email: ADMIN_EMAIL } });
    expect(u.mfaSecretCifrado).toMatch(/^v1:/);
    expect(u.mfaSecretCifrado).not.toContain(adminSecreto);
    const cr = await prisma.codigoRecuperacion.findMany({ where: { idUsuario: u.id } });
    expect(cr.every((c) => c.codigoHash.startsWith('$argon2id$'))).toBe(true);
  });

  it('rechaza reutilizar un código TOTP ya usado y acepta un código de recuperación una sola vez', async () => {
    const c2 = cliente(app);
    const login = await c2.post('/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASS });
    expect(login.body.paso).toBe('MFA_VERIFICAR');
    const replay = await c2.post('/auth/mfa/verificar', { token: login.body.token, codigo: totp(adminSecreto, 0) });
    expect(replay.status).toBe(401);
    const rec = await c2.post('/auth/mfa/verificar', { token: login.body.token, codigoRecuperacion: adminCodigos[0] });
    expect(rec.status).toBe(200);
    expect(rec.body.codigosRecuperacionRestantes).toBe(9);
    const otra = cliente(app);
    const l2 = await otra.post('/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASS });
    const reuso = await otra.post('/auth/mfa/verificar', { token: l2.body.token, codigoRecuperacion: adminCodigos[0] });
    expect(reuso.status).toBe(401);
    // Cerrar sesión revoca la sesión
    expect((await c2.post('/auth/logout')).status).toBe(200);
    expect((await c2.get('/auth/me')).status).toBe(401);
  });

  it('registra los intentos de autenticación', async () => {
    const n = await prisma.intentoAutenticacion.count({ where: { emailIntento: ADMIN_EMAIL, exito: false } });
    expect(n).toBeGreaterThanOrEqual(3);
  });
});

describe('2. Core: empresas, ventas y proyectos', () => {
  it('crea una empresa y valida RUC duplicado', async () => {
    const r = await admin.post('/empresas', { razonSocial: 'Hospital Central SA', nombreComercial: 'HCSA', ruc: '80012345-6', correo: 'compras@hcsa.com.py' });
    expect(r.status).toBe(201);
    ids.empresa = r.body.id;
    const dup = await admin.post('/empresas', { razonSocial: 'Otra', ruc: '80012345-6' });
    expect(dup.status).toBe(409);
    const inval = await admin.post('/empresas', { razonSocial: '', ruc: 'abc' });
    expect(inval.status).toBe(400);
    expect(inval.body.detalles.map((d: { campo: string }) => d.campo)).toEqual(expect.arrayContaining(['razonSocial', 'ruc']));
  });

  it('crea una licitación (exige entidad) y una venta privada (sin entidad)', async () => {
    const tipos = (await admin.get('/tipos-venta')).body as { id: number; codigo: string }[];
    const lic = tipos.find((t) => t.codigo === 'LICITACION')!.id;
    const priv = tipos.find((t) => t.codigo === 'VENTA_PRIVADA')!.id;
    const ents = (await admin.get('/entidades-licitantes')).body as { id: number; nombre: string }[];
    expect(ents).toHaveLength(8);
    const sinEntidad = await admin.post('/ventas', { idTipoVenta: lic, nombreProceso: 'LPN 12/2026' });
    expect(sinEntidad.status).toBe(422);
    const v = await admin.post('/ventas', {
      idTipoVenta: lic,
      idEntidad: ents.find((e) => e.nombre === 'DNCP')!.id,
      numeroReferencia: 'ID 451234',
      nombreProceso: 'LPN 12/2026 — Red de datos y videovigilancia',
      fechaCierre: '2027-02-15',
      montoReferencial: '75000000',
      monedaMonto: 'PYG',
    });
    expect(v.status).toBe(201);
    ids.venta = v.body.id;
    const p = await admin.post('/ventas', { idTipoVenta: priv, nombreProceso: 'Cotización directa' });
    expect(p.status).toBe(201);
  });

  it('crea un proyecto asociado a la venta y otro sin venta, con código autogenerado', async () => {
    const a = await admin.post('/proyectos', { idEmpresa: ids.empresa, idVenta: ids.venta, nombre: 'Red y CCTV Hospital Central', prioridad: 'ALTA', estado: 'PREVENTA' });
    expect(a.status).toBe(201);
    expect(a.body.codigoProyecto).toMatch(/^PRY-\d{4}-0001$/);
    ids.proyectoA = a.body.id;
    const b = await admin.post('/proyectos', { idEmpresa: ids.empresa, nombre: 'Data center — análisis preliminar' });
    expect(b.status).toBe(201);
    expect(b.body.idVenta).toBeNull();
    ids.proyectoB = b.body.id;
    const inexistente = await admin.post('/proyectos', { idEmpresa: 99999, nombre: 'x' });
    expect(inexistente.status).toBe(422);
  });

  it('asigna usuarios con distintos roles por proyecto', async () => {
    const roles = (await admin.get('/roles')).body as { id: number; codigo: string }[];
    ids.rolPreventa = roles.find((r) => r.codigo === 'INGENIERO_PREVENTA')!.id;
    ids.rolAsesor = roles.find((r) => r.codigo === 'ASESOR_COMERCIAL')!.id;
    ids.rolCoord = roles.find((r) => r.codigo === 'COORDINADOR_PROYECTO')!.id;
    const ing = await admin.post('/usuarios', { nombre: 'Inés', apellido: 'Ingeniera', email: 'ines@erp.local', passwordTemporal: PASS_TEMP, rolesGlobales: [] });
    expect(ing.status).toBe(201);
    expect(ing.body).not.toHaveProperty('passwordHash');
    ids.ingeniera = ing.body.id;
    const ase = await admin.post('/usuarios', { nombre: 'Andrés', apellido: 'Asesor', email: 'andres@erp.local', passwordTemporal: PASS_TEMP, rolesGlobales: [ids.rolAsesor] });
    ids.asesor = ase.body.id;
    expect((await admin.post(`/proyectos/${ids.proyectoA}/miembros`, { idUsuario: ids.ingeniera, idRol: ids.rolPreventa })).status).toBe(201);
    expect((await admin.post(`/proyectos/${ids.proyectoB}/miembros`, { idUsuario: ids.ingeniera, idRol: ids.rolCoord })).status).toBe(201);
    const ficha = await admin.get(`/proyectos/${ids.proyectoA}`);
    expect(ficha.body.miembros).toHaveLength(1);
    expect(ficha.body.venta.entidad.nombre).toBe('DNCP');
  });
});

describe('3. Catálogo maestro', () => {
  it('registra tipo de cambio, marcas, distribuidores y componentes (bienes y servicios)', async () => {
    expect((await admin.post('/tipos-cambio', { fecha: '2026-12-01', valor: '7500', fuente: 'BCP' })).status).toBe(201);
    const unidades = (await admin.get('/maestros/unidades')).body as { id: number; abreviatura: string }[];
    const u = (a: string) => unidades.find((x) => x.abreviatura === a)!.id;
    const marca = await admin.post('/maestros/marcas', { nombre: 'Fortinet' });
    const dist = await admin.post('/maestros/distribuidores', { razonSocial: 'Distribuidora Tech SA', ruc: '80099999-1' });
    const dist2 = await admin.post('/maestros/distribuidores', { razonSocial: 'Mayorista Redes SRL' });
    ids.dist = dist.body.id;
    ids.dist2 = dist2.body.id;
    const crear = async (cod: string, body: object) => {
      const r = await admin.post('/componentes', { codigoComponente: cod, ...body });
      expect(r.status).toBe(201);
      ids[cod] = r.body.id;
    };
    await crear('FG-50G', { descripcion: 'Firewall FortiGate 50G', tipoComponente: 'BIEN', costoUnitarioReferencia: '650', idUnidadMedida: u('u'), idMarca: marca.body.id, modelo: 'FG-50G', idDistribuidor: ids.dist });
    await crear('FC-50G-3Y', { descripcion: 'FortiCare Premium 3 años para FG-50G', tipoComponente: 'BIEN', costoUnitarioReferencia: '310.5', idUnidadMedida: u('lic'), idMarca: marca.body.id });
    await crear('HH-ING', { descripcion: 'Hora de ingeniero', tipoComponente: 'SERVICIO', modoCosto: 'DIRECTO', costoUnitarioReferencia: '180000', monedaReferencia: 'PYG', idUnidadMedida: u('h') });
    await crear('HH-TEC', { descripcion: 'Hora de técnico', tipoComponente: 'SERVICIO', modoCosto: 'DIRECTO', costoUnitarioReferencia: '90000', monedaReferencia: 'PYG', idUnidadMedida: u('h') });
    await crear('VIAT', { descripcion: 'Viáticos por día', tipoComponente: 'SERVICIO', modoCosto: 'DIRECTO', costoUnitarioReferencia: '40', idUnidadMedida: u('día') });
    await crear('SRV-INST', { descripcion: 'Instalación y configuración de firewall', tipoComponente: 'SERVICIO', modoCosto: 'POR_RECURSOS', idUnidadMedida: u('gl') });
    const dup = await admin.post('/componentes', { codigoComponente: 'fg-50g', descripcion: 'x', tipoComponente: 'BIEN', idUnidadMedida: u('u') });
    expect(dup.status).toBe(409);
  });

  it('registra precios por distribuidor con historial', async () => {
    expect((await admin.put(`/componentes/${ids['FG-50G']}/precios`, { idDistribuidor: ids.dist, costoAdquisicion: '620', moneda: 'USD' })).status).toBe(200);
    expect((await admin.put(`/componentes/${ids['FG-50G']}/precios`, { idDistribuidor: ids.dist2, costoAdquisicion: '635', moneda: 'USD' })).status).toBe(200);
    const c = await admin.get(`/componentes/${ids['FG-50G']}`);
    expect(c.body.precios).toHaveLength(2);
    const h = await admin.get(`/componentes/${ids['FG-50G']}/historial-precios`);
    expect(h.body).toHaveLength(3); // referencia + 2 distribuidores
  });

  it('calcula el costo de un servicio con recursos del catálogo de recursos (PYG → USD)', async () => {
    // Catálogo de recursos (§2): humanos con costo laboral ÷ horas productivas; operativos con costo unitario
    const rec = async (body: object, costo: object) => {
      const r = await admin.post('/recursos', body);
      expect(r.status).toBe(201);
      expect((await admin.post(`/recursos/${r.body.id}/costos`, { vigenteDesde: '2026-01-01', ...costo })).status).toBe(201);
      return r.body.id as number;
    };
    ids.recIng = await rec({ tipo: 'HUMANO', nombre: 'Ingeniero de proyectos' }, { moneda: 'PYG', costoLaboralMensual: '28800000', horasProductivas: '160' });
    ids.recTec = await rec({ tipo: 'HUMANO', nombre: 'Técnico instalador' }, { moneda: 'PYG', costoLaboralMensual: '14400000', horasProductivas: '160' });
    ids.recViat = await rec({ tipo: 'OPERATIVO', nombre: 'Viáticos por día', idUnidadMedida: (await admin.get('/maestros/unidades')).body.find((x: { abreviatura: string }) => x.abreviatura === 'día').id }, { moneda: 'USD', costoUnitario: '40' });
    const r = await admin.put(`/componentes/${ids['SRV-INST']}/recursos`, {
      recursos: [
        { idRecurso: ids.recIng, cantidad: '8' },
        { idRecurso: ids.recTec, cantidad: '16' },
        { idRecurso: ids.recViat, cantidad: '1' },
      ],
    });
    expect(r.status).toBe(200);
    expect(r.body.costoUnitarioReferencia).toBe('424'); // 8×24 + 16×12 + 40 (180.000 y 90.000 Gs/h a 7.500)
    // Los componentes del catálogo maestro ya no se agregan como recursos (ni servicios dentro de servicios)
    const comp = await admin.put(`/componentes/${ids['SRV-INST']}/recursos`, { recursos: [{ idComponente: ids['HH-ING'], cantidad: '1' }] });
    expect(comp.status).toBe(422);
    expect(comp.body.codigo).toBe('RECURSO_NO_CATALOGO');
    const sinId = await admin.put(`/componentes/${ids['SRV-INST']}/recursos`, { recursos: [{ cantidad: '1' }] });
    expect(sinId.status).toBe(400);
  });

  it('busca y filtra el catálogo con paginación', async () => {
    const r = await admin.get('/componentes?q=forti&tipo=BIEN&page=1&pageSize=1');
    expect(r.body.total).toBe(2);
    expect(r.body.datos).toHaveLength(1);
    expect(r.body.paginas).toBe(2);
    const porDist = await admin.get(`/componentes?idDistribuidor=${ids.dist2}`);
    expect(porDist.body.datos.map((c: { codigoComponente: string }) => c.codigoComponente)).toEqual(['FG-50G']);
  });

  it('exporta e importa el catálogo (Excel)', async () => {
    const exp = await admin.get('/componentes/exportar?formato=xlsx').buffer(true).parse((res, cb) => {
      const d: Buffer[] = [];
      res.on('data', (c: Buffer) => d.push(c));
      res.on('end', () => cb(null, Buffer.concat(d)));
    });
    expect(exp.status).toBe(200);
    expect((exp.body as Buffer).subarray(0, 2).toString()).toBe('PK');
    const csv = 'codigo,descripcion,tipo,costo_referencia,moneda,unidad,marca\nSW-24P,Switch 24 puertos PoE,BIEN,480,USD,u,Ubiquiti\nBAD,,BIEN,1,USD,zz,\n';
    const prev = await admin.agent.post('/api/componentes/importar?crearFaltantes=true').set('x-requested-with', 'erp-web').attach('archivo', Buffer.from(csv), 'c.csv');
    expect(prev.status).toBe(201);
    expect(prev.body.resumen).toMatchObject({ total: 2, crear: 1, errores: 1, marcasNuevas: ['Ubiquiti'] });
    const conf = await admin.agent.post('/api/componentes/importar?confirmar=true&crearFaltantes=true').set('x-requested-with', 'erp-web').attach('archivo', Buffer.from(csv), 'c.csv');
    expect(conf.status).toBe(422); // con errores no se confirma nada
    expect(await prisma.componente.count({ where: { codigoComponente: 'SW-24P' } })).toBe(0);
    const ok = csv.split('\n').slice(0, 2).join('\n');
    const conf2 = await admin.agent.post('/api/componentes/importar?confirmar=true&crearFaltantes=true').set('x-requested-with', 'erp-web').attach('archivo', Buffer.from(ok), 'c.csv');
    expect(conf2.status).toBe(201);
    expect(await prisma.componente.count({ where: { codigoComponente: 'SW-24P' } })).toBe(1);
  });
});

describe('4. Costeo', () => {
  let planilla: Record<string, unknown> & { id: number; items: { id: number; componentes: { id: number; idComponente: number; recursos: { id: number }[] }[] }[] };

  it('crea una planilla para el proyecto con el tipo de cambio vigente', async () => {
    const r = await admin.post(`/proyectos/${ids.proyectoA}/planillas`, { nombre: 'Solución de seguridad perimetral' });
    expect(r.status).toBe(201);
    expect(r.body.codigoPlanilla).toBe('PC-001');
    expect(r.body.version).toBe(1);
    expect(r.body.tipoCambio).toBe('7500');
    ids.planilla = r.body.id;
  });

  it('agrega ítems con uno y con varios componentes y un servicio con recursos', async () => {
    const i1 = await admin.post(`/planillas/${ids.planilla}/items`, { descripcion: 'Firewall perimetral sede central' });
    const item1 = i1.body.items[0];
    expect(item1.codigoItem).toBe('001');
    // Sin distribuidor explícito: usa el precio del distribuidor preferido (620)
    let r = await admin.post(`/items/${item1.id}/componentes`, { idComponente: ids['FG-50G'], cantidad: '1' });
    expect(r.status).toBe(201);

    const i2 = await admin.post(`/planillas/${ids.planilla}/items`, { descripcion: 'FortiGate 50G + FortiCare 3 años' });
    const item2 = i2.body.items[1];
    expect(item2.codigoItem).toBe('002');
    r = await admin.post(`/items/${item2.id}/componentes`, { idComponente: ids['FG-50G'], idDistribuidor: ids.dist, cantidad: '2', registroOportunidad: true, numeroRegistro: 'DR-2026-0042' });
    r = await admin.post(`/items/${item2.id}/componentes`, { idComponente: ids['FC-50G-3Y'], cantidad: '2' });

    const i3 = await admin.post(`/planillas/${ids.planilla}/items`, { descripcion: 'Instalación y configuración' });
    r = await admin.post(`/items/${i3.body.items[2].id}/componentes`, { idComponente: ids['SRV-INST'], cantidad: '1' });
    expect(r.status).toBe(201);
    planilla = r.body;

    const [a, b, c] = r.body.items;
    expect(a.costoTotal).toBe('620');
    expect(b.costoTotal).toBe('1861'); // 2×620 + 2×310.5
    expect(b.registroOportunidad).toBe('PARCIAL');
    expect(c.costoTotal).toBe('424');
    expect(c.componentes[0].recursos).toHaveLength(3);
    expect(c.componentes[0].distribuidorSnapshot).toBeNull();
    expect(b.componentes[0]).toMatchObject({ marcaSnapshot: 'Fortinet', modeloSnapshot: 'FG-50G', distribuidorSnapshot: 'Distribuidora Tech SA', costoUnitarioSnapshot: '620' });
    expect(r.body.costoComponentes).toBe('2905');
    expect(r.body.costoBienes).toBe('2481.0000');
    expect(r.body.costoServicios).toBe('424.0000');
  });

  it('permite elegir explícitamente el costo de referencia aunque el preferido tenga precio', async () => {
    const otra = await admin.post(`/proyectos/${ids.proyectoB}/planillas`, { nombre: 'Prueba costo de referencia', tipoCambio: '7500' });
    const it = await admin.post(`/planillas/${otra.body.id}/items`, { descripcion: 'x' });
    const idItem = it.body.items[0].id;
    const ref = await admin.post(`/items/${idItem}/componentes`, { idComponente: ids['FG-50G'], usarCostoReferencia: true });
    // Con el costo de referencia la línea no se atribuye a ningún distribuidor (evita restaurar con un precio ajeno, DEF-016)
    expect(ref.body.items[0].componentes[0]).toMatchObject({ costoUnitarioSnapshot: '650', distribuidorSnapshot: null, idDistribuidor: null });
    const ambos = await admin.post(`/items/${idItem}/componentes`, { idComponente: ids['FC-50G-3Y'], usarCostoReferencia: true, idDistribuidor: ids.dist });
    expect(ambos.status).toBe(422);
    await admin.post(`/planillas/${otra.body.id}/anular`, { motivo: 'Planilla de prueba' }).expect(201);
  });

  it('rechaza un distribuidor sin precio y cantidades inválidas', async () => {
    const item = planilla.items[0];
    const r = await admin.post(`/items/${item.id}/componentes`, { idComponente: ids['FC-50G-3Y'], idDistribuidor: ids.dist2, cantidad: '1' });
    expect(r.status).toBe(422);
    expect((await admin.post(`/items/${item.id}/componentes`, { idComponente: ids['FC-50G-3Y'], cantidad: '0' })).status).toBe(400);
  });

  it('la planilla es solo costo de ejecución: no admite costos administrativos ni pólizas (van al análisis financiero)', async () => {
    const r = await admin.post(`/planillas/${ids.planilla}/costos-admin`, { categoria: 'GESTION', descripcion: 'Póliza', tipoCalculo: 'IMPORTE_FIJO', importe: '10' });
    expect(r.status).toBe(422);
    expect(r.body.codigo).toBe('COSTOS_ADMIN_REEMPLAZADOS');
    const p = await admin.get(`/planillas/${ids.planilla}`);
    expect(p.body).toMatchObject({ modeloCalculo: 'EJECUCION_V2', costoTotal: '2905', costoEjecucion: '2905', costoGestiones: '0', costoAdministrativoExterno: '0', costoAdministrativoInterno: '0' });
    // Costos con IVA incluido (10 %), acreditabilidad no configurada: crédito 0, costo económico = costo
    const n = p.body.items.flatMap((i: { componentes: unknown[] }) => i.componentes).length;
    expect(Number(p.body.ivaIncluido)).toBeGreaterThan(0);
    expect(Number(p.body.baseImponible) + Number(p.body.ivaIncluido)).toBeCloseTo(2905, 4);
    expect(p.body).toMatchObject({ creditoFiscal: '0', costoEconomico: '2905', lineasSinCredito: n });
    expect(Number(p.body.costoGrupoComponentes) + Number(p.body.costoGrupoServicios) + Number(p.body.costoGrupoOtros)).toBeCloseTo(2905, 4);
    expect(p.body.costoTotalLocal).toBe('21787500'); // 2905 × 7500
  });

  it('persiste en PostgreSQL y la consulta posterior devuelve los mismos datos', async () => {
    const r = await admin.get(`/planillas/${ids.planilla}`);
    expect(r.body.costoTotal).toBe('2905');
    expect(r.body.items).toHaveLength(3);
    const db = await prisma.planillaCosto.findUniqueOrThrow({ where: { id: ids.planilla } });
    expect(db.costoTotal.toString()).toBe('2905');
  });

  it('el snapshot no cambia si se modifica el catálogo', async () => {
    await admin.put(`/componentes/${ids['FG-50G']}/precios`, { idDistribuidor: ids.dist, costoAdquisicion: '700', moneda: 'USD' });
    await admin.patch(`/componentes/${ids['FG-50G']}`, { descripcion: 'FortiGate 50G (nuevo nombre)' });
    const r = await admin.get(`/planillas/${ids.planilla}`);
    expect(r.body.items[0].componentes[0]).toMatchObject({ costoUnitarioSnapshot: '620', descripcionSnapshot: 'Firewall FortiGate 50G' });
    expect(r.body.costoTotal).toBe('2905');
  });

  it('modifica el costo unitario aplicado (con auditoría) y lo restaura', async () => {
    const linea = planilla.items[0].componentes[0].id;
    let r = await admin.patch(`/item-componentes/${linea}`, { costoUnitarioOriginal: '600' });
    expect(r.body.items[0].componentes[0]).toMatchObject({ costoModificado: true, costoUnitarioSnapshot: '600', costoUnitarioCatalogo: '620' });
    const aud = await prisma.auditoria.findFirst({ where: { accion: 'COSTO_MODIFICADO' }, orderBy: { id: 'desc' } });
    expect(aud?.valorAnterior).toMatchObject({ costoUnitarioSnapshot: '620' });
    r = await admin.patch(`/item-componentes/${linea}`, { costoUnitarioOriginal: '620' });
    expect(r.body.costoTotal).toBe('2905');
  });

  it('reordena ítems manteniendo los códigos', async () => {
    const orden = [...planilla.items].reverse().map((i) => i.id);
    const r = await admin.post(`/planillas/${ids.planilla}/items/reordenar`, { orden });
    expect(r.body.items.map((i: { codigoItem: string; numeroItem: number }) => `${i.numeroItem}:${i.codigoItem}`)).toEqual(['1:003', '2:002', '3:001']);
  });

  it('flujo de aprobación: revisión → aprobada → inmutable', async () => {
    expect((await admin.post(`/planillas/${ids.planilla}/enviar-revision`)).body.estado).toBe('EN_REVISION');
    const editar = await admin.post(`/planillas/${ids.planilla}/items`, { descripcion: 'x' });
    expect(editar.status).toBe(409);
    expect(editar.body.codigo).toBe('PLANILLA_NO_EDITABLE');
    const ap = await admin.post(`/planillas/${ids.planilla}/aprobar`);
    expect(ap.body.estado).toBe('APROBADA');
    expect(ap.body.fechaAprobacion).toBeTruthy();
    expect((await admin.patch(`/planillas/${ids.planilla}`, { tipoCambio: '8000' })).status).toBe(409);
  });

  it('genera una nueva versión sin perder la anterior y al aprobarla reemplaza la previa', async () => {
    const v2 = await admin.post(`/planillas/${ids.planilla}/nueva-version`);
    expect(v2.status).toBe(201);
    expect(v2.body).toMatchObject({ version: 2, estado: 'BORRADOR', costoTotal: '2905', codigoPlanilla: 'PC-001' });
    ids.planillaV2 = v2.body.id;
    // v1 ya no es la última versión; v2 está abierta
    expect((await admin.post(`/planillas/${ids.planilla}/nueva-version`)).body.codigo).toBe('REGLA_NEGOCIO');
    expect((await admin.post(`/planillas/${ids.planillaV2}/nueva-version`)).status).toBe(409);
    // Cambio de TC en v2: se reconvierten los costos en guaraníes
    const tc = await admin.patch(`/planillas/${ids.planillaV2}`, { tipoCambio: '8000' });
    const servicio = tc.body.items.find((i: { codigoItem: string }) => i.codigoItem === '003');
    expect(servicio.costoTotal).toBe('400'); // 8×22.5 + 16×11.25 + 40
    // El total es la suma de los ítems (solo ejecución)
    const suma = tc.body.items.reduce((t: number, i: { costoTotal: string }) => t + Number(i.costoTotal), 0);
    expect(Number(tc.body.costoTotal)).toBeCloseTo(suma, 4);
    const v1 = await admin.get(`/planillas/${ids.planilla}`);
    expect(v1.body).toMatchObject({ estado: 'APROBADA', costoTotal: '2905', tipoCambio: '7500' });
    await admin.post(`/planillas/${ids.planillaV2}/enviar-revision`);
    await admin.post(`/planillas/${ids.planillaV2}/aprobar`);
    expect((await admin.get(`/planillas/${ids.planilla}`)).body.estado).toBe('REEMPLAZADA');
    const resumen = await admin.get(`/proyectos/${ids.proyectoA}/costeo`);
    expect(resumen.body.activa.id).toBe(ids.planillaV2);
    expect(resumen.body.series[0].versiones).toHaveLength(2);
  });

  it('exporta la planilla a Excel y PDF', async () => {
    const bin = (url: string) =>
      admin.get(url).buffer(true).parse((res, cb) => {
        const d: Buffer[] = [];
        res.on('data', (c: Buffer) => d.push(c));
        res.on('end', () => cb(null, Buffer.concat(d)));
      });
    const x = await bin(`/planillas/${ids.planillaV2}/exportar/excel`);
    expect(x.status).toBe(200);
    expect(x.headers['content-disposition']).toMatch(/PC-001_v2\.xlsx/);
    expect((x.body as Buffer).subarray(0, 2).toString()).toBe('PK');
    const p = await bin(`/planillas/${ids.planillaV2}/exportar/pdf`);
    expect(p.status).toBe(200);
    expect((p.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('anula con motivo obligatorio', async () => {
    const otra = await admin.post(`/proyectos/${ids.proyectoB}/planillas`, { nombre: 'Alternativa descartada', tipoCambio: '7400' });
    ids.planillaB = otra.body.id;
    expect((await admin.post(`/planillas/${ids.planillaB}/anular`, {})).status).toBe(400);
    const r = await admin.post(`/planillas/${ids.planillaB}/anular`, { motivo: 'El cliente desistió' });
    expect(r.body.estado).toBe('ANULADA');
    const nueva = await admin.post(`/proyectos/${ids.proyectoB}/planillas`, { nombre: 'Data center fase 1' });
    ids.planillaB = nueva.body.id;
    expect(nueva.body.codigoPlanilla).toBe('PC-003'); // PC-001 anulada, PC-002 de la prueba anterior
  });
});

describe('5. Permisos', () => {
  let asesor: Cliente;
  let ines: Cliente;

  it('un usuario nuevo debe enrolar MFA y cambiar la contraseña temporal', async () => {
    asesor = cliente(app);
    await ingresar(asesor, 'andres@erp.local', PASS_TEMP);
    const bloqueado = await asesor.get('/empresas');
    expect(bloqueado.status).toBe(403);
    expect(bloqueado.body.codigo).toBe('CAMBIO_PASSWORD_REQUERIDO');
    expect((await asesor.post('/auth/password', { actual: PASS_TEMP, nueva: 'corta', confirmacion: 'corta' })).status).toBe(400);
    expect((await asesor.post('/auth/password', { actual: PASS_TEMP, nueva: PASS_NUEVA, confirmacion: PASS_NUEVA })).status).toBe(200);
    expect((await asesor.get('/empresas')).status).toBe(200);
  });

  it('el asesor comercial crea empresas pero no aprueba ni edita planillas', async () => {
    expect((await asesor.post('/empresas', { razonSocial: 'Cliente Nuevo SA', ruc: '80055555-5' })).status).toBe(201);
    const ap = await asesor.post(`/planillas/${ids.planillaB}/aprobar`);
    expect(ap.status).toBe(403);
    expect((await asesor.post(`/planillas/${ids.planillaB}/items`, { descripcion: 'x' })).status).toBe(403);
    expect((await asesor.post('/componentes', { codigoComponente: 'X1', descripcion: 'x', tipoComponente: 'BIEN', idUnidadMedida: 1 })).status).toBe(403);
    expect((await asesor.get('/usuarios')).status).toBe(403);
  });

  it('los roles por proyecto solo aplican en su proyecto', async () => {
    ines = cliente(app);
    await ingresar(ines, 'ines@erp.local', PASS_TEMP);
    await ines.post('/auth/password', { actual: PASS_TEMP, nueva: PASS_NUEVA, confirmacion: PASS_NUEVA });
    // Solo ve los proyectos donde es miembro
    const lista = await ines.get('/proyectos');
    expect(lista.body.total).toBe(2);
    // Coordinadora en el proyecto B: puede editar; preventa en A: puede editar pero no aprobar
    expect((await ines.post(`/planillas/${ids.planillaB}/items`, { descripcion: 'Rack 42U' })).status).toBe(201);
    await ines.post(`/planillas/${ids.planillaV2}/nueva-version`).expect(201);
    const v3 = await prisma.planillaCosto.findFirstOrThrow({ where: { idProyecto: ids.proyectoA, version: 3 } });
    expect((await ines.post(`/planillas/${v3.id}/items`, { descripcion: 'Ítem adicional' })).status).toBe(201);
    await ines.post(`/planillas/${v3.id}/enviar-revision`).expect(201);
    expect((await ines.post(`/planillas/${v3.id}/aprobar`)).status).toBe(403);
    // Puede consultar el catálogo (permiso de lectura vía rol de proyecto) pero no crear componentes (solo global)
    expect((await ines.get('/componentes')).status).toBe(200);
    expect((await ines.post('/componentes', { codigoComponente: 'X2', descripcion: 'x', tipoComponente: 'BIEN', idUnidadMedida: 1 })).status).toBe(403);
    // Un proyecto en el que no participa
    const otro = await admin.post('/proyectos', { idEmpresa: ids.empresa, nombre: 'Proyecto ajeno' });
    expect((await ines.get(`/proyectos/${otro.body.id}`)).status).toBe(403);
  });

  it('el administrador revoca sesiones y la sesión deja de funcionar', async () => {
    expect((await admin.post(`/usuarios/${ids.ingeniera}/revocar-sesiones`)).body.revocadas).toBeGreaterThanOrEqual(1);
    expect((await ines.get('/auth/me')).status).toBe(401);
  });

  it('dos pestañas que renuevan a la vez no pierden la sesión (DEF-015)', async () => {
    const r1 = await asesor.post('/auth/refresh');
    const cookie = (r1.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('erp_rt='))!.split(';')[0];
    const pestana = () => cliente(app).agent.post('/api/auth/refresh').set('x-requested-with', 'erp-web').set('Cookie', cookie);
    const [a, b] = await Promise.all([pestana(), pestana()]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const s = await prisma.sesion.findFirstOrThrow({ where: { usuario: { email: 'andres@erp.local' } }, orderBy: { fechaCreacion: 'desc' } });
    expect(s.revocadaEn).toBeNull();
    // Solo una de las dos rotó: la otra recibió un token de acceso sin nuevo refresh
    const rotaron = [a, b].filter((x) => ((x.headers['set-cookie'] as unknown as string[]) ?? []).some((c) => c.startsWith('erp_rt=') && !c.startsWith('erp_rt=;'))).length;
    expect(rotaron).toBe(1);
    // El navegador comparte las cookies entre pestañas: queda la del refresh que rotó
    const ganador = [a, b].flatMap((x) => (x.headers['set-cookie'] as unknown as string[]) ?? []).filter((c) => c.startsWith('erp_rt='));
    (asesor.agent as unknown as { jar: { setCookies: (c: string[], d: string, p: string) => void } }).jar.setCookies(ganador, '127.0.0.1', '/api/auth');
  });

  it('el refresh token rota y su reutilización fuera del período de gracia revoca la sesión', async () => {
    const r1 = await asesor.post('/auth/refresh');
    expect(r1.status).toBe(200);
    const viejo = (r1.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('erp_rt='))!.split(';')[0];
    const r2 = await asesor.post('/auth/refresh');
    expect(r2.status).toBe(200);
    // Pasado el período de gracia (30 s), reutilizar un refresh ya rotado = posible robo → se revoca la sesión
    await prisma.$executeRaw`UPDATE sesion SET rotado_en = now() - interval '1 minute' WHERE revocada_en IS NULL`;
    const reuso = await cliente(app).agent.post('/api/auth/refresh').set('x-requested-with', 'erp-web').set('Cookie', viejo);
    expect(reuso.status).toBe(401);
    expect((await asesor.get('/auth/me')).status).toBe(401);
  });

  it('bloquea la cuenta tras 5 intentos fallidos sin revelarlo y el admin puede desbloquearla', async () => {
    const c = cliente(app);
    for (let i = 0; i < 5; i++) await c.post('/auth/login', { email: 'andres@erp.local', password: 'mala' });
    const r = await c.post('/auth/login', { email: 'andres@erp.local', password: PASS_NUEVA });
    expect(r.status).toBe(401);
    // DEF-023: mismo código y mensaje que un correo inexistente (no permite enumerar cuentas)
    const inexistente = await c.post('/auth/login', { email: 'nadie@erp.local', password: 'mala' });
    expect(r.body).toEqual(inexistente.body);
    const u = await prisma.usuario.findUniqueOrThrow({ where: { email: 'andres@erp.local' } });
    expect(u.bloqueadoHasta!.getTime()).toBeGreaterThan(Date.now());
    await admin.post(`/usuarios/${ids.asesor}/desbloquear`).expect(201);
    expect((await c.post('/auth/login', { email: 'andres@erp.local', password: PASS_NUEVA })).status).toBe(200);
  });

  it('el administrador restablece el MFA sin ver secretos', async () => {
    const r = await admin.post(`/usuarios/${ids.asesor}/restablecer-mfa`);
    expect(r.body).toMatchObject({ mfaHabilitado: false, estado: 'PENDIENTE_MFA' });
    expect(JSON.stringify(r.body)).not.toMatch(/mfaSecret|passwordHash/);
    const c = cliente(app);
    const login = await c.post('/auth/login', { email: 'andres@erp.local', password: PASS_NUEVA });
    expect(login.body.paso).toBe('MFA_ENROLAR');
  });
});

describe('6. Trazabilidad, dashboard y auditoría', () => {
  it('el motor de trazabilidad muestra el uso del FortiGate en planillas, distribuidor y acompañantes', async () => {
    // DEF-025: la consulta usa la fecha de ejecución (los precios del escenario se registran hoy)
    const r = await admin.get(`/componentes/${ids['FG-50G']}/trazabilidad?fecha=${new Date().toISOString().slice(0, 10)}`);
    expect(r.status).toBe(200);
    expect(r.body.resumen.proyectos).toBe(1);
    expect(r.body.resumen.ultimaAprobada).toMatchObject({ planilla: 'PC-001 v2', costoUnitarioUsd: '620.000000' });
    expect(r.body.porDistribuidor[0].distribuidor).toBe('Distribuidora Tech SA');
    expect(r.body.acompanantes.map((a: { codigo: string }) => a.codigo)).toContain('FC-50G-3Y');
    const conForticare = r.body.usos.find((u: { acompanantes: { codigo: string }[] }) => u.acompanantes.some((a) => a.codigo === 'FC-50G-3Y'));
    expect(conForticare.registroOportunidad).toBe(true);
    expect(conForticare.numeroRegistro).toBe('DR-2026-0042');
    expect(r.body.precioEnFecha.distribuidores.length).toBeGreaterThanOrEqual(1);
    expect(r.body.margen.disponible).toBe(false);
    const aprob = await admin.get(`/componentes/${ids['FG-50G']}/trazabilidad?soloAprobadas=true`);
    expect(aprob.body.usos.every((u: { planilla: { estado: string } }) => ['APROBADA', 'REEMPLAZADA'].includes(u.planilla.estado))).toBe(true);
    const buscar = await admin.get('/trazabilidad/componentes?q=forti');
    expect(buscar.body.map((b: { codigo: string }) => b.codigo)).toEqual(expect.arrayContaining(['FG-50G', 'FC-50G-3Y']));
  });

  it('el dashboard refleja datos reales', async () => {
    const r = await admin.get('/dashboard');
    expect(r.body.kpis).toMatchObject({ totalProyectos: 3, licitaciones: 1, sinVenta: 2, planillasAprobadas: 1, planillasEnRevision: 1 });
    // Costo aprobado = costo de ejecución de la planilla aprobada (sin administración ni pólizas)
    const v2 = await admin.get(`/planillas/${ids.planillaV2}`);
    expect(r.body.kpis.costoTotalAprobadoUsd).toBe(Number(v2.body.costoTotal).toFixed(2));
    const filtrado = await admin.get(`/dashboard?idTipoVenta=${(await admin.get('/tipos-venta')).body[0].id}`);
    expect(filtrado.body.kpis.totalProyectos).toBe(1);
  });

  it('la auditoría registra la trazabilidad económica', async () => {
    const r = await admin.get(`/auditoria?idProyecto=${ids.proyectoA}&pageSize=200`);
    const acciones = r.body.datos.map((a: { accion: string }) => a.accion);
    expect(acciones).toEqual(expect.arrayContaining(['CREAR', 'APROBAR', 'NUEVA_VERSION', 'CAMBIO_TIPO_CAMBIO', 'ITEM_CREADO', 'COSTO_MODIFICADO', 'REEMPLAZADA', 'EXPORTAR_PDF']));
    const conIp = r.body.datos.find((a: { direccionIp: string | null }) => a.direccionIp);
    expect(conIp).toBeTruthy();
  });
});
