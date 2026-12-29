/**
 * Contratos de entrada de la API (Zod). Se usan en:
 *  - Backend: validación autoritativa (ZodValidationPipe).
 *  - Frontend: validación de formularios (React Hook Form + zodResolver).
 */
import { z } from 'zod';
import {
  AreaIndirecto,
  BaseDistribucionIndirecto,
  CoberturaAdministracion,
  CondicionTributariaIndirecto,
  MetodoAsignacionIndirecto,
  TipoGastoIndirecto,
  AcreditabilidadIva,
  BaseConceptoAdquisicion,
  CategoriaConceptoAdquisicion,
  EstadoConceptoAdquisicion,
  MetodoCostosAdicionales,
  ModalidadAdquisicion,
  ModoIva,
  TipoCalculoConcepto,
  BaseRenta,
  BaseRetencionDncp,
  BaseRetencionIva,
  CategoriaCostoAdmin,
  ClasificacionConcepto,
  CondicionIva,
  CriterioUtilidad,
  EstadoItem,
  ModalidadConcepto,
  ModalidadPoliza,
  ModoAnalisis,
  RubroCosto,
  TipoRecurso,
  EscenarioPrecio,
  TipoEscenario,
  TratamientoCredito,
  TratamientoDncp,
  EstadoProyecto,
  EstadoRegistro,
  EstadoVenta,
  EstrategiaBase,
  ModoCostoServicio,
  PrioridadProyecto,
  TipoCalculoAdmin,
  TipoComponente,
  VisualizacionMoneda,
  MetodoImprevistos,
  CategoriaRiesgo,
  TipoImpactoRiesgo,
  BaseRiesgo,
  NivelRiesgo,
  EstadoRiesgo,
  EstadoValidacionPerfil,
  RubroCosto as RubroCostoEnum,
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

/** Máximos alineados con la precisión de las columnas NUMERIC (evita "numeric field overflow"). */
export const MAXIMOS = {
  cantidad: 9_999_999_999, // NUMERIC(14,4)
  costoUnitario: 999_999_999_999, // NUMERIC(18,6)
  importe: 99_999_999_999_999, // NUMERIC(18,4)
  importeFin: 9_999_999_999_999_999, // NUMERIC(20,4)
  tipoCambio: 9_999_999_999, // NUMERIC(14,4)
} as const;
const pct100 = (escala = 6) => decimalStr({ min: 0, max: 100, escala });
const pct100Opt = (escala = 6) => decimalOpt({ min: 0, max: 100, escala });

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
export const empresaEditarSchema = empresaSchema.partial().extend({
  estado: z.enum(EstadoRegistro).optional(),
  /** DEF-018: confirma la desactivación de una empresa con proyectos activos */
  confirmar: z.boolean().optional(),
});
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
export const entidadLicitanteSchema = z.object({ nombre: txt(150), estado: z.enum(EstadoRegistro).default('ACTIVO'), idPerfil: idOpt });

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
  /** Perfil de la entidad convocante: propone la unidad de medida y presentación de los ítems. */
  idPerfilEntidad: idOpt,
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
  costoUnitarioReferencia: decimalStr({ min: 0, max: MAXIMOS.costoUnitario, escala: 6 }).default('0'),
  monedaReferencia: moneda.default('USD'),
  // Datos tributarios: el costo se registra CON IVA incluido
  rubroCosto: z.enum(RubroCosto).optional(),
  condicionIva: z.enum(CondicionIva).default('GRAVADO'),
  tasaIva: decimalStr({ min: 0, max: 100, escala: 2 }).default('10'),
  porcentajeCreditoFiscal: pct100Opt(),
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
  costoAdquisicion: decimalStr({ min: 0, max: MAXIMOS.costoUnitario, escala: 6 }),
  /** Alta simple: sin modalidad la alternativa queda pendiente de revisión. */
  modalidad: z.enum(ModalidadAdquisicion).nullable().optional(),
  moneda,
  vigenteDesde: fechaOpt,
  vigenteHasta: fechaOpt,
  observaciones: txtOpt(1000),
  estado: z.enum(EstadoRegistro).default('ACTIVO'),
});
// ---------- Alternativas de adquisición (nivel 1: costo de adquisición) ----------
const tratamientoIvaBase = z.object({
  condicion: z.enum(CondicionIva),
  tasa: decimalStr({ min: 0, max: 100, escala: 2 }),
  modo: z.enum(ModoIva),
  // La acreditabilidad ya no se solicita en la adquisición: el crédito se proyecta en el análisis.
  acreditabilidad: z.enum(AcreditabilidadIva).default('NO_DEFINIDA'),
  porcentajeAcreditable: decimalOpt({ min: 0, max: 100, escala: 6 }).optional(),
});
const refinarIva = (v: z.infer<typeof tratamientoIvaBase>, ctx: z.RefinementCtx, path: (string | number)[] = []) => {
  if (v.acreditabilidad === 'PARCIAL') {
    const p = v.porcentajeAcreditable == null ? NaN : Number(v.porcentajeAcreditable);
    if (!(p > 0 && p < 100)) {
      ctx.addIssue({ code: 'custom', path: [...path, 'porcentajeAcreditable'], message: 'Con acreditabilidad parcial indique un % mayor que 0 y menor que 100' });
    }
  }
};
export const tratamientoIvaSchema = tratamientoIvaBase.superRefine((v, ctx) => refinarIva(v, ctx));

