import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import type { ComponenteInput } from '@erp/shared';
import { Conflicto, NoEncontrado, ReglaNegocio } from '../../common/errores';
import { orden, pagina, skipTake } from '../../common/paginacion';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService, diferencias } from '../audit/audit.service';
import { CostosCatalogoService } from './costos-catalogo.service';

export interface FiltroComponentes {
  page: number;
  pageSize: number;
  q?: string;
  sort?: string;
  dir: 'asc' | 'desc';
  tipo?: 'BIEN' | 'SERVICIO';
  idMarca?: number;
  idDistribuidor?: number;
  modelo?: string;
  estado?: 'ACTIVO' | 'INACTIVO';
}

export const INCLUDE_COMPONENTE = {
  marca: { select: { id: true, nombre: true } },
  unidadMedida: { select: { id: true, nombre: true, abreviatura: true } },
  distribuidor: { select: { id: true, razonSocial: true } },
  paisProcedencia: { select: { id: true, nombre: true, codigo: true } },
} satisfies Prisma.ComponenteInclude;

type EditarComponente = Partial<Omit<ComponenteInput, 'tipoComponente'>> & { estado?: 'ACTIVO' | 'INACTIVO' };

export interface PrecioInput {
  idDistribuidor: number;
  codigoProveedor: string | null;
  costoAdquisicion: string;
  moneda: 'USD' | 'PYG';
  vigenteDesde: string | null;
  vigenteHasta: string | null;
  observaciones: string | null;
  estado: 'ACTIVO' | 'INACTIVO';
}

