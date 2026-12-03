import { Injectable } from '@nestjs/common';
import { NoEncontrado } from '../../common/errores';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CostosCatalogoService } from './costos-catalogo.service';

export type TipoMaestro = 'marcas' | 'unidades' | 'distribuidores' | 'paises';

const ENTIDAD: Record<TipoMaestro, string> = {
  marcas: 'MARCA',
  unidades: 'UNIDAD_MEDIDA',
  distribuidores: 'DISTRIBUIDOR',
  paises: 'PAIS_PROCEDENCIA',
};

/** Catálogos auxiliares del maestro de componentes (CRUD con auditoría; sin borrado físico). */
@Injectable()
export class MaestrosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly costos: CostosCatalogoService,
  ) {}

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private delegado(tipo: TipoMaestro): any {
    return { marcas: this.prisma.marca, unidades: this.prisma.unidadMedida, distribuidores: this.prisma.distribuidor, paises: this.prisma.paisProcedencia }[tipo];
  }

  listar(tipo: TipoMaestro, q?: string) {
    const campo = tipo === 'distribuidores' ? 'razonSocial' : 'nombre';
    return this.delegado(tipo).findMany({
      where: q ? { [campo]: { contains: q, mode: 'insensitive' } } : {},
      orderBy: { [campo]: 'asc' },
      include: { _count: { select: tipo === 'distribuidores' ? { precios: true, componentesPreferidos: true } : { componentes: true } } },
    });
  }

  async guardar(tipo: TipoMaestro, id: number | null, datos: Record<string, unknown>) {
    return this.prisma.tx(async (tx) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const d: any = { marcas: tx.marca, unidades: tx.unidadMedida, distribuidores: tx.distribuidor, paises: tx.paisProcedencia }[tipo];
      const antes = id ? await d.findUnique({ where: { id } }) : null;
      if (id && !antes) throw new NoEncontrado(ENTIDAD[tipo], id);
      const r = id ? await d.update({ where: { id }, data: datos }) : await d.create({ data: datos });
      await this.audit.registrar(tx, { entidad: ENTIDAD[tipo], idRegistro: r.id, accion: id ? 'EDITAR' : 'CREAR', antes, despues: r });
      return r;
    });
  }

  monedas() {
    return this.prisma.moneda.findMany({ orderBy: { codigo: 'desc' } });
  }

  tiposCambio() {
    return this.prisma.tipoCambio.findMany({ orderBy: { fecha: 'desc' }, take: 60 });
  }

  async vigente() {
    return this.costos.tipoCambioReferencia();
  }

  async registrarTipoCambio(d: { fecha: string; valor: string; fuente: string | null }, idUsuario: number) {
    return this.prisma.tx(async (tx) => {
      const fecha = new Date(d.fecha);
      const antes = await tx.tipoCambio.findUnique({
        where: { fecha_monedaOrigen_monedaDestino: { fecha, monedaOrigen: 'USD', monedaDestino: 'PYG' } },
      });
      const tc = antes
        ? await tx.tipoCambio.update({ where: { id: antes.id }, data: { valor: d.valor, fuente: d.fuente, registradoPor: idUsuario } })
        : await tx.tipoCambio.create({
            data: { fecha, monedaOrigen: 'USD', monedaDestino: 'PYG', valor: d.valor, fuente: d.fuente, registradoPor: idUsuario },
          });
      await this.audit.registrar(tx, { entidad: 'TIPO_CAMBIO', idRegistro: tc.id, accion: antes ? 'EDITAR' : 'CREAR', antes, despues: tc });
      // DEF-008: los servicios por recursos con recursos en guaraníes se recalculan con el TC vigente
      const servicios = await tx.componente.findMany({ where: { modoCosto: 'POR_RECURSOS', estado: 'ACTIVO' }, select: { id: true } });
      for (const s of servicios) await this.costos.recalcularServicio(tx, s.id, idUsuario);
      return tc;
    });
  }
}