export const conceptoAdquisicionSchema = z
  .object({
    descripcion: txt(250),
    categoria: z.enum(CategoriaConceptoAdquisicion),
    tipoCalculo: z.enum(TipoCalculoConcepto),
    importe: decimalOpt({ min: 0, max: MAXIMOS.costoUnitario, escala: 6 }).optional(),
    moneda,
    tipoCambio: decimalOpt({ positivo: true, max: MAXIMOS.tipoCambio, escala: 4 }).optional(),
    fechaTipoCambio: fechaOpt,
    fuenteTipoCambio: txtOpt(100),
    base: z.enum(BaseConceptoAdquisicion).nullable().optional(),
    porcentaje: decimalOpt({ min: 0, max: 1000, escala: 6 }).optional(),
    formula: txtOpt(500),
    iva: tratamientoIvaBase,
    proveedorResponsable: txtOpt(200),
    documentoRespaldo: txtOpt(200),
    observaciones: txtOpt(1000),
    estado: z.enum(EstadoConceptoAdquisicion).default('ESTIMADO'),
  })
  .superRefine((v, ctx) => {
    refinarIva(v.iva, ctx, ['iva']);
    if ((v.tipoCalculo === 'IMPORTE_MANUAL' || v.tipoCalculo === 'INFORMATIVO') && v.importe == null) {
      ctx.addIssue({ code: 'custom', path: ['importe'], message: 'Indique el importe' });
    }
    if (v.tipoCalculo === 'PORCENTAJE_BASE') {
      if (!v.base) ctx.addIssue({ code: 'custom', path: ['base'], message: 'Indique la base del porcentaje' });
      if (v.porcentaje == null) ctx.addIssue({ code: 'custom', path: ['porcentaje'], message: 'Indique el porcentaje' });
    }
    if (v.tipoCalculo === 'FORMULA' && !v.formula) ctx.addIssue({ code: 'custom', path: ['formula'], message: 'Indique la fórmula' });
  });
export type ConceptoAdquisicionDatos = z.infer<typeof conceptoAdquisicionSchema>;

const alternativaBase = z.object({
  idDistribuidor: id,
  nombre: txtOpt(150),
  codigoProveedor: txtOpt(60),
  modalidad: z.enum(ModalidadAdquisicion),
  codigoIncoterm: z.preprocess((v) => (v === '' ? null : v), z.string().trim().toUpperCase().max(10).nullable().optional()),
  lugarConvenido: txtOpt(150),
  idPaisOrigen: idOpt.optional(),
  moneda,
  precioBrutoOrigen: decimalStr({ min: 0, max: MAXIMOS.costoUnitario, escala: 6 }),
  ivaPrecio: tratamientoIvaBase,
  metodoCostos: z.enum(MetodoCostosAdicionales).default('DETALLADO'),
  porcentajeEstimacion: decimalOpt({ min: 0, max: 500, escala: 6 }).optional(),
  importeEstimacion: decimalOpt({ min: 0, max: MAXIMOS.costoUnitario, escala: 6 }).optional(),
  conceptos: z.array(conceptoAdquisicionSchema).max(100).default([]),
  preferida: z.boolean().optional(),
  vigenteDesde: fechaOpt,
  vigenteHasta: fechaOpt,
  observaciones: txtOpt(1000),
  estado: z.enum(EstadoRegistro).default('ACTIVO'),
});
export const alternativaAdquisicionSchema = alternativaBase.superRefine((v, ctx) => {
  refinarIva(v.ivaPrecio, ctx, ['ivaPrecio']);
  if (v.metodoCostos === 'ESTIMACION_PORCENTUAL' && v.porcentajeEstimacion == null) {
    ctx.addIssue({ code: 'custom', path: ['porcentajeEstimacion'], message: 'Indique el porcentaje de estimación' });
  }
  if (v.metodoCostos === 'ESTIMACION_IMPORTE_FIJO' && v.importeEstimacion == null) {
    ctx.addIssue({ code: 'custom', path: ['importeEstimacion'], message: 'Indique el importe estimado' });
  }
  if (v.vigenteDesde && v.vigenteHasta && v.vigenteHasta < v.vigenteDesde) {
    ctx.addIssue({ code: 'custom', path: ['vigenteHasta'], message: 'La validez no puede ser anterior a la fecha de cotización' });
  }
});
export type AlternativaAdquisicionDatos = z.infer<typeof alternativaAdquisicionSchema>;
/** Vista previa del cálculo (sin guardar). */
export const simularAdquisicionSchema = alternativaBase
  .pick({ moneda: true, precioBrutoOrigen: true, ivaPrecio: true, metodoCostos: true, porcentajeEstimacion: true, importeEstimacion: true, conceptos: true })
  .extend({ pendienteRevision: z.boolean().optional() });
