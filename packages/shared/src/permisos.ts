/**
 * Catálogo de permisos del sistema. Formato: modulo.recurso.accion
 *
 * soloGlobal = true  → solo lo otorgan los roles GLOBALES del usuario.
 * soloGlobal = false → puede otorgarlo también un rol asignado dentro de un proyecto.
 *
 * Regla de resolución (ver apps/api/src/modules/security/permisos.resolver.ts):
 *   - ADMINISTRADOR global → todos los permisos.
 *   - Ruta con proyecto P   → permisos globales ∪ permisos de los roles del usuario en P.
 *   - Ruta sin proyecto     → permisos globales ∪ permisos no-soloGlobal de cualquier rol de proyecto.
 */
export interface DefinicionPermiso {
  codigo: string;
  descripcion: string;
  soloGlobal: boolean;
}

const p = (codigo: string, descripcion: string, soloGlobal = true): DefinicionPermiso => ({
  codigo,
  descripcion,
  soloGlobal,
});

export const PERMISOS: DefinicionPermiso[] = [
  // Core
  p('core.empresa.ver', 'Consultar empresas', false),
  p('core.empresa.crear', 'Crear empresas'),
  p('core.empresa.editar', 'Editar empresas'),
  p('core.empresa.eliminar', 'Desactivar empresas'),
  p('core.proyecto.ver', 'Consultar proyectos (global: todos; en proyecto: ese proyecto)', false),
  p('core.proyecto.crear', 'Crear proyectos'),
  p('core.proyecto.editar', 'Editar proyectos', false),
  p('core.proyecto.asignar_miembros', 'Asignar usuarios y roles a un proyecto', false),
  p('core.venta.ver', 'Consultar ventas y licitaciones', false),
  p('core.venta.crear', 'Crear ventas y licitaciones'),
  p('core.venta.editar', 'Editar ventas y licitaciones'),
  p('core.entidad.administrar', 'Administrar entidades licitantes y tipos de venta'),
  // Catálogo
  p('catalogo.componente.ver', 'Consultar el catálogo de componentes', false),
  p('catalogo.componente.crear', 'Crear componentes'),
  p('catalogo.componente.editar', 'Editar componentes'),
  p('catalogo.componente.eliminar', 'Desactivar componentes'),
  p('catalogo.componente.importar', 'Importar componentes desde Excel/CSV'),
  p('catalogo.componente.exportar', 'Exportar el catálogo', false),
  p('catalogo.precio.editar', 'Registrar precios por distribuidor y costo de referencia'),
  p('catalogo.historial.ver', 'Consultar trazabilidad histórica de costos', false),
  p('catalogo.recurso.administrar', 'Administrar el catálogo de recursos (humanos, operativos, técnicos y materiales) y sus costos no laborales'),
  p('catalogo.maestros.administrar', 'Administrar marcas, unidades, distribuidores, países y tipos de cambio'),
  // Costeo
  p('costeo.planilla.ver', 'Consultar planillas de costos', false),
  p('costeo.planilla.crear', 'Crear planillas, versiones y duplicados', false),
  p('costeo.planilla.editar', 'Editar planillas en borrador', false),
  p('costeo.planilla.modificar_costo', 'Modificar el costo unitario aplicado en una planilla', false),
  p('costeo.planilla.enviar_revision', 'Enviar planillas a revisión y devolverlas a borrador', false),
  p('costeo.planilla.aprobar', 'Aprobar planillas', false),
  p('costeo.planilla.anular', 'Anular planillas', false),
  p('costeo.planilla.exportar', 'Exportar planillas a Excel y PDF', false),
  p('costeo.bases.administrar', 'Administrar bases de cálculo de costos administrativos (modelo anterior)'),
  // Análisis financiero
  p('finanzas.analisis.ver', 'Consultar análisis financieros', false),
  p('finanzas.analisis.editar', 'Crear y editar análisis financieros, pólizas y escenarios', false),
  p('finanzas.analisis.aprobar', 'Aprobar y anular análisis financieros', false),
  p('finanzas.configuracion.administrar', 'Administrar la configuración financiera predeterminada, parámetros fiscales y tipos de póliza'),
  // Gastos indirectos por proyecto
  p('indirectos.ver', 'Consultar los gastos indirectos del proyecto (estimados, reales y comparación)', false),
  p('indirectos.registrar.administracion', 'Registrar gastos indirectos de administración del proyecto', false),
  p('indirectos.registrar.legal', 'Registrar gastos indirectos legales', false),
  p('indirectos.registrar.preventa', 'Registrar gastos indirectos de preventa e ingeniería', false),
  p('indirectos.registrar.estructura', 'Registrar gastos indirectos de estructura y soporte corporativo', false),
  p('indirectos.cerrar', 'Revisar duplicaciones, cerrar y reabrir los gastos indirectos de un proyecto', false),
  p('indirectos.configurar', 'Administrar categorías, conceptos, departamentos y recursos internos'),
  p('indirectos.politica.aprobar', 'Crear y aprobar políticas de distribución de gastos generales'),
  p('indirectos.costo_laboral.ver', 'Ver y registrar el costo laboral de los recursos internos (dato sensible)'),
  p('indirectos.reporte.ver', 'Consultar el consolidado de gastos indirectos de todos los proyectos'),
  // Transversales
  p('dashboard.ver', 'Ver el dashboard general', false),
  p('auditoria.ver', 'Consultar auditoría'),
  p('seguridad.usuario.administrar', 'Administrar usuarios, MFA y sesiones'),
  p('seguridad.rol.administrar', 'Administrar roles y permisos'),
];

