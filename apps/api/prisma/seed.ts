/**
 * Datos iniciales de catálogos de referencia. Idempotente: se puede ejecutar varias veces.
 * No carga datos de negocio de ejemplo (empresas, proyectos, componentes): esos se crean
 * desde la aplicación.
 */
import 'dotenv/config';
import { PrismaClient, EstrategiaBase } from '@prisma/client';
import * as argon2 from 'argon2';
import { PERMISOS, ROLES_INICIALES, ROL_ADMIN, moduloDePermiso, ETIQUETAS } from '@erp/shared';

const prisma = new PrismaClient();

const ENTIDADES = ['DNCP', 'ITAIPU', 'PTI', 'TESAI', 'BID', 'UPNP', 'UNOPS', 'CONATEL'];

const UNIDADES: [string, string][] = [
  ['Unidad', 'u'],
  ['Hora', 'h'],
  ['Día', 'día'],
  ['Mes', 'mes'],
  ['Año', 'año'],
  ['Metro', 'm'],
  ['Kilómetro', 'km'],
  ['Global', 'gl'],
  ['Licencia', 'lic'],
  ['Servicio', 'serv'],
  ['Kilogramo', 'kg'],
  ['Litro', 'l'],
  ['Lote', 'lote'],
  ['Metro cuadrado', 'm2'],
  ['Metro cúbico', 'm3'],
  ['Jornada', 'jor'],
];

const PAISES: [string, string][] = [
  ['Estados Unidos', 'US'],
  ['China', 'CN'],
  ['Taiwán', 'TW'],
  ['Paraguay', 'PY'],
  ['Brasil', 'BR'],
  ['Argentina', 'AR'],
  ['México', 'MX'],
  ['Canadá', 'CA'],
  ['Alemania', 'DE'],
  ['España', 'ES'],
  ['Reino Unido', 'GB'],
  ['Países Bajos', 'NL'],
  ['Suecia', 'SE'],
  ['Israel', 'IL'],
  ['India', 'IN'],
  ['Japón', 'JP'],
  ['Corea del Sur', 'KR'],
  ['Vietnam', 'VN'],
  ['Malasia', 'MY'],
  ['Tailandia', 'TH'],
];

const BASES: { codigo: string; estrategia: EstrategiaBase; descripcion: string }[] = [
  { codigo: 'COSTO_COMPONENTES', estrategia: 'COSTO_COMPONENTES', descripcion: 'Suma de todos los ítems activos de la planilla.' },
  { codigo: 'COSTO_BIENES', estrategia: 'COSTO_BIENES', descripcion: 'Suma de componentes tipo bien.' },
  { codigo: 'COSTO_SERVICIOS', estrategia: 'COSTO_SERVICIOS', descripcion: 'Suma de componentes tipo servicio.' },
  { codigo: 'SUBTOTAL_CON_GESTIONES', estrategia: 'SUBTOTAL_CON_GESTIONES', descripcion: 'Componentes + gestiones administrativas. No disponible para gestiones.' },
  { codigo: 'SUBTOTAL_CON_EXTERNOS', estrategia: 'SUBTOTAL_CON_EXTERNOS', descripcion: 'Componentes + gestiones + administración externa. Solo para administración interna.' },
  { codigo: 'MONTO_REFERENCIAL_VENTA', estrategia: 'MONTO_REFERENCIAL_VENTA', descripcion: 'Monto referencial de la venta/licitación del proyecto, convertido a USD.' },
  { codigo: 'MONTO_MANUAL', estrategia: 'MONTO_MANUAL', descripcion: 'Monto base ingresado manualmente (ej. monto estimado de la oferta para pólizas).' },
];