export const sugerenciaEstimacionSchema = z.object({
  modalidad: z.enum(ModalidadAdquisicion).optional(),
  idPaisOrigen: z.coerce.number().int().positive().optional(),
  idDistribuidor: z.coerce.number().int().positive().optional(),
  idComponente: z.coerce.number().int().positive().optional(),
});
export const parametroEstimacionSchema = z.object({
  descripcion: txt(200),
  modalidad: z.enum(ModalidadAdquisicion).nullable().optional(),
  idPaisOrigen: idOpt.optional(),
  idDistribuidor: idOpt.optional(),
  rubroCosto: z.enum(RubroCosto).nullable().optional(),
  porcentaje: decimalStr({ min: 0, max: 500, escala: 6 }),
  estado: z.enum(EstadoRegistro).default('ACTIVO'),
});
export const incotermSchema = z.object({
  codigo: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,10}$/, 'Código de 2 a 10 letras o números'),
  nombre: txt(120),
  descripcion: txtOpt(1000),
  orden: z.coerce.number().int().min(0).max(999).default(0),
  estado: z.enum(EstadoRegistro).default('ACTIVO'),
});

/**
 * Composición estándar de un servicio por recursos. `idRecurso` es un recurso del catálogo de recursos.
 * `idComponente` solo se admite para conservar (o ajustar) una línea de la composición anterior a la reingeniería:
 * no se pueden agregar componentes nuevos como recursos.
 */
export const recursosServicioSchema = z.object({
  recursos: z
    .array(
      z
        .object({ idRecurso: idOpt, idComponente: idOpt, cantidad: decimalStr({ positivo: true, max: MAXIMOS.cantidad, escala: 4 }) })
        .refine((r) => !!r.idRecurso !== !!r.idComponente, 'Indique un recurso del catálogo de recursos'),
    )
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
  tipoCambio: decimalStr({ positivo: true, max: MAXIMOS.tipoCambio, escala: 4 }).optional(), // vacío = TC de referencia vigente
  fuenteTipoCambio: txtOpt(200).optional(),
  observaciones: txtOpt(4000),
});
export const planillaEditarSchema = z.object({
  nombre: txt(250).optional(),
  tipoCambio: decimalStr({ positivo: true, max: MAXIMOS.tipoCambio, escala: 4 }).optional(),
  fechaTipoCambio: fechaOpt.optional(),
  fuenteTipoCambio: txtOpt(150).optional(),
  visualizacionMoneda: z.enum(VisualizacionMoneda).optional(),
  observaciones: txtOpt(4000),
  revision: z.number().int().min(0).optional(),
});
export const anularSchema = z.object({ motivo: txt(1000) });
export const duplicarSchema = z.object({ idProyectoDestino: id.optional(), nombre: txt(250).optional() });

const cantidadContractual = decimalStr({ positivo: true, max: 9_999_999_999, escala: 4 });
export const itemCrearSchema = z.object({
  descripcion: txt(500),
  observaciones: txtOpt(2000),
  /** vacío = propuesta del perfil de la entidad convocante del proyecto */
  idUnidadContractual: idOpt.optional(),
  idPresentacion: idOpt.optional(),
  cantidadContractual: cantidadContractual.optional(),
});
export const itemEditarSchema = z.object({
  descripcion: txt(500).optional(),
  observaciones: txtOpt(2000),
  estado: z.enum(EstadoItem).optional(),
  /** Edición manual de la unidad/presentación contractual (queda registrada para trazabilidad). */
  idUnidadContractual: idOpt.optional(),
  idPresentacion: idOpt.optional(),
  cantidadContractual: cantidadContractual.optional(),
  motivoCambioUnidad: txtOpt(500).optional(),
});
export const reordenarSchema = z.object({ orden: z.array(id).min(1) });

export const itemComponenteCrearSchema = z.object({
  idComponente: id,
  idDistribuidor: idOpt,
  /** Alternativa de adquisición elegida (tiene prioridad sobre idDistribuidor). */
  idAlternativa: idOpt.optional(),
  /** true = usar el costo de referencia del catálogo aunque el distribuidor preferido tenga precio. */
  usarCostoReferencia: z.boolean().default(false),
  cantidad: decimalStr({ positivo: true, max: MAXIMOS.cantidad, escala: 4 }).default('1'),
  registroOportunidad: z.boolean().default(false),
  numeroRegistro: txtOpt(80),
});
export const itemComponenteEditarSchema = z.object({
  cantidad: decimalStr({ positivo: true, max: MAXIMOS.cantidad, escala: 4 }).optional(),
  registroOportunidad: z.boolean().optional(),
  numeroRegistro: txtOpt(80),
  /** Override manual del costo unitario (en la moneda original). Requiere permiso modificar_costo. */
  costoUnitarioOriginal: decimalStr({ min: 0, max: MAXIMOS.costoUnitario, escala: 6 }).optional(),
  monedaOriginal: moneda.optional(),
  /** Volver al costo del catálogo/distribuidor (rehace el snapshot de costo). */
  restaurarCosto: z.boolean().optional(),
  idDistribuidor: idOpt.optional(),
  /** Cambiar la alternativa de adquisición (rehace el snapshot de costo). */
  idAlternativa: idOpt.optional(),
  // Desglose tributario de la línea (solo en borrador)
  rubroCosto: z.enum(RubroCosto).optional(),
  condicionIva: z.enum(CondicionIva).optional(),
  tasaIva: decimalStr({ min: 0, max: 100, escala: 2 }).optional(),
  porcentajeCreditoFiscal: pct100Opt().optional(),
});
/** Recurso de la copia de trabajo de un servicio en la planilla: nueva cantidad o restaurar uno quitado. */
export const recursoSnapshotEditarSchema = z
  .object({ cantidad: decimalStr({ positivo: true, max: MAXIMOS.cantidad, escala: 4 }).optional(), eliminado: z.literal(false).optional() })
  .refine((d) => d.cantidad !== undefined || d.eliminado !== undefined, 'Indique la cantidad o restaure el recurso');
