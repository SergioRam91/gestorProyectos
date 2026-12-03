import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import { NoEncontrado } from '../../common/errores';
import { PermisosService } from '../security/permisos.service';
import { PrismaService } from '../../prisma/prisma.service';

/** Fila de la vista v_historial_costo_componente. */
interface FilaUso {
  id_item_componente: number;
  id_componente: number;
  codigo_snapshot: string;
  descripcion_snapshot: string;
  marca_snapshot: string | null;
  modelo_snapshot: string | null;
  id_distribuidor: number | null;
  distribuidor_snapshot: string | null;
  cantidad: Prisma.Decimal;
  unidad_medida_snapshot: string;
  moneda_original: string;
  costo_unitario_original: Prisma.Decimal;
  costo_unitario_usd: Prisma.Decimal;
  moneda_catalogo: string;
  costo_unitario_catalogo: Prisma.Decimal;
  costo_modificado: boolean;
  registro_oportunidad: boolean;
  numero_registro: string | null;
  costo_total_usd: Prisma.Decimal;
  fecha_costo: Date;
  id_item: number;
  codigo_item: string;
  item_descripcion: string;
  estado_item: string;
  id_planilla: number;
  codigo_planilla: string;
  version: number;
  estado_planilla: string;
  tipo_cambio: Prisma.Decimal;
  fecha_planilla: Date;
  fecha_aprobacion: Date | null;
  id_proyecto: number;
  codigo_proyecto: string;
  proyecto_nombre: string;
  estado_proyecto: string;
  id_empresa: number;
  empresa: string;
  id_venta: number | null;
  venta_nombre: string | null;
  tipo_venta: string | null;
  entidad_licitante: string | null;
  acompanantes: { idComponente: number; codigo: string; descripcion: string; tipo: string; cantidad: string; costoUnitarioUsd: string }[];
}

const ESTADOS_APROBADOS = ['APROBADA', 'REEMPLAZADA'];

const n = (d: Prisma.Decimal | Decimal | string | number) => new Decimal(d.toString());

/**
 * Motor de costos históricos y trazabilidad de precios.
 *
 * Para un componente del catálogo responde:
 *  - Cuánto costó en cada proyecto y planilla (costo aplicado y costo de catálogo de ese momento).
 *  - Qué distribuidor lo suministró.
 *  - Qué precio tenía en una fecha determinada (historial de precios).
 *  - Con qué otros componentes se cotizó en el mismo ítem (ej. FortiGate + FortiCare).
 *  - Qué costo se utilizó en las planillas aprobadas.
 *  - Margen de la propuesta comercial: se completará cuando exista ese módulo.
 */