@Injectable()
export class ComponentesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly costos: CostosCatalogoService,
  ) {}

  where(f: Partial<FiltroComponentes>): Prisma.ComponenteWhereInput {
    return {
      tipoComponente: f.tipo,
      idMarca: f.idMarca,
      estado: f.estado,
      ...(f.modelo ? { modelo: { contains: f.modelo, mode: 'insensitive' } } : {}),
      ...(f.idDistribuidor
        ? {
            OR: [
              { idDistribuidor: f.idDistribuidor },
              { precios: { some: { idDistribuidor: f.idDistribuidor, estado: 'ACTIVO' } } },
            ],
          }
        : {}),
      ...(f.q
        ? {
            AND: [
              {
                OR: [
                  { codigoComponente: { contains: f.q, mode: 'insensitive' } },
                  { descripcion: { contains: f.q, mode: 'insensitive' } },
                  { modelo: { contains: f.q, mode: 'insensitive' } },
                  { marca: { nombre: { contains: f.q, mode: 'insensitive' } } },
                ],
              },
            ],
          }
        : {}),
    };
  }

  async listar(f: FiltroComponentes) {
    const where = this.where(f);
    const [datos, total] = await Promise.all([
      this.prisma.componente.findMany({
        where,
        orderBy: orden(
          f,
          ['codigoComponente', 'descripcion', 'tipoComponente', 'costoUnitarioReferencia', 'modelo', 'fechaActualizacion', 'estado'] as const,
          'codigoComponente',
        ),
        ...skipTake(f),
        include: {
          ...INCLUDE_COMPONENTE,
          _count: { select: { precios: true, recursos: true, usosEnPlanillas: true } },
        },
      }),
      this.prisma.componente.count({ where }),
    ]);
    return pagina(datos, total, f);
  }

  async obtener(id: number) {
    const c = await this.prisma.componente.findUnique({
      where: { id },
      include: {
        ...INCLUDE_COMPONENTE,
        precios: { include: { distribuidor: { select: { id: true, razonSocial: true } } }, orderBy: { costoAdquisicion: 'asc' } },
        recursos: {
          include: { recurso: { include: { unidadMedida: true } } },
          orderBy: { id: 'asc' },
        },
        usadoComoRecursoEn: { include: { servicio: { select: { id: true, codigoComponente: true, descripcion: true } } } },
        _count: { select: { usosEnPlanillas: true } },
      },
    });
    if (!c) throw new NoEncontrado('Componente', id);
    let desglose = null;
    if (c.modoCosto === 'POR_RECURSOS') {
      const tc = await this.costos.tipoCambioReferencia();
      try {
        const r = await this.costos.costoServicioUsd(this.prisma, id, tc?.valor ?? null);
        desglose = {
          tipoCambio: tc,
          costoUnitarioUsd: r.costoUnitarioUsd,
          hojas: r.detalle.map((d) => ({
            id: d.componente.id,
            codigo: d.componente.codigoComponente,
            descripcion: d.componente.descripcion,
            unidad: d.componente.unidadMedida.abreviatura,
            cantidad: d.cantidad,
            moneda: d.moneda,
            costoOriginal: d.costoOriginal,
            costoUsd: d.costoUsd,
            subtotalUsd: new Decimal(d.cantidad).mul(d.costoUsd).toFixed(4),
          })),
        };
      } catch (e) {
        desglose = { error: (e as Error).message };
      }
    }
    return { ...c, desglose };
  }

  private async validarReferencias(d: Partial<ComponenteInput>) {
    const checks: [number | null | undefined, () => Promise<object | null>, string][] = [
      [d.idMarca, () => this.prisma.marca.findUnique({ where: { id: d.idMarca! } }), 'La marca'],
      [d.idDistribuidor, () => this.prisma.distribuidor.findUnique({ where: { id: d.idDistribuidor! } }), 'El distribuidor'],
      [d.idUnidadMedida, () => this.prisma.unidadMedida.findUnique({ where: { id: d.idUnidadMedida! } }), 'La unidad de medida'],
      [d.idPaisProcedencia, () => this.prisma.paisProcedencia.findUnique({ where: { id: d.idPaisProcedencia! } }), 'El país'],
    ];
    for (const [id, buscar, nombre] of checks) {
      if (!id) continue;
      const r = await buscar();
      if (!r) throw new ReglaNegocio(`${nombre} no existe`);
      if ('estado' in r && r.estado === 'INACTIVO') throw new ReglaNegocio(`${nombre} está inactivo`);
    }
  }

  async crear(d: ComponenteInput, idUsuario: number) {
    await this.validarReferencias(d);
    if (await this.prisma.componente.findUnique({ where: { codigoComponente: d.codigoComponente } })) {
      throw new Conflicto(`Ya existe un componente con el código ${d.codigoComponente}`, 'CODIGO_DUPLICADO');
    }
    const esBien = d.tipoComponente === 'BIEN';
    const porRecursos = d.modoCosto === 'POR_RECURSOS';
    return this.prisma.tx(async (tx) => {
      const c = await tx.componente.create({
        data: {
          ...d,
          modoCosto: esBien ? null : d.modoCosto,
          // Rubro por defecto según el tipo (el costo se registra con IVA incluido)
          rubroCosto: d.rubroCosto ?? (esBien ? 'BIEN' : 'SERVICIO'),
          // Un servicio por recursos se calcula en USD a partir de sus recursos
          costoUnitarioReferencia: porRecursos ? '0' : d.costoUnitarioReferencia,
          monedaReferencia: porRecursos ? 'USD' : d.monedaReferencia,
        },
        include: INCLUDE_COMPONENTE,
      });
      if (!porRecursos && new Decimal(d.costoUnitarioReferencia).gt(0)) {
        await tx.historialPrecio.create({
          data: { idComponente: c.id, costoNuevo: c.costoUnitarioReferencia, moneda: c.monedaReferencia, origen: 'MANUAL', idUsuario },
        });
      }
      await this.audit.registrar(tx, { entidad: 'COMPONENTE', idRegistro: c.id, accion: 'CREAR', despues: c });
      return c;
    });
  }

  async editar(id: number, d: EditarComponente, idUsuario: number) {
    const antes = await this.prisma.componente.findUnique({ where: { id }, include: { recursos: true } });
    if (!antes) throw new NoEncontrado('Componente', id);
    await this.validarReferencias(d);
    if (antes.tipoComponente === 'BIEN' && d.modoCosto) throw new ReglaNegocio('Un bien no tiene modo de costo');
    if (d.modoCosto === 'DIRECTO' && antes.modoCosto === 'POR_RECURSOS' && antes.recursos.length) {
      throw new ReglaNegocio('Quite primero los recursos del servicio para pasar a costo directo');
    }
    const porRecursos = (d.modoCosto ?? antes.modoCosto) === 'POR_RECURSOS';
    if (porRecursos && d.costoUnitarioReferencia !== undefined && !new Decimal(d.costoUnitarioReferencia).eq(antes.costoUnitarioReferencia.toString())) {
      throw new ReglaNegocio('El costo de un servicio por recursos se calcula automáticamente');
    }
    return this.prisma.tx(async (tx) => {
      const data = { ...d };
      if (porRecursos) {
        delete data.costoUnitarioReferencia;
        delete data.monedaReferencia;
      }
      const c = await tx.componente.update({ where: { id }, data, include: INCLUDE_COMPONENTE });
      const cambioCosto =
        !c.costoUnitarioReferencia.equals(antes.costoUnitarioReferencia) || c.monedaReferencia !== antes.monedaReferencia;
      if (cambioCosto) {
        await tx.historialPrecio.create({
          data: {
            idComponente: id,
            costoAnterior: antes.costoUnitarioReferencia,
            costoNuevo: c.costoUnitarioReferencia,
            moneda: c.monedaReferencia,
            origen: 'MANUAL',
            idUsuario,
          },
        });
        await this.costos.propagarCambio(tx, id, idUsuario);
      }
      if (d.modoCosto === 'POR_RECURSOS' && antes.modoCosto !== 'POR_RECURSOS') {
        await this.costos.recalcularServicio(tx, id, idUsuario);
      }
      const { recursos: _r, ...antesPlano } = antes;
      const dif = diferencias(antesPlano, c);
      if (dif.hayCambios) {
        await this.audit.registrar(tx, {
          entidad: 'COMPONENTE',
          idRegistro: id,
          accion: d.estado && d.estado !== antes.estado ? 'CAMBIO_ESTADO' : cambioCosto ? 'CAMBIO_COSTO' : 'EDITAR',
          antes: dif.antes,
          despues: dif.despues,
        });
      }
      return c;
    });
  }

  async guardarPrecio(idComponente: number, d: PrecioInput, idUsuario: number) {
    const c = await this.prisma.componente.findUnique({ where: { id: idComponente } });
    if (!c) throw new NoEncontrado('Componente', idComponente);
    if (c.modoCosto === 'POR_RECURSOS') {
      throw new ReglaNegocio('Un servicio calculado por recursos no tiene precios por distribuidor');
    }
    const dist = await this.prisma.distribuidor.findUnique({ where: { id: d.idDistribuidor } });
    if (!dist) throw new ReglaNegocio('El distribuidor no existe');
    if (dist.estado !== 'ACTIVO' && d.estado === 'ACTIVO') throw new ReglaNegocio('El distribuidor está inactivo');
    return this.prisma.tx(async (tx) => {
      const antes = await tx.componenteDistribuidor.findUnique({
        where: { idComponente_idDistribuidor: { idComponente, idDistribuidor: d.idDistribuidor } },
      });
      const datos = {
        codigoProveedor: d.codigoProveedor,
        costoAdquisicion: d.costoAdquisicion,
        moneda: d.moneda,
        vigenteDesde: d.vigenteDesde ? new Date(d.vigenteDesde) : new Date(),
        vigenteHasta: d.vigenteHasta ? new Date(d.vigenteHasta) : null,
        observaciones: d.observaciones,
        estado: d.estado,
      };
      const precio = antes
        ? await tx.componenteDistribuidor.update({ where: { id: antes.id }, data: datos })
        : await tx.componenteDistribuidor.create({ data: { idComponente, idDistribuidor: d.idDistribuidor, ...datos } });
      const cambioCosto = !antes || !antes.costoAdquisicion.equals(precio.costoAdquisicion) || antes.moneda !== precio.moneda;
      if (cambioCosto) {
        await tx.historialPrecio.create({
          data: {
            idComponente,
            idDistribuidor: d.idDistribuidor,
            costoAnterior: antes?.costoAdquisicion ?? null,
            costoNuevo: precio.costoAdquisicion,
            moneda: precio.moneda,
            origen: 'MANUAL',
            idUsuario,
          },
        });
      }
      await this.audit.registrar(tx, {
        entidad: 'COMPONENTE',
        idRegistro: idComponente,
        accion: antes ? 'PRECIO_DISTRIBUIDOR_EDITADO' : 'PRECIO_DISTRIBUIDOR_CREADO',
        antes,
        despues: { ...precio, distribuidor: dist.razonSocial },
      });
      return precio;
    });
  }

  async definirRecursos(idServicio: number, recursos: { idRecurso: number; cantidad: string }[], idUsuario: number) {
    const s = await this.prisma.componente.findUnique({ where: { id: idServicio }, include: { recursos: true } });
    if (!s) throw new NoEncontrado('Componente', idServicio);
    if (s.tipoComponente !== 'SERVICIO' || s.modoCosto !== 'POR_RECURSOS') {
      throw new ReglaNegocio('Solo un servicio con costo por recursos puede tener recursos');
    }
    const ids = recursos.map((r) => r.idRecurso);
    if (new Set(ids).size !== ids.length) throw new ReglaNegocio('Hay recursos repetidos');
    const existentes = await this.prisma.componente.findMany({ where: { id: { in: ids } } });
    if (existentes.length !== ids.length) throw new ReglaNegocio('Uno o más recursos no existen');
    const inactivo = existentes.find((e) => e.estado !== 'ACTIVO');
    if (inactivo) throw new ReglaNegocio(`El recurso ${inactivo.codigoComponente} está inactivo`);
    return this.prisma.tx(async (tx) => {
      await tx.servicioRecurso.deleteMany({ where: { idServicio } });
      const ciclo = await this.costos.generaCiclo(tx, idServicio, ids);
      if (ciclo !== null) {
        const c = existentes.find((e) => e.id === ciclo);
        throw new ReglaNegocio(
          `Referencia circular: ${c?.codigoComponente ?? ciclo} ya depende de ${s.codigoComponente}`,
          'REFERENCIA_CIRCULAR',
        );
      }
      await tx.servicioRecurso.createMany({ data: recursos.map((r) => ({ idServicio, idRecurso: r.idRecurso, cantidad: r.cantidad })) });
      await this.costos.recalcularServicio(tx, idServicio, idUsuario);
      await this.costos.propagarCambio(tx, idServicio, idUsuario);
      await this.audit.registrar(tx, {
        entidad: 'COMPONENTE',
        idRegistro: idServicio,
        accion: 'RECURSOS_SERVICIO',
        antes: s.recursos.map((r) => ({ idRecurso: r.idRecurso, cantidad: r.cantidad })),
        despues: recursos,
      });
      return this.obtenerEnTx(tx, idServicio);
    });
  }

  private obtenerEnTx(tx: Tx, id: number) {
    return tx.componente.findUniqueOrThrow({
      where: { id },
      include: { ...INCLUDE_COMPONENTE, recursos: { include: { recurso: { include: { unidadMedida: true } } } } },
    });
  }

  historialPrecios(id: number) {
    return this.prisma.historialPrecio.findMany({
      where: { idComponente: id },
      orderBy: { fechaHora: 'desc' },
      include: {
        distribuidor: { select: { id: true, razonSocial: true } },
        usuario: { select: { nombre: true, apellido: true } },
      },
    });
  }
}
