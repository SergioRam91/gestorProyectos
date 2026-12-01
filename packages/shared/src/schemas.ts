/**
 * Contratos de entrada de la API (Zod). Se usan en:
 *  - Backend: validación autoritativa (ZodValidationPipe).
 *  - Frontend: validación de formularios (React Hook Form + zodResolver).
 */
import { z } from 'zod';
import {
  CategoriaCostoAdmin,
  EstadoItem,
  EstadoProyecto,
  EstadoRegistro,
  EstadoVenta,
  EstrategiaBase,
  ModoCostoServicio,
  PrioridadProyecto,
  TipoCalculoAdmin,
  TipoComponente,
} from './enums';

// ---------- Primitivas ----------
const txt = (max: number) => z.string().trim().min(1, 'Requerido').max(max, `Máximo ${max} caracteres`);
const txtOpt = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .optional()
    .nullable()
    .transform((v) => (v === '' || v === undefined ? null : v));

/** Decimal como string. Acepta number o string con punto decimal. */
export const decimalStr = (opts: { min?: number; max?: number; escala?: number; positivo?: boolean } = {}) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim().replace(',', '.'))
    .refine((v) => /^-?\d+(\.\d+)?$/.test(v), 'Número inválido')
    .refine((v) => opts.escala === undefined || (v.split('.')[1]?.length ?? 0) <= opts.escala, {
      message: `Máximo ${opts.escala} decimales`,
    })
    .refine((v) => opts.min === undefined || Number(v) >= opts.min, { message: `Debe ser ≥ ${opts.min}` })
    .refine((v) => opts.max === undefined || Number(v) <= opts.max, { message: `Debe ser ≤ ${opts.max}` })
    .refine((v) => !opts.positivo || Number(v) > 0, { message: 'Debe ser mayor a cero' });

const decimalOpt = (opts: Parameters<typeof decimalStr>[0] = {}) =>
  z.preprocess((v) => (v === '' || v === undefined ? null : v), decimalStr(opts).nullable());

const fechaOpt = z.preprocess(
  (v) => (v === '' || v === undefined ? null : v),
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}/, 'Fecha inválida (AAAA-MM-DD)')
    .nullable(),
);
const idOpt = z.preprocess((v) => (v === '' || v === undefined || v === null ? null : Number(v)), z.number().int().positive().nullable());
const id = z.coerce.number().int().positive();
const email = z.string().trim().toLowerCase().email('Correo inválido').max(150);
const emailOpt = z.preprocess((v) => (v === '' ? null : v), email.nullable().optional());
const ruc = z.string().trim().regex(/^[0-9]{3,12}(-[0-9])?$/, 'RUC inválido (ej. 80012345-6)');
const moneda = z.enum(['USD', 'PYG']);

// ---------- Paginación ----------
export const paginacionSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  q: z.string().trim().max(200).optional(),
  sort: z.string().max(60).optional(),
  dir: z.enum(['asc', 'desc']).default('asc'),
});
export type Paginacion = z.infer<typeof paginacionSchema>;

// ---------- Auth ----------
export const passwordFuerte = z
  .string()
  .min(12, 'Mínimo 12 caracteres')
  .max(128)
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v), 'Debe incluir mayúsculas, minúsculas y números');

export const loginSchema = z.object({ email, password: z.string().min(1, 'Requerido').max(128) });
export const mfaTokenSchema = z.object({ token: z.string().min(10) });
export const mfaCodigoSchema = z.object({
  token: z.string().min(10),
  codigo: z.string().trim().regex(/^\d{6}$/, 'El código tiene 6 dígitos'),
});
export const mfaRecuperacionSchema = z.object({
  token: z.string().min(10),
  codigoRecuperacion: z.string().trim().min(8).max(20),
});
export const cambiarPasswordSchema = z
  .object({ actual: z.string().min(1), nueva: passwordFuerte, confirmacion: z.string() })
  .refine((v) => v.nueva === v.confirmacion, { message: 'Las contraseñas no coinciden', path: ['confirmacion'] });

// ---------- Usuarios / roles ----------
export const usuarioCrearSchema = z.object({
  nombre: txt(100),
  apellido: txt(100),
  email,
  passwordTemporal: passwordFuerte,
  rolesGlobales: z.array(id).default([]),
});
export const usuarioEditarSchema = z.object({
  nombre: txt(100).optional(),
  apellido: txt(100).optional(),
  estado: z.enum(['ACTIVO', 'INACTIVO']).optional(),
});
export const usuarioRolesSchema = z.object({ roles: z.array(id) });
export const resetPasswordSchema = z.object({ passwordTemporal: passwordFuerte });
export const rolPermisosSchema = z.object({ permisos: z.array(z.string().max(80)) });