@Injectable()
export class TrazabilidadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permisos: PermisosService,
  ) {}

  async historialComponente(idComponente: number, opciones: { soloAprobadas: boolean; fecha?: string }, idUsuario: number) {
    const visibles = await this.permisos.idsProyectosVisibles(idUsuario);
    const comp = await this.prisma.componente.findUnique({
      where: { id: idComponente },
      include: { marca: true, unidadMedida: true },
    });
    if (!comp) throw new NoEncontrado('Componente', idComponente);

    const filas = await this.prisma.$queryRaw<FilaUso[]>`
      SELECT * FROM v_historial_costo_componente
       WHERE id_componente = ${idComponente}
       ORDER BY fecha_costo DESC, id_item_componente DESC`;

    // DEF-002: sin visión global solo se ven los usos en proyectos propios
    const validas = filas.filter(
      (f) =>
        f.estado_planilla !== 'ANULADA' &&
        (!opciones.soloAprobadas || ESTADOS_APROBADOS.includes(f.estado_planilla)) &&
        (!visibles || visibles.includes(f.id_proyecto)),
    );

    // Una nueva versión copia las líneas de la anterior: para las estadísticas se toma, por
    // cada serie de planilla, solo la versión más reciente considerada (evita contar duplicados).
    const ultimaVersion = new Map<string, number>();
    for (const f of validas) {
      const k = `${f.id_proyecto}|${f.codigo_planilla}`;
      ultimaVersion.set(k, Math.max(ultimaVersion.get(k) ?? 0, f.version));
    }
    const representativas = validas.filter((f) => ultimaVersion.get(`${f.id_proyecto}|${f.codigo_planilla}`) === f.version);

    const costos = representativas.map((f) => n(f.costo_unitario_usd));
    const cantidadTotal = representativas.reduce((a, f) => a.add(n(f.cantidad)), new Decimal(0));
    const ponderado = cantidadTotal.gt(0)
      ? representativas.reduce((a, f) => a.add(n(f.cantidad).mul(n(f.costo_unitario_usd))), new Decimal(0)).div(cantidadTotal)
      : null;
    const masReciente = representativas[0];
    const ultimaAprobada = filas.find((f) => f.estado_planilla === 'APROBADA');

    // Por distribuidor
    const porDistribuidor = new Map<string, { usos: number; min: Decimal; max: Decimal; ultimo: Decimal; ultimaFecha: Date }>();
    for (const f of representativas) {
      const k = f.distribuidor_snapshot ?? 'Sin distribuidor (costo de referencia)';
      const c = n(f.costo_unitario_usd);
      const a = porDistribuidor.get(k);
      if (!a) porDistribuidor.set(k, { usos: 1, min: c, max: c, ultimo: c, ultimaFecha: f.fecha_costo });
      else {
        a.usos++;
        a.min = Decimal.min(a.min, c);
        a.max = Decimal.max(a.max, c);
        if (f.fecha_costo > a.ultimaFecha) {
          a.ultimo = c;
          a.ultimaFecha = f.fecha_costo;
        }
      }
    }

    // Componentes que lo acompañaron en el mismo ítem
    const acompanantes = new Map<string, { codigo: string; descripcion: string; tipo: string; veces: number }>();
    for (const f of representativas) {
      for (const a of f.acompanantes) {
        const x = acompanantes.get(a.codigo);
        if (x) x.veces++;
        else acompanantes.set(a.codigo, { codigo: a.codigo, descripcion: a.descripcion, tipo: a.tipo, veces: 1 });
      }
    }

    return {
      componente: {
        id: comp.id,
        codigo: comp.codigoComponente,
        descripcion: comp.descripcion,
        tipo: comp.tipoComponente,
        marca: comp.marca?.nombre ?? null,
        modelo: comp.modelo,
        unidad: comp.unidadMedida.abreviatura,
        costoReferenciaActual: comp.costoUnitarioReferencia.toString(),
        monedaReferencia: comp.monedaReferencia,
      },
      resumen: {
        usos: representativas.length,
        proyectos: new Set(representativas.map((f) => f.id_proyecto)).size,
        empresas: new Set(representativas.map((f) => f.id_empresa)).size,
        cantidadTotal: cantidadTotal.toFixed(4),
        costoMinimoUsd: costos.length ? Decimal.min(...costos).toFixed(6) : null,
        costoMaximoUsd: costos.length ? Decimal.max(...costos).toFixed(6) : null,
        costoPromedioPonderadoUsd: ponderado?.toFixed(6) ?? null,
        ultimoCostoUsd: masReciente ? n(masReciente.costo_unitario_usd).toFixed(6) : null,
        ultimoUso: masReciente?.fecha_costo ?? null,
        conRegistroOportunidad: representativas.filter((f) => f.registro_oportunidad).length,
        conCostoModificado: representativas.filter((f) => f.costo_modificado).length,
        ultimaAprobada: ultimaAprobada
          ? {
              costoUnitarioUsd: n(ultimaAprobada.costo_unitario_usd).toFixed(6),
              proyecto: ultimaAprobada.codigo_proyecto,
              planilla: `${ultimaAprobada.codigo_planilla} v${ultimaAprobada.version}`,
              fechaAprobacion: ultimaAprobada.fecha_aprobacion,
            }
          : null,
      },
      porDistribuidor: [...porDistribuidor.entries()]
        .map(([distribuidor, a]) => ({
          distribuidor,
          usos: a.usos,
          costoMinimoUsd: a.min.toFixed(6),
          costoMaximoUsd: a.max.toFixed(6),
          ultimoCostoUsd: a.ultimo.toFixed(6),
          ultimaFecha: a.ultimaFecha,
        }))
        .sort((a, b) => b.usos - a.usos),
      acompanantes: [...acompanantes.values()]
        .map((a) => ({ ...a, porcentaje: representativas.length ? Math.round((a.veces / representativas.length) * 100) : 0 }))
        .sort((a, b) => b.veces - a.veces),
      usos: validas.map((f) => ({
        idItemComponente: f.id_item_componente,
        fechaCosto: f.fecha_costo,
        proyecto: { id: f.id_proyecto, codigo: f.codigo_proyecto, nombre: f.proyecto_nombre, estado: f.estado_proyecto },
        empresa: { id: f.id_empresa, nombre: f.empresa },
        venta: f.id_venta ? { id: f.id_venta, nombre: f.venta_nombre, tipo: f.tipo_venta, entidad: f.entidad_licitante } : null,
        planilla: {
          id: f.id_planilla,
          codigo: f.codigo_planilla,
          version: f.version,
          estado: f.estado_planilla,
          tipoCambio: f.tipo_cambio.toString(),
          fechaAprobacion: f.fecha_aprobacion,
          esUltimaVersion: ultimaVersion.get(`${f.id_proyecto}|${f.codigo_planilla}`) === f.version,
        },
        item: { id: f.id_item, codigo: f.codigo_item, descripcion: f.item_descripcion, estado: f.estado_item },
        distribuidor: f.distribuidor_snapshot,
        cantidad: f.cantidad.toString(),
        unidad: f.unidad_medida_snapshot,
        monedaOriginal: f.moneda_original,
        costoUnitarioOriginal: f.costo_unitario_original.toString(),
        costoUnitarioUsd: f.costo_unitario_usd.toString(),
        costoCatalogo: { moneda: f.moneda_catalogo, costo: f.costo_unitario_catalogo.toString() },
        costoModificado: f.costo_modificado,
        registroOportunidad: f.registro_oportunidad,
        numeroRegistro: f.numero_registro,
        costoTotalUsd: f.costo_total_usd.toString(),
        acompanantes: f.acompanantes,
        // Se completará cuando exista el módulo Propuesta comercial
        margenPropuesta: null,
      })),
      precioEnFecha: opciones.fecha ? await this.precioEnFecha(idComponente, opciones.fecha) : null,
      serieTemporal: await this.serieTemporal(idComponente, validas),
      margen: {
        disponible: false,
        nota: 'El margen aplicado se registrará en el módulo Propuesta comercial (pendiente de implementación).',
      },
    };
  }

  /** Precio de referencia y por distribuidor vigente en una fecha (último registro del historial ≤ fecha). */
  async precioEnFecha(idComponente: number, fecha: string) {
    const hasta = new Date(`${fecha}T23:59:59.999Z`);
    const filas = await this.prisma.$queryRaw<
      { id_distribuidor: number | null; distribuidor: string | null; costo_nuevo: Prisma.Decimal; moneda: string; fecha_hora: Date; origen: string }[]
    >`
      SELECT DISTINCT ON (h.id_distribuidor) h.id_distribuidor, d.razon_social AS distribuidor, h.costo_nuevo, h.moneda, h.fecha_hora, h.origen
        FROM historial_precio h LEFT JOIN distribuidor d ON d.id_distribuidor = h.id_distribuidor
       WHERE h.id_componente = ${idComponente} AND h.fecha_hora <= ${hasta}
       ORDER BY h.id_distribuidor NULLS FIRST, h.fecha_hora DESC`;
    const usoMasCercano = await this.prisma.$queryRaw<{ costo_unitario_usd: Prisma.Decimal; codigo_proyecto: string; fecha_costo: Date }[]>`
      SELECT costo_unitario_usd, codigo_proyecto, fecha_costo FROM v_historial_costo_componente
       WHERE id_componente = ${idComponente} AND fecha_costo <= ${hasta} AND estado_planilla <> 'ANULADA'
       ORDER BY fecha_costo DESC LIMIT 1`;
    return {
      fecha,
      referencia: filas.find((f) => f.id_distribuidor === null) ?? null,
      distribuidores: filas.filter((f) => f.id_distribuidor !== null),
      ultimoUsoEnPlanilla: usoMasCercano[0] ?? null,
    };
  }

  private async serieTemporal(idComponente: number, usos: FilaUso[]) {
    const precios = await this.prisma.historialPrecio.findMany({
      where: { idComponente },
      orderBy: { fechaHora: 'asc' },
      include: { distribuidor: { select: { razonSocial: true } } },
    });
    return {
      historialPrecios: precios.map((p) => ({
        fecha: p.fechaHora,
        costo: p.costoNuevo.toString(),
        moneda: p.moneda,
        distribuidor: p.distribuidor?.razonSocial ?? null,
        origen: p.origen,
      })),
      usosEnPlanillas: [...usos]
        .reverse()
        .map((u) => ({ fecha: u.fecha_costo, costoUsd: u.costo_unitario_usd.toString(), proyecto: u.codigo_proyecto, estado: u.estado_planilla })),
    };
  }

  /** Buscador global: componentes con historial de uso y su rango de costos. */
  async buscar(q: string | undefined, idUsuario: number, limite = 50) {
    const patron = q ? `%${q}%` : '%';
    const visibles = await this.permisos.idsProyectosVisibles(idUsuario);
    const todos = visibles === null;
    const ids = visibles ?? [];
    return this.prisma.$queryRaw<
      {
        id_componente: number;
        codigo: string;
        descripcion: string;
        tipo: string;
        proyectos: number;
        usos: number;
        costo_min: Prisma.Decimal;
        costo_max: Prisma.Decimal;
        ultimo_uso: Date;
      }[]
    >`
      SELECT c.id_componente, c.codigo_componente AS codigo, c.descripcion, c.tipo_componente AS tipo,
             count(DISTINCT v.id_proyecto)::int AS proyectos, count(*)::int AS usos,
             min(v.costo_unitario_usd) AS costo_min, max(v.costo_unitario_usd) AS costo_max, max(v.fecha_costo) AS ultimo_uso
        FROM v_historial_costo_componente v
        JOIN componente c ON c.id_componente = v.id_componente
       WHERE v.estado_planilla <> 'ANULADA'
         AND (${todos} OR v.id_proyecto = ANY(${ids}::int[]))
         AND (c.codigo_componente ILIKE ${patron} OR c.descripcion ILIKE ${patron} OR coalesce(c.modelo, '') ILIKE ${patron})
       GROUP BY c.id_componente
       ORDER BY max(v.fecha_costo) DESC
       LIMIT ${limite}`;
  }
}