/** Recurso del catálogo de recursos: línea directa de la planilla o agregado a la copia de un servicio. */
export const recursoPlanillaSchema = z.object({
  idRecurso: id,
  cantidad: decimalStr({ positivo: true, max: MAXIMOS.cantidad, escala: 4 }).default('1'),
});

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

// ---------- Análisis financiero ----------
const importeFin = (positivo = false) => decimalStr({ min: 0, max: MAXIMOS.importeFin, escala: 4, positivo });
const importeFinOpt = () => decimalOpt({ min: 0, max: MAXIMOS.importeFin, escala: 4 });

export const configuracionFinancieraSchema = z
  .object({
    porcentajeAdminInterno: pct100(),
    adminInternoActivo: z.boolean().default(true),
    porcentajeAdminExterno: pct100(),
    adminExternoActivo: z.boolean().default(true),
    criterioUtilidad: z.enum(CriterioUtilidad).default('NETO_SOBRE_PRECIO_NETO'),
    porcentajeUtilidadDeseada: decimalOpt({ min: 0, max: 100000, escala: 6 }),
    utilidadAbsolutaDeseada: importeFinOpt(),
    tasaIva: pct100(),
    tratamientoCredito: z.enum(TratamientoCredito).default('AUTOMATICO'),
    porcentajeCreditoUniforme: pct100Opt(),
    /** Criterio PERSONALIZADO: % del IVA contenido proyectado como crédito para rubros puntuales. */
    excepcionesCredito: z
      .array(z.object({ rubro: z.enum(RubroCostoEnum), porcentaje: pct100() }))
      .max(RubroCostoEnum.length)
      .default([])
      .refine((l) => new Set(l.map((e) => e.rubro)).size === l.length, 'Cada rubro puede tener una sola excepción'),
    metodoImprevistos: z.enum(MetodoImprevistos).default('NINGUNO'),
    porcentajeImprevistos: pct100().default('0'),
    /** Reserva modificada manualmente (se conserva la calculada y se registra el ajuste). */
    reservaAjustada: importeFinOpt(),
    motivoAjusteReserva: txtOpt(500),
    retencionIvaAplica: z.boolean().default(false),
    porcentajeRetencionIva: pct100().default('0'),
    baseRetencionIva: z.enum(BaseRetencionIva).default('IVA_DEBITO'),
    montoBaseRetencionIva: importeFinOpt(),
    condicionRetencionIva: txtOpt(250),
    rentaAplica: z.boolean().default(true),
    tasaRenta: pct100().default('0'),
    baseRenta: z.enum(BaseRenta).default('RESULTADO_ANTES_IMPUESTOS'),
    montoBaseRenta: decimalOpt({ min: -MAXIMOS.importeFin, max: MAXIMOS.importeFin, escala: 4 }),
    ajusteFiscalRenta: decimalStr({ min: -MAXIMOS.importeFin, max: MAXIMOS.importeFin, escala: 4 }).default('0'),
    retencionDncpAplica: z.boolean().default(false),
    porcentajeRetencionDncp: pct100().default('0'),
    baseRetencionDncp: z.enum(BaseRetencionDncp).default('PRECIO_VENTA_NETO'),
    montoBaseRetencionDncp: importeFinOpt(),
    tratamientoDncp: z.enum(TratamientoDncp).default('RETENCION_RECUPERABLE'),
    retencionRentaAplica: z.boolean().default(false),
    porcentajeRetencionRenta: pct100().default('0'),
    baseRetencionRenta: z.enum(BaseRetencionDncp).default('PRECIO_VENTA_NETO'),
    montoBaseRetencionRenta: importeFinOpt(),
    deduccionesRenta: importeFin().default('0'),
    /** DIRECTO: los indirectos no integran la base del precio (se descuentan después). INTEGRAL: el precio los recupera. */
    escenarioPrecio: z.enum(EscenarioPrecio).default('DIRECTO'),
    observaciones: txtOpt(2000),
  })
  .superRefine((v, ctx) => {
    if (v.criterioUtilidad === 'UTILIDAD_ABSOLUTA') {
      if (v.utilidadAbsolutaDeseada === null) ctx.addIssue({ code: 'custom', path: ['utilidadAbsolutaDeseada'], message: 'Requerido' });
    } else if (v.porcentajeUtilidadDeseada === null) {
      ctx.addIssue({ code: 'custom', path: ['porcentajeUtilidadDeseada'], message: 'Requerido' });
    } else if (v.criterioUtilidad !== 'SOBRE_COSTO_ECONOMICO' && Number(v.porcentajeUtilidadDeseada) >= 100) {
      ctx.addIssue({ code: 'custom', path: ['porcentajeUtilidadDeseada'], message: 'Debe ser menor a 100 % del precio' });
    }
    if (v.tratamientoCredito === 'PORCENTAJE_UNIFORME' && v.porcentajeCreditoUniforme === null) {
      ctx.addIssue({ code: 'custom', path: ['porcentajeCreditoUniforme'], message: 'Requerido' });
    }
    if (v.reservaAjustada !== null && !v.motivoAjusteReserva) {
      ctx.addIssue({ code: 'custom', path: ['motivoAjusteReserva'], message: 'Indique el motivo del ajuste de la reserva' });
    }
    if (v.reservaAjustada !== null && v.metodoImprevistos === 'NINGUNO') {
      ctx.addIssue({ code: 'custom', path: ['reservaAjustada'], message: 'Seleccione el método de imprevistos antes de ajustar la reserva' });
    }
    if (v.baseRetencionIva === 'MONTO_MANUAL' && v.montoBaseRetencionIva === null) ctx.addIssue({ code: 'custom', path: ['montoBaseRetencionIva'], message: 'Requerido' });
    if (v.baseRenta === 'MONTO_MANUAL' && v.montoBaseRenta === null) ctx.addIssue({ code: 'custom', path: ['montoBaseRenta'], message: 'Requerido' });
    if (v.baseRetencionDncp === 'MONTO_MANUAL' && v.montoBaseRetencionDncp === null) ctx.addIssue({ code: 'custom', path: ['montoBaseRetencionDncp'], message: 'Requerido' });
    if (v.baseRetencionRenta === 'MONTO_MANUAL' && v.montoBaseRetencionRenta === null) ctx.addIssue({ code: 'custom', path: ['montoBaseRetencionRenta'], message: 'Requerido' });
  });