// ---------- Empresas ----------
export const empresaSchema = z.object({
  razonSocial: txt(200),
  nombreComercial: txtOpt(200),
  ruc,
  direccion: txtOpt(300),
  telefono: txtOpt(50),
  correo: emailOpt,
});
export const empresaEditarSchema = empresaSchema.partial().extend({ estado: z.enum(EstadoRegistro).optional() });
export type EmpresaInput = z.infer<typeof empresaSchema>;

// ---------- Ventas ----------
export const ventaSchema = z.object({
  idTipoVenta: id,
  idEntidad: idOpt,
  numeroReferencia: txtOpt(80),
  nombreProceso: txt(300),
  fechaPublicacion: fechaOpt,
  fechaCierre: fechaOpt,
  montoReferencial: decimalOpt({ min: 0, escala: 4 }),
  monedaMonto: moneda.nullable().optional(),
  estado: z.enum(EstadoVenta).default('EN_ANALISIS'),
  observaciones: txtOpt(4000),
});
export const ventaEditarSchema = ventaSchema.partial();
export const entidadLicitanteSchema = z.object({ nombre: txt(150), estado: z.enum(EstadoRegistro).default('ACTIVO') });

// ---------- Proyectos ----------
export const proyectoSchema = z.object({
  idEmpresa: id,
  idVenta: idOpt,
  codigoProyecto: z.string().trim().max(30).optional().nullable(), // vacío = autogenerado
  nombre: txt(250),
  descripcion: txtOpt(4000),
  fechaInicio: fechaOpt,
  fechaCierre: fechaOpt,
  estado: z.enum(EstadoProyecto).default('IDENTIFICADO'),
  prioridad: z.enum(PrioridadProyecto).default('MEDIA'),
  observaciones: txtOpt(4000),
  idResponsable: idOpt,
});
export const proyectoEditarSchema = proyectoSchema.partial();
export const proyectoMiembroSchema = z.object({ idUsuario: id, idRol: id });
export type ProyectoInput = z.infer<typeof proyectoSchema>;

// ---------- Catálogo ----------
export const marcaSchema = z.object({ nombre: txt(100), estado: z.enum(EstadoRegistro).default('ACTIVO') });
export const unidadSchema = z.object({ nombre: txt(60), abreviatura: txt(15) });
export const paisSchema = z.object({ nombre: txt(100), codigo: z.string().trim().toUpperCase().length(2) });
export const distribuidorSchema = z.object({
  razonSocial: txt(200),
  ruc: z.preprocess((v) => (v === '' ? null : v), ruc.nullable().optional()),
  contacto: txtOpt(150),
  telefono: txtOpt(50),
  correo: emailOpt,
  estado: z.enum(EstadoRegistro).default('ACTIVO'),
});
export const tipoCambioSchema = z.object({
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  valor: decimalStr({ positivo: true, escala: 4 }),
  fuente: txtOpt(100),
});

const componenteBase = z.object({
  codigoComponente: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, 'Requerido')
    .max(40)
    .regex(/^[A-Z0-9._\-/]+$/, 'Solo letras, números y . _ - /'),
  descripcion: txt(500),
  tipoComponente: z.enum(TipoComponente),
  modoCosto: z.enum(ModoCostoServicio).nullable().optional(),
  costoUnitarioReferencia: decimalStr({ min: 0, escala: 6 }).default('0'),
  monedaReferencia: moneda.default('USD'),
  idUnidadMedida: id,
  idMarca: idOpt,
  modelo: txtOpt(150),
  idPaisProcedencia: idOpt,
  idDistribuidor: idOpt,
});
export const componenteSchema = componenteBase.superRefine((v, ctx) => {
  if (v.tipoComponente === 'SERVICIO' && !v.modoCosto) {
    ctx.addIssue({ code: 'custom', path: ['modoCosto'], message: 'Indique cómo se calcula el costo del servicio' });
  }
});
export const componenteEditarSchema = componenteBase
  .omit({ tipoComponente: true })
  .partial()
  .extend({ estado: z.enum(EstadoRegistro).optional() });
export type ComponenteInput = z.infer<typeof componenteSchema>;

export const precioDistribuidorSchema = z.object({
  idDistribuidor: id,
  codigoProveedor: txtOpt(60),
  costoAdquisicion: decimalStr({ min: 0, escala: 6 }),
  moneda,
  vigenteDesde: fechaOpt,
  vigenteHasta: fechaOpt,
  observaciones: txtOpt(1000),
  estado: z.enum(EstadoRegistro).default('ACTIVO'),
});
export const recursosServicioSchema = z.object({
  recursos: z
    .array(z.object({ idRecurso: id, cantidad: decimalStr({ positivo: true, escala: 4 }) }))
    .max(200),
});
export const componenteFiltroSchema = paginacionSchema.extend({
  tipo: z.enum(TipoComponente).optional(),
  idMarca: z.coerce.number().int().optional(),
  idDistribuidor: z.coerce.number().int().optional(),
  modelo: z.string().trim().max(150).optional(),
  estado: z.enum(EstadoRegistro).optional(),
});

