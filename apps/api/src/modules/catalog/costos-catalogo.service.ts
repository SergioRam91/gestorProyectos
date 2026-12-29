import { Injectable } from '@nestjs/common';
import { Prisma, TipoRecurso } from '@prisma/client';
import Decimal from 'decimal.js';
import { convertirAUsd, costoServicioPorRecursos } from '@erp/shared';
import { ReglaNegocio } from '../../common/errores';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { RecursosService } from '../recursos/recursos.service';

/**
 * Recurso hoja de la composición de un servicio por recursos: un recurso del catálogo de recursos o, en las
 * composiciones anteriores a la reingeniería, un componente del catálogo maestro usado como recurso.
 */
export interface HojaRecurso {
  clase: 'RECURSO' | 'COMPONENTE';
  idRecursoInterno: number | null;
  idComponente: number | null;
  /** Vigencia de costo usada (recursos con costo propio). */
  idRecursoCosto: number | null;
  tipoRecurso: TipoRecurso | null;
  codigo: string;
  descripcion: string;
  unidad: string;
  moneda: string;
  /** Costo unitario en la moneda original. */
  costoOriginal: string;
  /** Cantidad del recurso por 1 unidad del servicio raíz (ya multiplicada por los niveles intermedios). */
  cantidad: string;
}

/**
 * Lógica de costos del catálogo: conversión de moneda, costo de servicios por recursos
 * (con anidamiento) y propagación de cambios de costo a los servicios que dependen de un recurso.
 */