export type ConfiguracionFinancieraInput = z.input<typeof configuracionFinancieraSchema>;

export const analisisCrearSchema = z
  .object({
    idPlanilla: id,
    nombreEscenario: txt(200),
    tipoEscenario: z.enum(TipoEscenario).default('ESPERADO'),
    modoCalculo: z.enum(ModoAnalisis).default('UTILIDAD_DESEADA'),
    presupuestoCliente: decimalOpt({ min: 0, max: MAXIMOS.importeFin, escala: 4, positivo: true }),
    presupuestoIncluyeIva: z.boolean().default(true),
    moneda: moneda.default('PYG'),
    /** Obsoleto: el tipo de cambio se toma SIEMPRE de la versión de planilla (se ignora si se envía). */
    tipoCambio: decimalOpt({ positivo: true, max: MAXIMOS.tipoCambio, escala: 4 }),
    observaciones: txtOpt(4000),
  })
  .superRefine((v, ctx) => {
    if (v.modoCalculo === 'PRESUPUESTO_CLIENTE' && v.presupuestoCliente === null) {
      ctx.addIssue({ code: 'custom', path: ['presupuestoCliente'], message: 'Ingrese el presupuesto del cliente' });
    }
  });
export type AnalisisCrearInput = z.input<typeof analisisCrearSchema>;

export const analisisEditarSchema = z.object({
  idPlanilla: id.optional(),
  nombreEscenario: txt(200).optional(),
  tipoEscenario: z.enum(TipoEscenario).optional(),
  modoCalculo: z.enum(ModoAnalisis).optional(),
  presupuestoCliente: decimalOpt({ min: 0, max: MAXIMOS.importeFin, escala: 4, positivo: true }).optional(),
  presupuestoIncluyeIva: z.boolean().optional(),
  moneda: moneda.optional(),
  observaciones: txtOpt(4000),
  revision: z.number().int().min(0).optional(),
});