// ---------- Costeo ----------
export const planillaCrearSchema = z.object({
  nombre: txt(250),
  tipoCambio: decimalStr({ positivo: true, escala: 4 }).optional(), // vacío = TC de referencia vigente
  observaciones: txtOpt(4000),
});
export const planillaEditarSchema = z.object({
  nombre: txt(250).optional(),
  tipoCambio: decimalStr({ positivo: true, escala: 4 }).optional(),
  fechaTipoCambio: fechaOpt.optional(),
  observaciones: txtOpt(4000),
  revision: z.number().int().min(0).optional(),
});
export const anularSchema = z.object({ motivo: txt(1000) });
export const duplicarSchema = z.object({ idProyectoDestino: id.optional(), nombre: txt(250).optional() });

export const itemCrearSchema = z.object({ descripcion: txt(500), observaciones: txtOpt(2000) });
export const itemEditarSchema = z.object({
  descripcion: txt(500).optional(),
  observaciones: txtOpt(2000),
  estado: z.enum(EstadoItem).optional(),
});
export const reordenarSchema = z.object({ orden: z.array(id).min(1) });

export const itemComponenteCrearSchema = z.object({
  idComponente: id,
  idDistribuidor: idOpt,
  /** true = usar el costo de referencia del catálogo aunque el distribuidor preferido tenga precio. */
  usarCostoReferencia: z.boolean().default(false),
  cantidad: decimalStr({ positivo: true, escala: 4 }).default('1'),
  registroOportunidad: z.boolean().default(false),
  numeroRegistro: txtOpt(80),
});
export const itemComponenteEditarSchema = z.object({
  cantidad: decimalStr({ positivo: true, escala: 4 }).optional(),
  registroOportunidad: z.boolean().optional(),
  numeroRegistro: txtOpt(80),
  /** Override manual del costo unitario (en la moneda original). Requiere permiso modificar_costo. */
  costoUnitarioOriginal: decimalStr({ min: 0, escala: 6 }).optional(),
  monedaOriginal: moneda.optional(),
  /** Volver al costo del catálogo/distribuidor (rehace el snapshot de costo). */
  restaurarCosto: z.boolean().optional(),
  idDistribuidor: idOpt.optional(),
});
export const recursoSnapshotEditarSchema = z.object({ cantidad: decimalStr({ positivo: true, escala: 4 }) });

export const costoAdminSchema = z
  .object({
    categoria: z.enum(CategoriaCostoAdmin),
    descripcion: txt(250),
    tipoCalculo: z.enum(TipoCalculoAdmin),
    porcentaje: decimalOpt({ min: 0, max: 100, escala: 6 }),
    idBaseCalculo: idOpt,
    montoBase: decimalOpt({ min: 0, escala: 4 }),
    importe: decimalOpt({ min: 0, escala: 4 }),
    observaciones: txtOpt(2000),
  })
  .superRefine((v, ctx) => {
    if (v.tipoCalculo === 'PORCENTAJE') {
      if (v.porcentaje === null) ctx.addIssue({ code: 'custom', path: ['porcentaje'], message: 'Requerido' });
      if (v.idBaseCalculo === null) ctx.addIssue({ code: 'custom', path: ['idBaseCalculo'], message: 'Requerido' });
    } else if (v.importe === null) {
      ctx.addIssue({ code: 'custom', path: ['importe'], message: 'Requerido' });
    }
    if (v.tipoCalculo === 'MANUAL' && !v.observaciones) {
      ctx.addIssue({ code: 'custom', path: ['observaciones'], message: 'Justifique el importe manual' });
    }
  });
export type CostoAdminForm = z.input<typeof costoAdminSchema>;

// ---------- Dashboard / auditoría ----------
export const dashboardFiltroSchema = z.object({
  idEmpresa: z.coerce.number().int().optional(),
  estado: z.enum(EstadoProyecto).optional(),
  idResponsable: z.coerce.number().int().optional(),
  idTipoVenta: z.coerce.number().int().optional(),
  idEntidad: z.coerce.number().int().optional(),
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
export const auditoriaFiltroSchema = paginacionSchema.extend({
  entidad: z.string().max(60).optional(),
  idRegistro: z.string().max(60).optional(),
  idProyecto: z.coerce.number().int().optional(),
  idUsuario: z.coerce.number().int().optional(),
});
export const historialCostosFiltroSchema = z.object({
  soloAprobadas: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((v) => v === true || v === 'true')
    .default(false),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
