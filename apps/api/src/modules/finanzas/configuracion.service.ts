import { Injectable } from '@nestjs/common';
import { ConfiguracionFinanciera, Prisma } from '@prisma/client';
import { configuracionFinancieraSchema } from '@erp/shared';
import { Conflicto, NoEncontrado, ReglaNegocio } from '../../common/errores';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

/** Campos de parámetros (sin identidad ni metadatos) de una configuración. */
const CAMPOS = Object.keys(configuracionFinancieraSchema.innerType().shape) as (keyof ConfiguracionFinanciera)[];

export function datosConfiguracion(c: ConfiguracionFinanciera): Record<string, unknown> {
  return Object.fromEntries(CAMPOS.map((k) => [k, c[k]]));
}

/**
 * Configuración financiera en tres ámbitos:
 *   predeterminada (sin proyecto ni análisis) → del proyecto → copia propia de cada análisis.
 * Las dos primeras son de solo inserción (trigger): cada cambio es una nueva vigencia y el historial
 * queda completo. Cambiarlas NO altera análisis existentes, que tienen su propia copia.
 */
@Injectable()
export class ConfiguracionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Valida un conjunto completo de parámetros con el mismo esquema que la API (decimales → texto). */
  validar(datos: Record<string, unknown>) {
    const plano = Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, v instanceof Prisma.Decimal ? v.toString() : v]));
    return configuracionFinancieraSchema.parse(plano) as Record<string, unknown>;
  }

  /** Parámetros validados en el formato del modelo (los decimales en texto también sirven al motor). */
  aDecimal(datos: Record<string, unknown>) {
    return datos as Partial<ConfiguracionFinanciera>;
  }

  async predeterminada(tx: Tx | PrismaService = this.prisma) {
    const c = await tx.configuracionFinanciera.findFirst({ where: { idProyecto: null, idAnalisis: null }, orderBy: [{ fechaVigencia: 'desc' }, { id: 'desc' }] });
    if (!c) throw new ReglaNegocio('No hay configuración financiera predeterminada', 'SIN_CONFIGURACION');
    return c;
  }

  async vigenteParaProyecto(tx: Tx | PrismaService, idProyecto: number) {
    const propia = await tx.configuracionFinanciera.findFirst({ where: { idProyecto, idAnalisis: null }, orderBy: [{ fechaVigencia: 'desc' }, { id: 'desc' }] });
    return propia ? { configuracion: propia, origen: 'PROYECTO' as const } : { configuracion: await this.predeterminada(tx), origen: 'PREDETERMINADA' as const };
  }

  async deProyecto(idProyecto: number) {
    return { ...(await this.vigenteParaProyecto(this.prisma, idProyecto)), historial: await this.historial(idProyecto) };
  }

  historial(idProyecto: number | null) {
    return this.prisma.configuracionFinanciera.findMany({
      where: { idProyecto, idAnalisis: null },
      orderBy: [{ fechaVigencia: 'desc' }, { id: 'desc' }],
      include: { creador: { select: { nombre: true, apellido: true } } },
      take: 50,
    });
  }

  async nueva(idProyecto: number | null, datos: Record<string, unknown>, idUsuario: number) {
    if (idProyecto !== null && !(await this.prisma.proyecto.findUnique({ where: { id: idProyecto } }))) throw new NoEncontrado('Proyecto', idProyecto);
    const d = this.validar(datos);
    return this.prisma.tx(async (tx) => {
      const anterior = idProyecto === null ? await this.predeterminada(tx) : (await this.vigenteParaProyecto(tx, idProyecto)).configuracion;
      const c = await tx.configuracionFinanciera.create({ data: { ...(d as Prisma.ConfiguracionFinancieraUncheckedCreateInput), idProyecto, creadoPor: idUsuario } });
      await this.audit.registrar(tx, {
        entidad: 'CONFIGURACION_FINANCIERA',
        idRegistro: c.id,
        idProyecto,
        accion: idProyecto === null ? 'CONFIGURACION_PREDETERMINADA' : 'CONFIGURACION_PROYECTO',
        antes: datosConfiguracion(anterior),
        despues: d,
      });
      return c;
    });
  }

  // ------------------------------------------------------------------ tipos de póliza
  tiposPoliza(todos = false) {
    return this.prisma.tipoPoliza.findMany({ where: todos ? {} : { estado: 'ACTIVO' }, orderBy: [{ orden: 'asc' }, { nombre: 'asc' }] });
  }

  async crearTipoPoliza(d: Prisma.TipoPolizaUncheckedCreateInput) {
    if (await this.prisma.tipoPoliza.findUnique({ where: { codigo: d.codigo } })) throw new Conflicto(`Ya existe el tipo de póliza ${d.codigo}`, 'CODIGO_DUPLICADO');
    return this.prisma.tx(async (tx) => {
      const t = await tx.tipoPoliza.create({ data: d });
      await this.audit.registrar(tx, { entidad: 'TIPO_POLIZA', idRegistro: t.id, accion: 'CREAR', despues: t });
      return t;
    });
  }

  async editarTipoPoliza(id: number, d: Partial<Prisma.TipoPolizaUncheckedUpdateInput>) {
    const antes = await this.prisma.tipoPoliza.findUnique({ where: { id } });
    if (!antes) throw new NoEncontrado('Tipo de póliza', id);
    const { codigo: _c, ...datos } = d;
    return this.prisma.tx(async (tx) => {
      const t = await tx.tipoPoliza.update({ where: { id }, data: datos });
      await this.audit.registrar(tx, { entidad: 'TIPO_POLIZA', idRegistro: id, accion: 'EDITAR', antes, despues: t });
      return t;
    });
  }

  // ------------------------------------------------------------------ parámetros fiscales
  parametrosFiscales() {
    return this.prisma.parametroFiscal.findMany({ orderBy: [{ codigo: 'asc' }, { vigenciaDesde: 'desc' }] });
  }

  /** Registra una nueva vigencia: cierra la vigencia abierta del mismo código el día anterior. */
  async nuevoParametroFiscal(d: { codigo: string; nombre: string; tasa: string; baseCalculo: string; vigenciaDesde: string; observaciones: string | null }) {
    const desde = new Date(`${d.vigenciaDesde}T00:00:00Z`);
    return this.prisma.tx(async (tx) => {
      const abierta = await tx.parametroFiscal.findFirst({ where: { codigo: d.codigo, vigenciaHasta: null } });
      if (abierta) {
        if (abierta.vigenciaDesde >= desde) throw new ReglaNegocio('La nueva vigencia debe comenzar después de la vigente', 'VIGENCIA_INVALIDA');
        await tx.parametroFiscal.update({ where: { id: abierta.id }, data: { vigenciaHasta: new Date(desde.getTime() - 86_400_000) } });
      }
      const p = await tx.parametroFiscal.create({ data: { ...d, vigenciaDesde: desde } });
      await this.audit.registrar(tx, { entidad: 'PARAMETRO_FISCAL', idRegistro: p.id, accion: 'NUEVA_VIGENCIA', antes: abierta ?? undefined, despues: p });
      return p;
    });
  }
}