export const polizaSchema = z
  .object({
    idTipoPoliza: id,
    nombre: txtOpt(200),
    modalidadCalculo: z.enum(ModalidadPoliza),
    aseguradora: txtOpt(200),
    porcentajeBaseAsegurada: pct100Opt(),
    tarifaAseguradora: pct100Opt(),
    montoAsegurado: importeFinOpt(),
    monedaCobertura: moneda.nullable().optional(),
    costoCotizado: importeFinOpt(),
    monedaCotizacion: moneda.nullable().optional(),
    tipoCambio: decimalOpt({ positivo: true, max: MAXIMOS.tipoCambio, escala: 4 }),
    fechaCotizacion: fechaOpt,
    vigenciaDesde: fechaOpt,
    vigenciaHasta: fechaOpt,
    activa: z.boolean().default(true),
    observaciones: txtOpt(2000),
  })
  .superRefine((v, ctx) => {
    const req = (campo: keyof typeof v, msg = 'Requerido') => {
      if (v[campo] === null || v[campo] === undefined) ctx.addIssue({ code: 'custom', path: [campo], message: msg });
    };
    if (v.modalidadCalculo === 'PCT_PRECIO_BRUTO' || v.modalidadCalculo === 'PCT_PRECIO_NETO') {
      req('porcentajeBaseAsegurada');
      req('tarifaAseguradora');
    } else if (v.modalidadCalculo === 'PCT_MONTO_ASEGURADO') {
      req('montoAsegurado');
      req('tarifaAseguradora');
    } else {
      req('costoCotizado', 'Ingrese el costo de la póliza');
      if (v.modalidadCalculo === 'MANUAL') req('observaciones', 'Justifique el importe manual');
    }
    if (v.vigenciaDesde && v.vigenciaHasta && v.vigenciaHasta < v.vigenciaDesde) {
      ctx.addIssue({ code: 'custom', path: ['vigenciaHasta'], message: 'La vigencia termina antes de empezar' });
    }
  });
export type PolizaInput = z.input<typeof polizaSchema>;

export const conceptoSchema = z
  .object({
    nombre: txt(200),
    modalidad: z.enum(ModalidadConcepto),
    clasificacion: z.enum(ClasificacionConcepto),
    valor: importeFin(),
    activo: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (v.modalidad !== 'IMPORTE_FIJO' && Number(v.valor) > 100) ctx.addIssue({ code: 'custom', path: ['valor'], message: 'Debe ser ≤ 100 %' });
  });

/** Riesgo de la matriz de imprevistos. Exposición = probabilidad × impacto. */
export const riesgoSchema = z
  .object({
    nombre: txt(200),
    categoria: z.enum(CategoriaRiesgo),
    descripcion: txtOpt(2000),
    probabilidad: pct100(),
    tipoImpacto: z.enum(TipoImpactoRiesgo),
    importeImpacto: importeFinOpt(),
    monedaImpacto: moneda.nullable().optional(),
    porcentajeImpacto: pct100Opt(),
    baseAfectada: z.enum(BaseRiesgo).default('COSTO_DIRECTO'),
    codigoItem: txtOpt(20),
    nivel: z.enum(NivelRiesgo).default('MEDIO'),
    observaciones: txtOpt(2000),
    estado: z.enum(EstadoRiesgo).default('ACTIVO'),
  })
  .superRefine((v, ctx) => {
    if (v.tipoImpacto === 'IMPORTE_FIJO') {
      if (v.importeImpacto === null) ctx.addIssue({ code: 'custom', path: ['importeImpacto'], message: 'Ingrese el impacto económico' });
      if (!v.monedaImpacto) ctx.addIssue({ code: 'custom', path: ['monedaImpacto'], message: 'Indique la moneda' });
    } else if (v.porcentajeImpacto === null) {
      ctx.addIssue({ code: 'custom', path: ['porcentajeImpacto'], message: 'Ingrese el porcentaje de variación sobre la base' });
    }
    if (v.baseAfectada === 'ITEM' && !v.codigoItem) ctx.addIssue({ code: 'custom', path: ['codigoItem'], message: 'Seleccione el ítem afectado' });
  });
export type RiesgoInput = z.input<typeof riesgoSchema>;

/** Parámetros generales del sistema. */
export const parametroSistemaSchema = z.object({ valor: txt(500) });
export const planillaVisualizacionSchema = z.object({ visualizacionMoneda: z.enum(VisualizacionMoneda) });
export const PARAMETROS_SISTEMA = { 'planilla.visualizacion_moneda': VisualizacionMoneda } as const;

// ---------- Unidades y presentación por entidad ----------
export const presentacionSchema = z.object({ nombre: txt(60), abreviatura: txt(15), estado: z.enum(EstadoRegistro).default('ACTIVO') });
export const perfilEntidadSchema = z
  .object({
    codigo: z.string().trim().toUpperCase().min(1).max(20).regex(/^[A-Z0-9_]+$/, 'Solo letras, números y _'),
    nombre: txt(150),
    descripcion: txtOpt(1000),
    fuenteDocumental: txtOpt(500),
    vigenciaDesde: fechaOpt,
    vigenciaHasta: fechaOpt,
    estadoValidacion: z.enum(EstadoValidacionPerfil).default('PENDIENTE_VALIDACION'),
    reglasValidacion: txtOpt(2000),
    estado: z.enum(EstadoRegistro).default('ACTIVO'),
    combinaciones: z
      .array(z.object({ idUnidad: id, idPresentacion: id, predeterminada: z.boolean().default(false) }))
      .max(200)
      .default([]),
  })
  .superRefine((v, ctx) => {
    if (v.vigenciaDesde && v.vigenciaHasta && v.vigenciaHasta < v.vigenciaDesde) ctx.addIssue({ code: 'custom', path: ['vigenciaHasta'], message: 'La vigencia termina antes de empezar' });
    if (v.combinaciones.filter((c) => c.predeterminada).length > 1) ctx.addIssue({ code: 'custom', path: ['combinaciones'], message: 'Solo una combinación puede ser la predeterminada' });
    const claves = v.combinaciones.map((c) => `${c.idUnidad}-${c.idPresentacion}`);
    if (new Set(claves).size !== claves.length) ctx.addIssue({ code: 'custom', path: ['combinaciones'], message: 'Hay combinaciones repetidas' });
    if (v.estadoValidacion === 'VALIDADO' && !v.fuenteDocumental) ctx.addIssue({ code: 'custom', path: ['fuenteDocumental'], message: 'Para marcar el perfil como validado indique la fuente documental' });
  });