async function main() {
  await prisma.$transaction(async (tx) => {
    // Monedas
    await tx.moneda.upsert({ where: { codigo: 'USD' }, update: {}, create: { codigo: 'USD', nombre: 'Dólar estadounidense', simbolo: 'US$', decimales: 2 } });
    await tx.moneda.upsert({ where: { codigo: 'PYG' }, update: {}, create: { codigo: 'PYG', nombre: 'Guaraní', simbolo: '₲', decimales: 0 } });

    // Tipos de venta
    await tx.tipoVenta.upsert({ where: { codigo: 'LICITACION' }, update: {}, create: { codigo: 'LICITACION', nombre: 'Licitación' } });
    await tx.tipoVenta.upsert({ where: { codigo: 'VENTA_PRIVADA' }, update: {}, create: { codigo: 'VENTA_PRIVADA', nombre: 'Venta privada' } });

    // Entidades licitantes
    for (const nombre of ENTIDADES) {
      await tx.entidadLicitante.upsert({ where: { nombre }, update: {}, create: { nombre } });
    }

    // Unidades y países
    for (const [nombre, abreviatura] of UNIDADES) {
      await tx.unidadMedida.upsert({ where: { nombre }, update: {}, create: { nombre, abreviatura } });
    }
    for (const [nombre, codigo] of PAISES) {
      await tx.paisProcedencia.upsert({ where: { codigo }, update: {}, create: { nombre, codigo } });
    }

    // Análisis financiero: catálogos iniciales (la migración ya los crea; esto cubre bases restauradas sin ellos)
    if (!(await tx.configuracionFinanciera.findFirst({ where: { idProyecto: null, idAnalisis: null } }))) {
      await tx.configuracionFinanciera.create({
        data: {
          porcentajeAdminInterno: '1.5',
          porcentajeAdminExterno: '20',
          criterioUtilidad: 'NETO_SOBRE_PRECIO_NETO',
          porcentajeUtilidadDeseada: '35',
          tasaIva: '10',
          retencionIvaAplica: true,
          porcentajeRetencionIva: '30',
          rentaAplica: true,
          tasaRenta: '10',
          porcentajeRetencionDncp: '0.5',
          observaciones: 'Configuración predeterminada inicial: valores de referencia, no obligatorios',
        },
      });
    }

    // Costo de adquisición: Incoterms de referencia y estimación general (referencias editables)
    const INCOTERMS: [string, string][] = [
      ['EXW', 'En fábrica'], ['FCA', 'Franco transportista'], ['FOB', 'Franco a bordo'], ['CPT', 'Transporte pagado hasta'],
      ['CIP', 'Transporte y seguro pagados hasta'], ['CFR', 'Costo y flete'], ['CIF', 'Costo, seguro y flete'],
      ['DAP', 'Entregado en lugar'], ['DPU', 'Entregado en lugar descargado'], ['DDP', 'Entregado con derechos pagados'],
    ];
    for (const [i, [codigo, nombre]] of INCOTERMS.entries()) {
      await tx.incoterm.upsert({ where: { codigo }, update: {}, create: { codigo, nombre, orden: i + 1 } });
    }
    if (!(await tx.parametroEstimacionImportacion.findFirst())) {
      await tx.parametroEstimacionImportacion.create({
        data: { descripcion: 'Estimación general de costos de importación directa (referencia editable, no es una tasa legal)', modalidad: 'IMPORTACION_DIRECTA', porcentaje: '35' },
      });
    }

    // Bases de cálculo (solo modelo anterior de planillas)
    for (const b of BASES) {
      await tx.baseCalculo.upsert({
        where: { codigo: b.codigo },
        update: {},
        create: { codigo: b.codigo, nombre: ETIQUETAS[b.estrategia], descripcion: b.descripcion, estrategia: b.estrategia },
      });
    }

    // Permisos
    for (const perm of PERMISOS) {
      await tx.permiso.upsert({
        where: { codigo: perm.codigo },
        update: { descripcion: perm.descripcion, modulo: moduloDePermiso(perm.codigo), soloGlobal: perm.soloGlobal },
        create: { codigo: perm.codigo, descripcion: perm.descripcion, modulo: moduloDePermiso(perm.codigo), soloGlobal: perm.soloGlobal },
      });
    }
    const permisos = await tx.permiso.findMany();
    const idPorCodigo = new Map(permisos.map((x) => [x.codigo, x.id]));

    // Roles y matriz inicial (solo se completa al crear el rol; luego se administra desde la UI)
    for (const r of ROLES_INICIALES) {
      const existente = await tx.rol.findUnique({ where: { codigo: r.codigo } });
      if (existente && r.codigo !== ROL_ADMIN) continue;
      const rol = await tx.rol.upsert({
        where: { codigo: r.codigo },
        update: {},
        create: {
          codigo: r.codigo,
          nombre: r.nombre,
          descripcion: r.descripcion,
          esSistema: true,
          asignableProyecto: r.codigo !== ROL_ADMIN,
        },
      });
      const codigos = r.permisos === '*' ? permisos.map((x) => x.codigo) : r.permisos;
      await tx.rolPermiso.createMany({
        data: codigos.map((c) => {
          const idPermiso = idPorCodigo.get(c);
          if (!idPermiso) throw new Error(`Permiso inexistente en la matriz: ${c}`);
          return { idRol: rol.id, idPermiso };
        }),
        skipDuplicates: true,
      });
    }
  });

  // Administrador inicial
  const email = process.env.SEED_ADMIN_EMAIL?.toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) {
    console.warn('SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD no definidos: no se crea el administrador inicial.');
  } else if (!(await prisma.usuario.findUnique({ where: { email } }))) {
    const rolAdmin = await prisma.rol.findUniqueOrThrow({ where: { codigo: ROL_ADMIN } });
    await prisma.usuario.create({
      data: {
        nombre: 'Administrador',
        apellido: 'del Sistema',
        email,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
        estado: 'PENDIENTE_MFA',
        debeCambiarPassword: false,
        rolesGlobales: { create: { idRol: rolAdmin.id } },
      },
    });
    console.log(`Administrador inicial creado: ${email} (deberá enrolar MFA en su primer ingreso)`);
  }

  const conteo = {
    permisos: await prisma.permiso.count(),
    roles: await prisma.rol.count(),
    entidades: await prisma.entidadLicitante.count(),
    unidades: await prisma.unidadMedida.count(),
    paises: await prisma.paisProcedencia.count(),
    bases: await prisma.baseCalculo.count(),
  };
  console.log('Seed completado:', conteo);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