export type CodigoPermiso = (typeof PERMISOS)[number]['codigo'];

export function moduloDePermiso(codigo: string): string {
  return codigo.split('.')[0];
}

export const ROL_ADMIN = 'ADMINISTRADOR';

export interface DefinicionRol {
  codigo: string;
  nombre: string;
  descripcion: string;
  permisos: string[] | '*';
}

const LECTURA = [
  'core.empresa.ver',
  'core.proyecto.ver',
  'core.venta.ver',
  'catalogo.componente.ver',
  'catalogo.componente.exportar',
  'catalogo.historial.ver',
  'costeo.planilla.ver',
  'costeo.planilla.exportar',
  'finanzas.analisis.ver',
  'indirectos.ver',
  'dashboard.ver',
];

export const ROLES_INICIALES: DefinicionRol[] = [
  {
    codigo: ROL_ADMIN,
    nombre: 'Administrador',
    descripcion: 'Acceso total al sistema, independientemente de la asignación a proyectos.',
    permisos: '*',
  },
  {
    codigo: 'GERENCIA',
    nombre: 'Gerencia',
    descripcion: 'Supervisión comercial y económica. Aprueba y anula planillas.',
    permisos: [
      ...LECTURA,
      'core.empresa.crear',
      'core.empresa.editar',
      'core.proyecto.crear',
      'core.proyecto.editar',
      'core.proyecto.asignar_miembros',
      'core.venta.crear',
      'core.venta.editar',
      'costeo.planilla.aprobar',
      'costeo.planilla.anular',
      'finanzas.analisis.editar',
      'finanzas.analisis.aprobar',
      'finanzas.configuracion.administrar',
      'indirectos.cerrar',
      'indirectos.configurar',
      'catalogo.recurso.administrar',
      'indirectos.politica.aprobar',
      'indirectos.costo_laboral.ver',
      'indirectos.reporte.ver',
      'auditoria.ver',
    ],
  },
  {
    codigo: 'COORDINADOR_PROYECTO',
    nombre: 'Coordinador de proyecto',
    descripcion: 'Coordina el proyecto, su equipo y el costeo. Puede aprobar planillas.',
    permisos: [
      ...LECTURA,
      'core.empresa.crear',
      'core.empresa.editar',
      'core.proyecto.crear',
      'core.proyecto.editar',
      'core.proyecto.asignar_miembros',
      'core.venta.crear',
      'core.venta.editar',
      'catalogo.componente.crear',
      'catalogo.componente.editar',
      'catalogo.recurso.administrar',
      'catalogo.componente.importar',
      'catalogo.precio.editar',
      'costeo.planilla.crear',
      'costeo.planilla.editar',
      'costeo.planilla.modificar_costo',
      'costeo.planilla.enviar_revision',
      'costeo.planilla.aprobar',
      'finanzas.analisis.editar',
      'finanzas.analisis.aprobar',
      'indirectos.registrar.administracion',
      'indirectos.registrar.legal',
      'indirectos.registrar.preventa',
      'indirectos.registrar.estructura',
      'indirectos.cerrar',
    ],
  },
  {
    codigo: 'INGENIERO_PREVENTA',
    nombre: 'Ingeniero de preventa',
    descripcion: 'Diseña la solución técnica y elabora las planillas de costos.',
    permisos: [
      ...LECTURA,
      'catalogo.componente.crear',
      'catalogo.componente.editar',
      'catalogo.recurso.administrar',
      'catalogo.componente.importar',
      'catalogo.precio.editar',
      'costeo.planilla.crear',
      'costeo.planilla.editar',
      'costeo.planilla.modificar_costo',
      'costeo.planilla.enviar_revision',
      'finanzas.analisis.editar',
      'indirectos.registrar.preventa',
    ],
  },
  {
    codigo: 'ASESOR_COMERCIAL',
    nombre: 'Asesor comercial',
    descripcion: 'Gestiona clientes, oportunidades y procesos de venta.',
    permisos: [
      ...LECTURA,
      'core.empresa.crear',
      'core.empresa.editar',
      'core.proyecto.crear',
      'core.proyecto.editar',
      'core.venta.crear',
      'core.venta.editar',
      'finanzas.analisis.editar',
    ],
  },
  {
    codigo: 'ADMINISTRACION',
    nombre: 'Administración',
    descripcion: 'Registra los gastos indirectos de administración y de estructura de los proyectos.',
    permisos: [...LECTURA, 'indirectos.registrar.administracion', 'indirectos.registrar.estructura'],
  },
  {
    codigo: 'LEGAL',
    nombre: 'Legal',
    descripcion: 'Registra los gastos indirectos legales de los proyectos.',
    permisos: [...LECTURA, 'indirectos.registrar.legal'],
  },
];

/** Permiso de registro de gastos indirectos por área. */
export const PERMISO_REGISTRO_INDIRECTO: Record<'ADMINISTRACION' | 'LEGAL' | 'PREVENTA_INGENIERIA' | 'ESTRUCTURA', string> = {
  ADMINISTRACION: 'indirectos.registrar.administracion',
  LEGAL: 'indirectos.registrar.legal',
  PREVENTA_INGENIERIA: 'indirectos.registrar.preventa',
  ESTRUCTURA: 'indirectos.registrar.estructura',
};