@Injectable()
export class CostosCatalogoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly recursos: RecursosService,
  ) {
    // Un nuevo costo de un recurso actualiza el costo de referencia de los servicios que lo usan
    this.recursos.alCambiarCosto((tx, idRecurso, idUsuario) => this.propagarRecurso(tx, idRecurso, idUsuario));
  }

  /** Tipo de cambio de referencia vigente (PYG por 1 USD) o null si no hay ninguno. */
  async tipoCambioReferencia(tx: Tx | PrismaService = this.prisma, aFecha?: Date) {
    const tc = await tx.tipoCambio.findFirst({
      where: { monedaOrigen: 'USD', monedaDestino: 'PYG', ...(aFecha ? { fecha: { lte: aFecha } } : {}) },
      orderBy: { fecha: 'desc' },
    });
    return tc ? { valor: tc.valor.toString(), fecha: tc.fecha } : null;
  }

  /**
   * Recorre la composición de un servicio y devuelve sus recursos hoja agregados. Los recursos del catálogo de
   * recursos son siempre hojas; los servicios anidados de composiciones anteriores se aplanan.
   */
  async hojas(tx: Tx | PrismaService, idServicio: number, en: Date = new Date()): Promise<HojaRecurso[]> {
    const aristas = await tx.$queryRaw<{ id_servicio: number; id_recurso: number | null; id_recurso_interno: number | null; cantidad: Prisma.Decimal; orden: number; id: number }[]>`
      WITH RECURSIVE arbol AS (
        SELECT id_servicio_recurso AS id, id_servicio, id_recurso, id_recurso_interno, cantidad, orden, 1 AS nivel
          FROM servicio_recurso WHERE id_servicio = ${idServicio}
        UNION ALL
        SELECT sr.id_servicio_recurso, sr.id_servicio, sr.id_recurso, sr.id_recurso_interno, sr.cantidad, sr.orden, a.nivel + 1
          FROM servicio_recurso sr JOIN arbol a ON sr.id_servicio = a.id_recurso
         WHERE a.nivel < 20
      )
      SELECT DISTINCT id, id_servicio, id_recurso, id_recurso_interno, cantidad, orden FROM arbol ORDER BY orden, id`;
    const idsComp = [...new Set(aristas.flatMap((a) => [a.id_servicio, a.id_recurso]).filter((x): x is number => x !== null))];
    const comps = await tx.componente.findMany({ where: { id: { in: idsComp } }, include: { unidadMedida: true } });
    const porId = new Map(comps.map((c) => [c.id, c]));
    const idsRec = [...new Set(aristas.map((a) => a.id_recurso_interno).filter((x): x is number => x !== null))];
    const recs = await tx.recursoInterno.findMany({ where: { id: { in: idsRec } }, include: { unidadMedida: true } });
    const recPorId = new Map(recs.map((r) => [r.id, r]));
    const hijos = new Map<number, { idComponente: number | null; idRecurso: number | null; cantidad: Decimal }[]>();
    for (const a of aristas) {
      const l = hijos.get(a.id_servicio) ?? [];
      l.push({ idComponente: a.id_recurso, idRecurso: a.id_recurso_interno, cantidad: new Decimal(a.cantidad.toString()) });
      hijos.set(a.id_servicio, l);
    }
    const acumulado = new Map<string, { idComponente: number | null; idRecurso: number | null; cantidad: Decimal }>();
    const sumar = (clave: string, idComponente: number | null, idRecurso: number | null, q: Decimal) => {
      const x = acumulado.get(clave);
      if (x) x.cantidad = x.cantidad.add(q);
      else acumulado.set(clave, { idComponente, idRecurso, cantidad: q });
    };
    const visitar = (id: number, factor: Decimal, profundidad: number) => {
      if (profundidad > 20) throw new ReglaNegocio('Estructura de servicios demasiado profunda o circular');
      for (const h of hijos.get(id) ?? []) {
        const q = factor.mul(h.cantidad);
        if (h.idRecurso !== null) {
          sumar(`R${h.idRecurso}`, null, h.idRecurso, q);
          continue;
        }
        const c = porId.get(h.idComponente!)!;
        if (c.tipoComponente === 'SERVICIO' && c.modoCosto === 'POR_RECURSOS') visitar(c.id, q, profundidad + 1);
        else sumar(`C${c.id}`, c.id, null, q);
      }
    };
    visitar(idServicio, new Decimal(1), 0);
    const hojas: HojaRecurso[] = [];
    for (const h of acumulado.values()) {
      if (h.idRecurso !== null) {
        const r = recPorId.get(h.idRecurso)!;
        if (r.estado !== 'ACTIVO') throw new ReglaNegocio(`El recurso ${r.codigo} · ${r.nombre} está inactivo`, 'RECURSO_INACTIVO');
        const costo = await this.recursos.costoUnitario(tx, r.id, en);
        hojas.push({
          clase: 'RECURSO',
          idRecursoInterno: r.id,
          idComponente: null,
          idRecursoCosto: costo.idRecursoCosto,
          tipoRecurso: r.tipo,
          codigo: r.codigo,
          descripcion: r.nombre,
          unidad: r.unidadMedida?.abreviatura ?? 'u',
          moneda: costo.moneda,
          costoOriginal: costo.costoUnitario,
          cantidad: h.cantidad.toFixed(4),
        });
      } else {
        const c = porId.get(h.idComponente!)!;
        hojas.push({
          clase: 'COMPONENTE',
          idRecursoInterno: null,
          idComponente: c.id,
          idRecursoCosto: null,
          tipoRecurso: null,
          codigo: c.codigoComponente,
          descripcion: c.descripcion,
          unidad: c.unidadMedida.abreviatura,
          moneda: c.monedaReferencia,
          costoOriginal: c.costoUnitarioReferencia.toString(),
          cantidad: h.cantidad.toFixed(4),
        });
      }
    }
    return hojas;
  }

  /** Costo unitario USD de un servicio por recursos usando un tipo de cambio dado. */
  async costoServicioUsd(tx: Tx | PrismaService, idServicio: number, tipoCambio: string | null) {
    const hojas = await this.hojas(tx, idServicio);
    const detalle = hojas.map((h) => {
      if (h.moneda !== 'USD' && !tipoCambio) {
        throw new ReglaNegocio(
          'Hay recursos cotizados en guaraníes: registre un tipo de cambio de referencia para calcular el costo del servicio',
          'TC_REQUERIDO',
        );
      }
      return { ...h, costoUsd: convertirAUsd(h.costoOriginal, h.moneda, tipoCambio ?? '1') };
    });
    return {
      costoUnitarioUsd: costoServicioPorRecursos(detalle.map((d) => ({ cantidad: d.cantidad, costoUnitarioUsd: d.costoUsd }))),
      detalle,
    };
  }

  /**
   * Recalcula y guarda el costo de referencia de un servicio por recursos (en USD) y registra
   * el cambio en el historial de precios.
   */
  async recalcularServicio(tx: Tx, idServicio: number, idUsuario: number) {
    const servicio = await tx.componente.findUniqueOrThrow({ where: { id: idServicio } });
    if (servicio.modoCosto !== 'POR_RECURSOS') return;
    const tc = await this.tipoCambioReferencia(tx);
    const { costoUnitarioUsd } = await this.costoServicioUsd(tx, idServicio, tc?.valor ?? null);
    const nuevo = new Decimal(costoUnitarioUsd);
    if (servicio.monedaReferencia === 'USD' && nuevo.eq(servicio.costoUnitarioReferencia.toString())) return;
    await tx.componente.update({
      where: { id: idServicio },
      data: { costoUnitarioReferencia: costoUnitarioUsd, monedaReferencia: 'USD' },
    });
    await tx.historialPrecio.create({
      data: {
        idComponente: idServicio,
        costoAnterior: servicio.costoUnitarioReferencia,
        costoNuevo: costoUnitarioUsd,
        moneda: 'USD',
        origen: 'RECALCULO_RECURSOS',
        idUsuario,
      },
    });
  }

  /** Recalcula todos los servicios que (directa o indirectamente) usan el componente. */
  async propagarCambio(tx: Tx, idComponente: number, idUsuario: number) {
    // Incluye los servicios que usan un recurso del catálogo de recursos que referencia al componente
    const ancestros = await tx.$queryRaw<{ id: number }[]>`
      WITH RECURSIVE asc_(id, nivel) AS (
        SELECT id_servicio, 1 FROM servicio_recurso
         WHERE id_recurso = ${idComponente}
            OR id_recurso_interno IN (SELECT id_recurso FROM recurso_interno WHERE id_componente = ${idComponente})
        UNION
        SELECT sr.id_servicio, a.nivel + 1 FROM servicio_recurso sr JOIN asc_ a ON sr.id_recurso = a.id WHERE a.nivel < 20
      )
      SELECT DISTINCT id FROM asc_`;
    for (const a of ancestros) await this.recalcularServicio(tx, a.id, idUsuario);
    return ancestros.length;
  }

  /**
   * Recalcula los servicios que usan un recurso del catálogo de recursos (nuevo costo vigente). Un servicio que no
   * puede recalcularse ahora (p. ej. falta el tipo de cambio de referencia) conserva su costo y se informa.
   */
  async propagarRecurso(tx: Tx, idRecurso: number, idUsuario: number) {
    const directos = await tx.servicioRecurso.findMany({ where: { idRecursoInterno: idRecurso }, select: { idServicio: true } });
    const pendientes: string[] = [];
    for (const { idServicio } of directos) {
      try {
        await this.recalcularServicio(tx, idServicio, idUsuario);
        await this.propagarCambio(tx, idServicio, idUsuario);
      } catch (e) {
        if (!(e instanceof ReglaNegocio)) throw e;
        pendientes.push(e.message);
      }
    }
    return { servicios: directos.length, pendientes };
  }

  /** Verificación amigable de ciclos antes de tocar la BD (el trigger es la red de seguridad). */
  async generaCiclo(tx: Tx | PrismaService, idServicio: number, idRecursos: number[]) {
    for (const idRecurso of idRecursos) {
      if (idRecurso === idServicio) return idRecurso;
      const r = await tx.$queryRaw<{ ciclo: boolean }[]>`
        WITH RECURSIVE d(id) AS (
          SELECT ${idRecurso}::int
          UNION
          SELECT sr.id_recurso FROM servicio_recurso sr JOIN d ON sr.id_servicio = d.id
        )
        SELECT EXISTS (SELECT 1 FROM d WHERE id = ${idServicio}) AS ciclo`;
      if (r[0]?.ciclo) return idRecurso;
    }
    return null;
  }
}
