import { Injectable } from '@nestjs/common';
import { Componente, Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import { convertirAUsd, costoServicioPorRecursos } from '@erp/shared';
import { ReglaNegocio } from '../../common/errores';
import { PrismaService, Tx } from '../../prisma/prisma.service';

export interface HojaRecurso {
  componente: Componente & { unidadMedida: { abreviatura: string } };
  /** Cantidad del recurso por 1 unidad del servicio raíz (ya multiplicada por los niveles intermedios). */
  cantidad: string;
}

/**
 * Lógica de costos del catálogo: conversión de moneda, costo de servicios por recursos
 * (con anidamiento) y propagación de cambios de costo a los servicios que dependen de un recurso.
 */
@Injectable()
export class CostosCatalogoService {
  constructor(private readonly prisma: PrismaService) {}

  /** Tipo de cambio de referencia vigente (PYG por 1 USD) o null si no hay ninguno. */
  async tipoCambioReferencia(tx: Tx | PrismaService = this.prisma, aFecha?: Date) {
    const tc = await tx.tipoCambio.findFirst({
      where: { monedaOrigen: 'USD', monedaDestino: 'PYG', ...(aFecha ? { fecha: { lte: aFecha } } : {}) },
      orderBy: { fecha: 'desc' },
    });
    return tc ? { valor: tc.valor.toString(), fecha: tc.fecha } : null;
  }

  /** Recorre el árbol de un servicio y devuelve sus recursos hoja agregados (sin servicios intermedios). */
  async hojas(tx: Tx | PrismaService, idServicio: number): Promise<HojaRecurso[]> {
    const aristas = await tx.$queryRaw<{ id_servicio: number; id_recurso: number; cantidad: Prisma.Decimal }[]>`
      WITH RECURSIVE arbol AS (
        SELECT id_servicio, id_recurso, cantidad, 1 AS nivel FROM servicio_recurso WHERE id_servicio = ${idServicio}
        UNION ALL
        SELECT sr.id_servicio, sr.id_recurso, sr.cantidad, a.nivel + 1
          FROM servicio_recurso sr JOIN arbol a ON sr.id_servicio = a.id_recurso
         WHERE a.nivel < 20
      )
      SELECT DISTINCT id_servicio, id_recurso, cantidad FROM arbol`;
    const ids = [...new Set(aristas.flatMap((a) => [a.id_servicio, a.id_recurso]))];
    const comps = await tx.componente.findMany({ where: { id: { in: ids } }, include: { unidadMedida: true } });
    const porId = new Map(comps.map((c) => [c.id, c]));
    const hijos = new Map<number, { id: number; cantidad: Decimal }[]>();
    for (const a of aristas) {
      const l = hijos.get(a.id_servicio) ?? [];
      l.push({ id: a.id_recurso, cantidad: new Decimal(a.cantidad.toString()) });
      hijos.set(a.id_servicio, l);
    }
    const acumulado = new Map<number, Decimal>();
    const visitar = (id: number, factor: Decimal, profundidad: number) => {
      if (profundidad > 20) throw new ReglaNegocio('Estructura de servicios demasiado profunda o circular');
      for (const h of hijos.get(id) ?? []) {
        const c = porId.get(h.id)!;
        const q = factor.mul(h.cantidad);
        if (c.tipoComponente === 'SERVICIO' && c.modoCosto === 'POR_RECURSOS') visitar(c.id, q, profundidad + 1);
        else acumulado.set(c.id, (acumulado.get(c.id) ?? new Decimal(0)).add(q));
      }
    };
    visitar(idServicio, new Decimal(1), 0);
    return [...acumulado.entries()].map(([id, q]) => ({ componente: porId.get(id)!, cantidad: q.toFixed(4) }));
  }

  /** Costo unitario USD de un servicio por recursos usando un tipo de cambio dado. */
  async costoServicioUsd(tx: Tx | PrismaService, idServicio: number, tipoCambio: string | null) {
    const hojas = await this.hojas(tx, idServicio);
    const detalle = hojas.map((h) => {
      const moneda = h.componente.monedaReferencia;
      if (moneda !== 'USD' && !tipoCambio) {
        throw new ReglaNegocio(
          'Hay recursos cotizados en guaraníes: registre un tipo de cambio de referencia para calcular el costo del servicio',
          'TC_REQUERIDO',
        );
      }
      const costoUsd = convertirAUsd(h.componente.costoUnitarioReferencia.toString(), moneda, tipoCambio ?? '1');
      return { ...h, moneda, costoOriginal: h.componente.costoUnitarioReferencia.toString(), costoUsd };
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
    const ancestros = await tx.$queryRaw<{ id: number }[]>`
      WITH RECURSIVE asc_(id, nivel) AS (
        SELECT id_servicio, 1 FROM servicio_recurso WHERE id_recurso = ${idComponente}
        UNION
        SELECT sr.id_servicio, a.nivel + 1 FROM servicio_recurso sr JOIN asc_ a ON sr.id_recurso = a.id WHERE a.nivel < 20
      )
      SELECT DISTINCT id FROM asc_`;
    for (const a of ancestros) await this.recalcularServicio(tx, a.id, idUsuario);
    return ancestros.length;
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