export type PerfilEntidadInput = z.input<typeof perfilEntidadSchema>;

export const tipoPolizaSchema = z.object({
  codigo: z.string().trim().toUpperCase().min(1).max(40).regex(/^[A-Z0-9_]+$/, 'Solo letras, números y _'),
  nombre: txt(150),
  descripcion: txtOpt(1000),
  modalidadSugerida: z.enum(ModalidadPoliza),
  baseAseguradaSugerida: pct100Opt(),
  tarifaSugerida: pct100Opt(),
  orden: z.coerce.number().int().min(0).max(9999).default(100),
  estado: z.enum(EstadoRegistro).default('ACTIVO'),
});

export const parametroFiscalSchema = z.object({
  codigo: z.string().trim().toUpperCase().min(1).max(40).regex(/^[A-Z0-9_]+$/, 'Solo letras, números y _'),
  nombre: txt(150),
  tasa: pct100(),
  baseCalculo: txt(60),
  vigenciaDesde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)'),
  observaciones: txtOpt(1000),
});

/** Simulación sin persistir: parte del análisis guardado y aplica cambios. */
export const simularSchema = z.object({
  configuracion: z.record(z.string(), z.unknown()).optional(),
  modoCalculo: z.enum(ModoAnalisis).optional(),
  presupuestoCliente: decimalOpt({ min: 0, max: MAXIMOS.importeFin, escala: 4, positivo: true }).optional(),
  presupuestoIncluyeIva: z.boolean().optional(),
  tipoCambio: decimalStr({ positivo: true, max: MAXIMOS.tipoCambio, escala: 4 }).optional(),
});

export const guardarEscenarioSchema = simularSchema.extend({
  nombreEscenario: txt(200),
  tipoEscenario: z.enum(TipoEscenario).default('OTRO'),
});

// ---------- Gastos indirectos por proyecto ----------
const codigoInd = z.string().trim().toUpperCase().min(1).max(30).regex(/^[A-Z0-9_-]+$/, 'Solo letras, números, - y _');
const horasMes = decimalStr({ min: 0, max: 744, escala: 2, positivo: true });
const horas = decimalStr({ min: 0, max: 100_000, escala: 2 });
const tc = () => decimalOpt({ min: 0, max: MAXIMOS.tipoCambio, escala: 4 });

export const indCategoriaSchema = z.object({
  codigo: codigoInd,
  nombre: txt(150),
  area: z.enum(AreaIndirecto),
  cobertura: z.enum(CoberturaAdministracion).default('NINGUNA'),
  descripcion: txtOpt(1000),
  orden: z.coerce.number().int().min(1).max(999).default(1),
  estado: z.enum(EstadoRegistro).default('ACTIVO'),
});
export const indConceptoSchema = z.object({
  idCategoria: id,
  codigo: codigoInd,
  nombre: txt(200),
  metodo: z.enum(MetodoAsignacionIndirecto),
  tipoGasto: z.enum(TipoGastoIndirecto).default('ESPECIFICO'),
  condicionDefecto: z.enum(CondicionTributariaIndirecto).default('IVA_INCLUIDO'),
  tasaIvaDefecto: pct100Opt(),
  /** Deducible para el impuesto a la renta (sujeto a validación contable; no depende de directo/indirecto). */
  deducibleRenta: z.boolean().default(true),
  descripcion: txtOpt(1000),
  orden: z.coerce.number().int().min(1).max(999).default(1),
  estado: z.enum(EstadoRegistro).default('ACTIVO'),
});
export const departamentoSchema = z.object({ codigo: codigoInd, nombre: txt(150), estado: z.enum(EstadoRegistro).default('ACTIVO') });
export const recursoInternoSchema = z.object({
  codigo: z.string().trim().regex(/^[A-Z0-9][A-Z0-9-]{1,19}$/, 'Código: mayúsculas, dígitos y guiones (2 a 20)').optional(),
  tipo: z.enum(TipoRecurso).default('HUMANO'),
  nombre: txt(200),
  idUnidadMedida: idOpt,
  rubroCosto: z.enum(RubroCosto).optional(),
  condicionIva: z.enum(CondicionIva).optional(),
  tasaIva: decimalStr({ min: 0, max: 100, escala: 2 }).optional(),
  puesto: txtOpt(150),
  idDepartamento: idOpt,
  idCategoria: idOpt,
  idComponente: idOpt,
  observaciones: txtOpt(1000),
  estado: z.enum(EstadoRegistro).default('ACTIVO'),
});
/** Costo laboral del recurso (sensible). Costo por hora = costo laboral mensual total / horas productivas. */
/**
 * Costo de un recurso con su vigencia. Recurso humano: costo laboral mensual total y horas productivas (costo por
 * hora = costo laboral ÷ horas productivas). Otros recursos: costo unitario por su unidad.
 */
export const recursoCostoSchema = z.object({
  vigenteDesde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)'),
  moneda: moneda.default('PYG'),
  costoLaboralMensual: importeFin(true).optional(),
  desglose: z.array(z.object({ concepto: txt(100), importe: importeFin() })).max(20).optional().nullable(),
  horasProductivas: horasMes.optional(),
  costoUnitario: importeFin().optional(),
  observaciones: txtOpt(1000),
});
export const politicaDistribucionSchema = z
  .object({
    idConcepto: id,
    base: z.enum(BaseDistribucionIndirecto),
    porcentaje: pct100Opt(),
    montoPool: importeFinOpt(),
    volumenTotal: importeFinOpt(),
    importe: importeFinOpt(),
    moneda: moneda.default('PYG'),
    vigenteDesde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)'),
    descripcion: txt(2000),
    documentoSustento: txtOpt(500),
  })
  .superRefine((v, ctx) => {
    const falta = (campo: 'porcentaje' | 'montoPool' | 'volumenTotal' | 'importe', msg: string) => {
      if (v[campo] === null || v[campo] === undefined) ctx.addIssue({ code: 'custom', path: [campo], message: msg });
    };
    if (['POOL_PERIODO', 'COSTO_DIRECTO', 'COSTO_HORAS', 'PRECIO_VENTA_NETO'].includes(v.base)) falta('porcentaje', 'Indique el porcentaje de asignación');
    if (v.base === 'POOL_PERIODO' || v.base === 'VOLUMEN_PROYECTOS') falta('montoPool', 'Indique el gasto general del período');
    if (v.base === 'VOLUMEN_PROYECTOS') falta('volumenTotal', 'Indique el volumen total de proyectos del período');
    if (v.base === 'IMPORTE_FIJO') falta('importe', 'Indique el importe fijo por proyecto');
  });

export const gastoHoraSchema = z.object({
  idRecurso: id,
  actividad: txt(300),
  horas: horas,
});
/** Gasto indirecto estimado (etapa de oferta). El importe lo calcula el servidor según el método. */
export const gastoIndirectoSchema = z
  .object({
    idConcepto: id,
    descripcion: txt(500),
    proveedor: txtOpt(200),
    responsable: txtOpt(200),
    moneda: moneda.default('PYG'),
    tipoCambio: tc(),
    condicionTributaria: z.enum(CondicionTributariaIndirecto).optional(),
    tasaIva: pct100Opt(),
    porcentajeAcreditable: pct100Opt(),
    /** Sin valor: el del concepto. */
    deducibleRenta: z.boolean().optional(),
    cantidad: decimalOpt({ min: 0, max: MAXIMOS.cantidad, escala: 4 }),
    precioUnitario: importeFinOpt(),
    monto: importeFinOpt(),
    horas: z.array(gastoHoraSchema).max(100).optional(),
    idPolitica: idOpt,
    /** Distribución manual (base MANUAL) o sin política: importe y su justificación. */
    justificacion: txtOpt(2000),
    observaciones: txtOpt(2000),
  });
export const gastoEditarSchema = gastoIndirectoSchema.partial().extend({ version: z.coerce.number().int().min(0) });

/** Registro del gasto real (etapa de cierre). */
export const gastoRealSchema = z.object({
  version: z.coerce.number().int().min(0),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)'),
  tipoCambio: tc(),
  cantidad: decimalOpt({ min: 0, max: MAXIMOS.cantidad, escala: 4 }),
  precioUnitario: importeFinOpt(),
  monto: importeFinOpt(),
  /** Horas reales por línea (id de la línea de horas o recurso + actividad para una línea nueva). */
  horas: z
    .array(z.object({ idLinea: idOpt, idRecurso: idOpt, actividad: txtOpt(300), horas: horas }))
    .max(100)
    .optional(),
  /** true: costo por hora vigente a la fecha real; false: conserva el costo por hora de la estimación. */
  usarCostoVigente: z.boolean().default(true),
  justificacion: txtOpt(2000),
  observaciones: txtOpt(2000),
});
/** Gasto no previsto (sin estimación): se registra directamente en la etapa real. */
export const gastoNoPrevistoSchema = gastoIndirectoSchema.extend({
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)'),
  justificacion: txt(2000),
});
export const gastoNoEjecutadoSchema = z.object({ version: z.coerce.number().int().min(0), justificacion: txt(2000) });
export const revisionDuplicadoSchema = z.object({ comentario: txt(2000) });
export const documentoIndirectoSchema = z.object({
  etapa: z.enum(['ESTIMACION', 'REAL']),
  tipo: txt(60),
  numero: txtOpt(60),
  fecha: fechaOpt,
});
export const reaperturaIndirectosSchema = z.object({ motivo: txt(1000) });
export type GastoIndirectoInput = z.input<typeof gastoIndirectoSchema>;
