import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { aGuaranies, convertirAUsd, costoLinea, PARAMETROS_SISTEMA, VisualizacionMoneda } from '@erp/shared';
import { Conflicto, NoEncontrado, ReglaNegocio } from '../../common/errores';
import { planillaActiva } from '../../common/planilla-activa';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CostosCatalogoService } from '../catalog/costos-catalogo.service';
import { PermisosService } from '../security/permisos.service';
import { AnalisisService } from '../finanzas/analisis.service';
import { CalculoService } from './calculo.service';
import { SnapshotService } from './snapshot.service';

export const INCLUDE_PLANILLA = {
  proyecto: {
    select: {
      id: true,
      codigoProyecto: true,
      nombre: true,
      estado: true,
      idPerfilEntidad: true,
      perfilEntidad: { select: { id: true, codigo: true, nombre: true, estadoValidacion: true, combinaciones: { select: { idUnidad: true, idPresentacion: true, predeterminada: true } } } },
      empresa: { select: { id: true, razonSocial: true } },
      venta: { select: { id: true, nombreProceso: true, montoReferencial: true, monedaMonto: true, tipoVenta: true, entidad: true } },
    },
  },
  creador: { select: { id: true, nombre: true, apellido: true } },
  aprobador: { select: { id: true, nombre: true, apellido: true } },
  anulador: { select: { id: true, nombre: true, apellido: true } },
  items: {
    orderBy: { numeroItem: 'asc' },
    include: {
      componentes: {
        orderBy: [{ orden: 'asc' }, { id: 'asc' }],
        include: { recursos: { orderBy: { id: 'asc' } } },
      },
    },
  },
  costosAdmin: { orderBy: [{ categoria: 'asc' }, { orden: 'asc' }, { id: 'asc' }], include: { baseCalculo: true } },
} satisfies Prisma.PlanillaCostoInclude;

@Injectable()
export class PlanillasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly calculo: CalculoService,
    private readonly snapshot: SnapshotService,
    private readonly costos: CostosCatalogoService,
    private readonly permisos: PermisosService,
    private readonly analisis: AnalisisService,
  ) {}

  /** Modalidad de visualización de moneda con que se crean las planillas (parámetro del sistema). */
  private async visualizacionPredeterminada(tx: Tx): Promise<VisualizacionMoneda> {
    const p = await tx.parametroSistema.findUnique({ where: { clave: 'planilla.visualizacion_moneda' } });
    return (VisualizacionMoneda as readonly string[]).includes(p?.valor ?? '') ? (p!.valor as VisualizacionMoneda) : 'AMBAS';
  }

  /**
   * Advertencia (no bloqueo) cuando la unidad/presentación del ítem no figura entre las combinaciones cargadas en el
   * perfil de la entidad. Un perfil sin combinaciones no genera advertencias: no se inventan reglas.
   */
  private advertenciaPerfil(p: Prisma.PlanillaCostoGetPayload<{ include: typeof INCLUDE_PLANILLA }>, i: { idUnidadContractual: number | null; idPresentacion: number | null }) {
    const perfil = p.proyecto.perfilEntidad;
    if (!perfil || !perfil.combinaciones.length || (i.idUnidadContractual === null && i.idPresentacion === null)) return null;
    const ok = perfil.combinaciones.some((c) => c.idUnidad === i.idUnidadContractual && c.idPresentacion === i.idPresentacion);
    return ok ? null : `La combinación unidad/presentación no figura en el perfil ${perfil.codigo}${perfil.estadoValidacion === 'PENDIENTE_VALIDACION' ? ' (perfil pendiente de validación)' : ''}`;
  }

  /**
   * Controles de duplicación de la planilla (§11). Son advertencias para revisar, no bloqueos:
   * - el mismo servicio dos veces en un ítem;
   * - un recurso como línea directa y, a la vez, dentro de un servicio del mismo ítem;
   * - un componente y un recurso que lo referencia en el mismo ítem;
   * - horas de un recurso humano como costo directo y también en los gastos indirectos del proyecto (§6).
   */
  private async advertenciasDuplicacion(tx: Tx | PrismaService, p: Prisma.PlanillaCostoGetPayload<{ include: typeof INCLUDE_PLANILLA }>) {
    const adv: { codigo: string; idItem: number | null; mensaje: string }[] = [];
    const activos = p.items.filter((i) => i.estado === 'ACTIVO');
    const idsRec = [...new Set(activos.flatMap((i) => i.componentes.map((c) => c.idRecursoInterno).filter((x): x is number => x !== null)))];
    const refs = idsRec.length ? await tx.recursoInterno.findMany({ where: { id: { in: idsRec }, idComponente: { not: null } }, select: { id: true, idComponente: true } }) : [];
    const refDe = new Map(refs.map((r) => [r.id, r.idComponente!]));
    for (const i of activos) {
      const etiqueta = `Ítem ${i.codigoItem}`;
      const servicios = new Map<number, number>();
      for (const c of i.componentes) if (c.idComponente && c.recursos.length) servicios.set(c.idComponente, (servicios.get(c.idComponente) ?? 0) + 1);
      for (const [idc, n] of servicios) {
        if (n > 1) {
          const cod = i.componentes.find((c) => c.idComponente === idc)!.codigoSnapshot;
          adv.push({ codigo: 'SERVICIO_REPETIDO', idItem: i.id, mensaje: `${etiqueta}: el servicio ${cod} figura ${n} veces` });
        }
      }
      const enServicios = new Map<number, string>();
      for (const c of i.componentes) for (const r of c.recursos) if (r.idRecursoInterno && !r.eliminado) enServicios.set(r.idRecursoInterno, c.codigoSnapshot);
      const componentes = new Set(i.componentes.map((c) => c.idComponente).filter((x): x is number => x !== null));
      for (const c of i.componentes.filter((x) => x.tipoLinea === 'RECURSO')) {
        const srv = enServicios.get(c.idRecursoInterno!);
        if (srv) adv.push({ codigo: 'RECURSO_EN_SERVICIO', idItem: i.id, mensaje: `${etiqueta}: ${c.codigoSnapshot} · ${c.descripcionSnapshot} es línea directa y también recurso del servicio ${srv}` });
        const ref = refDe.get(c.idRecursoInterno!);
        if (ref && componentes.has(ref)) adv.push({ codigo: 'RECURSO_Y_COMPONENTE', idItem: i.id, mensaje: `${etiqueta}: ${c.codigoSnapshot} referencia un componente que también figura en el ítem` });
      }
    }
    // Horas de recursos humanos como costo directo y como gasto indirecto del mismo proyecto
    const humanos = [
      ...new Set(
        activos.flatMap((i) =>
          i.componentes.flatMap((c) => [
            ...(c.tipoRecursoSnapshot === 'HUMANO' && c.idRecursoInterno ? [c.idRecursoInterno] : []),
            ...c.recursos.filter((r) => r.tipoRecursoSnapshot === 'HUMANO' && r.idRecursoInterno && !r.eliminado).map((r) => r.idRecursoInterno!),
          ]),
        ),
      ),
    ];
    if (humanos.length) {
      const horas = await tx.gastoIndirectoHora.findMany({
        where: { idRecurso: { in: humanos }, gasto: { idProyecto: p.idProyecto, estado: { not: 'CANCELADO' } } },
        select: { actividad: true, recurso: { select: { codigo: true, nombre: true } }, gasto: { select: { descripcion: true, revisionDuplicado: true } } },
      });
      for (const h of horas) {
        adv.push({
          codigo: 'HORAS_DIRECTAS_E_INDIRECTAS',
          idItem: null,
          mensaje: `${h.recurso.codigo} · ${h.recurso.nombre} tiene horas directas en la planilla y horas indirectas («${h.actividad}», gasto «${h.gasto.descripcion}»${h.gasto.revisionDuplicado === 'REVISADA' ? ', revisado' : ''}): verifique que no sean las mismas horas`,
        });
      }
    }
    return adv;
  }

  /**
   * Equivalentes en guaraníes que muestra la planilla. Las versiones consolidadas por línea traen los subtotales
   * persistidos; las anteriores (columnas nulas) se convierten en el servidor con el TC de la planilla, como antes.
   */
  private conGuaranies<T extends Prisma.PlanillaCostoGetPayload<{ include: typeof INCLUDE_PLANILLA }>>(p: T) {
    const tc = p.tipoCambio.toString();
    const porLinea = p.costoEjecucionLocal !== null;
    const unitarioLocal = (c: T['items'][number]['componentes'][number]) =>
      c.monedaOriginal === 'PYG' ? new Prisma.Decimal(c.costoUnitarioOriginal).toFixed(0) : aGuaranies(c.costoUnitarioSnapshot.toString(), tc);
    const items = p.items.map((i) => {
      const componentes = i.componentes.map((c) => ({
        ...c,
        costoUnitarioLocal: unitarioLocal(c),
        costoTotalLocal: c.costoTotalLocal ?? new Prisma.Decimal(aGuaranies(c.costoTotal.toString(), tc)),
      }));
      return {
        ...i,
        componentes,
        costoTotalLocal: i.costoTotalLocal ?? componentes.reduce((a, c) => a.add(c.costoTotalLocal), new Prisma.Decimal(0)),
        advertenciaPerfil: this.advertenciaPerfil(p, i),
      };
    });
    const conv = (v: Prisma.Decimal) => new Prisma.Decimal(aGuaranies(v.toString(), tc));
    return {
      ...p,
      items,
      consolidacionLocal: porLinea ? ('POR_LINEA' as const) : ('CONVERSION_DEL_TOTAL' as const),
      totalesLocales: {
        moneda: p.monedaConsolidacion,
        costoEjecucion: p.costoEjecucionLocal ?? conv(p.costoEjecucion),
        costoGrupoComponentes: p.costoGrupoComponentesLocal ?? conv(p.costoGrupoComponentes),
        costoGrupoServicios: p.costoGrupoServiciosLocal ?? conv(p.costoGrupoServicios),
        costoGrupoOtros: p.costoGrupoOtrosLocal ?? conv(p.costoGrupoOtros),
        baseImponible: p.baseImponibleLocal ?? conv(p.baseImponible),
        ivaIncluido: p.ivaIncluidoLocal ?? conv(p.ivaIncluido),
        costoConfirmado: p.costoConfirmadoLocal ?? conv(p.costoConfirmado),
        costoEstimado: p.costoEstimadoLocal ?? conv(p.costoEstimado),
      },
    };
  }

  async cargarCompleta(tx: Tx | PrismaService, id: number) {
    const p = await tx.planillaCosto.findUnique({ where: { id }, include: INCLUDE_PLANILLA });
    if (!p) throw new NoEncontrado('Planilla', id);
    const versiones = await tx.planillaCosto.findMany({
      where: { idProyecto: p.idProyecto, codigoPlanilla: p.codigoPlanilla },
      orderBy: { version: 'desc' },
      select: { id: true, version: true, estado: true, costoTotal: true, fechaCreacion: true, fechaAprobacion: true, creador: { select: { nombre: true, apellido: true } } },
    });
    const costoBienes = p.items
      .filter((i) => i.estado === 'ACTIVO')
      .flatMap((i) => i.componentes)
      .filter((c) => c.tipoSnapshot === 'BIEN')
      .reduce((a, c) => a.add(c.costoTotal), new Prisma.Decimal(0));
    return {
      ...this.conGuaranies(p),
      versiones,
      advertenciasDuplicacion: await this.advertenciasDuplicacion(tx, p),
      esUltimaVersion: versiones[0]?.id === p.id,
      costoBienes: costoBienes.toFixed(4),
      costoServicios: p.costoComponentes.sub(costoBienes).toFixed(4),
    };
  }

  async obtener(id: number, idUsuario: number) {
    const p = await this.cargarCompleta(this.prisma, id);
    return { ...p, permisos: await this.permisos.listaEnProyecto(idUsuario, p.idProyecto) };
  }

  /** Pantalla 1: resumen de costos del proyecto. */
  async resumenProyecto(idProyecto: number) {
    const proyecto = await this.prisma.proyecto.findUnique({
      where: { id: idProyecto },
      select: { id: true, codigoProyecto: true, nombre: true, estado: true, empresa: { select: { id: true, razonSocial: true } } },
    });
    if (!proyecto) throw new NoEncontrado('Proyecto', idProyecto);
    const planillas = await this.prisma.planillaCosto.findMany({
      where: { idProyecto },
      orderBy: [{ codigoPlanilla: 'asc' }, { version: 'desc' }],
      include: { creador: { select: { nombre: true, apellido: true } }, _count: { select: { items: true } } },
    });
    const series = new Map<string, typeof planillas>();
    for (const p of planillas) series.set(p.codigoPlanilla, [...(series.get(p.codigoPlanilla) ?? []), p]);
    return {
      proyecto,
      activa: planillaActiva(planillas),
      series: [...series.entries()].map(([codigo, versiones]) => ({
        codigo,
        nombre: versiones[0].nombre,
        ultimaVersion: versiones[0],
        aprobada: versiones.find((v) => v.estado === 'APROBADA') ?? null,
        versiones,
      })),
    };
  }

  private async siguienteCodigo(tx: Tx, idProyecto: number) {
    const codigos = await tx.planillaCosto.findMany({ where: { idProyecto }, distinct: ['codigoPlanilla'], select: { codigoPlanilla: true } });
    const max = Math.max(0, ...codigos.map((c) => Number(c.codigoPlanilla.replace(/\D/g, '')) || 0));
    return `PC-${String(max + 1).padStart(3, '0')}`;
  }

  private async tipoCambioInicial(tx: Tx, tc?: string): Promise<{ valor: string | Prisma.Decimal; fecha: Date; fuente?: string | null }> {
    if (tc) return { valor: tc, fecha: new Date(), fuente: 'Ingresado manualmente' };
    const ref = await this.costos.tipoCambioReferencia(tx);
    if (!ref) {
      throw new ReglaNegocio(
        'No hay tipo de cambio de referencia registrado: indique el tipo de cambio de la planilla o regístrelo en Catálogo › Tipos de cambio',
        'TC_REQUERIDO',
      );
    }
    return ref;
  }

  async crear(idProyecto: number, d: { nombre: string; tipoCambio?: string; fuenteTipoCambio?: string | null; observaciones: string | null }, idUsuario: number) {
    const proyecto = await this.prisma.proyecto.findUnique({ where: { id: idProyecto } });
    if (!proyecto) throw new NoEncontrado('Proyecto', idProyecto);
    if (['CERRADO', 'CANCELADO', 'PERDIDO'].includes(proyecto.estado)) {
      throw new ReglaNegocio('No se pueden crear planillas en un proyecto cerrado, perdido o cancelado');
    }
    return this.prisma.tx(async (tx) => {
      // Serializa la generación de códigos dentro del proyecto
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('planillas-proyecto:' || ${idProyecto}::text))`;
      const tc = await this.tipoCambioInicial(tx, d.tipoCambio);
      const p = await tx.planillaCosto.create({
        data: {
          idProyecto,
          codigoPlanilla: await this.siguienteCodigo(tx, idProyecto),
          nombre: d.nombre,
          tipoCambio: tc.valor,
          fechaTipoCambio: tc.fecha,
          fuenteTipoCambio: d.fuenteTipoCambio ?? tc.fuente ?? null,
          visualizacionMoneda: await this.visualizacionPredeterminada(tx),
          observaciones: d.observaciones,
          creadoPor: idUsuario,
        },
      });
      await this.audit.registrar(tx, { entidad: 'PLANILLA_COSTO', idRegistro: p.id, idProyecto, accion: 'CREAR', despues: p });
      return this.cargarCompleta(tx, p.id);
    });
  }

  // ------------------------------------------------------------ parámetros del sistema
  async parametrosSistema() {
    const filas = await this.prisma.parametroSistema.findMany({ orderBy: { clave: 'asc' } });
    return Object.keys(PARAMETROS_SISTEMA).map((clave) => {
      const f = filas.find((x) => x.clave === clave);
      return { clave, valor: f?.valor ?? null, opciones: PARAMETROS_SISTEMA[clave as keyof typeof PARAMETROS_SISTEMA], actualizadoEn: f?.fechaActualizacion ?? null };
    });
  }

  /** Cambia un parámetro (p. ej. la visualización predeterminada de las planillas nuevas). No altera planillas existentes. */
  async guardarParametro(clave: string, valor: string, idUsuario: number) {
    const opciones = PARAMETROS_SISTEMA[clave as keyof typeof PARAMETROS_SISTEMA] as readonly string[] | undefined;
    if (!opciones) throw new NoEncontrado('Parámetro', clave);
    if (!opciones.includes(valor)) throw new ReglaNegocio(`Valor no permitido. Opciones: ${opciones.join(', ')}`, 'PARAMETRO_INVALIDO');
    return this.prisma.tx(async (tx) => {
      const antes = await tx.parametroSistema.findUnique({ where: { clave } });
      const p = await tx.parametroSistema.upsert({ where: { clave }, create: { clave, valor, actualizadoPor: idUsuario }, update: { valor, actualizadoPor: idUsuario, fechaActualizacion: new Date() } });
      await this.audit.registrar(tx, { entidad: 'PARAMETRO_SISTEMA', idRegistro: clave, accion: 'EDITAR', antes: antes ? { valor: antes.valor } : null, despues: { valor } });
      return p;
    });
  }

  /**
   * Modalidad de visualización de moneda: preferencia de presentación (no altera importes), por eso puede
   * cambiarse en cualquier estado, también en planillas aprobadas. Queda registrada en la auditoría.
   */
  async cambiarVisualizacion(id: number, visualizacion: VisualizacionMoneda) {
    return this.prisma.tx(async (tx) => {
      const antes = await tx.planillaCosto.findUnique({ where: { id }, select: { visualizacionMoneda: true, idProyecto: true } });
      if (!antes) throw new NoEncontrado('Planilla', id);
      if (antes.visualizacionMoneda !== visualizacion) {
        await tx.planillaCosto.update({ where: { id }, data: { visualizacionMoneda: visualizacion } });
        await this.audit.registrar(tx, { entidad: 'PLANILLA_COSTO', idRegistro: id, idProyecto: antes.idProyecto, accion: 'VISUALIZACION_MONEDA', antes: { visualizacionMoneda: antes.visualizacionMoneda }, despues: { visualizacionMoneda: visualizacion } });
      }
      return this.cargarCompleta(tx, id);
    });
  }

  /**
   * Edita cabecera. Si cambia el tipo de cambio, reconvierte a USD todas las líneas cotizadas en PYG, recalcula los
   * equivalentes en guaraníes y sincroniza los análisis en borrador ligados a esta versión (los aprobados no cambian).
   */
  async editar(id: number, d: { nombre?: string; tipoCambio?: string; fechaTipoCambio?: string | null; fuenteTipoCambio?: string | null; visualizacionMoneda?: VisualizacionMoneda; observaciones?: string | null; revision?: number }) {
    if (d.visualizacionMoneda && Object.keys(d).every((k) => k === 'visualizacionMoneda' || k === 'revision')) return this.cambiarVisualizacion(id, d.visualizacionMoneda);
    return this.prisma.tx(async (tx) => {
      await this.calculo.bloquear(tx, id);
      const antes = await tx.planillaCosto.findUniqueOrThrow({ where: { id } });
      if (d.revision !== undefined && d.revision !== antes.revision) {
        throw new Conflicto('La planilla fue modificada por otro usuario; recargue antes de guardar', 'REVISION_DESACTUALIZADA');
      }
      const cambiaTc = d.tipoCambio !== undefined && !antes.tipoCambio.equals(d.tipoCambio);
      await tx.planillaCosto.update({
        where: { id },
        data: {
          nombre: d.nombre,
          observaciones: d.observaciones,
          visualizacionMoneda: d.visualizacionMoneda,
          ...(d.fuenteTipoCambio !== undefined ? { fuenteTipoCambio: d.fuenteTipoCambio } : {}),
          ...(cambiaTc ? { tipoCambio: d.tipoCambio, fechaTipoCambio: d.fechaTipoCambio ? new Date(d.fechaTipoCambio) : new Date() } : {}),
          ...(!cambiaTc && d.fechaTipoCambio ? { fechaTipoCambio: new Date(d.fechaTipoCambio) } : {}),
        },
      });
      if (cambiaTc) await this.reconvertir(tx, id, d.tipoCambio!);
      const r = await this.calculo.recalcular(tx, id);
      const analisisSincronizados = cambiaTc ? await this.analisis.sincronizarConPlanilla(tx, id) : [];
      await this.audit.registrar(tx, {
        entidad: 'PLANILLA_COSTO',
        idRegistro: id,
        idProyecto: antes.idProyecto,
        accion: cambiaTc ? 'CAMBIO_TIPO_CAMBIO' : 'EDITAR',
        antes: { nombre: antes.nombre, tipoCambio: antes.tipoCambio, fechaTipoCambio: antes.fechaTipoCambio, fuenteTipoCambio: antes.fuenteTipoCambio, observaciones: antes.observaciones, costoTotal: antes.costoTotal, costoTotalLocal: antes.costoTotalLocal },
        despues: { nombre: r.nombre, tipoCambio: r.tipoCambio, fechaTipoCambio: r.fechaTipoCambio, fuenteTipoCambio: r.fuenteTipoCambio, observaciones: r.observaciones, costoTotal: r.costoTotal, costoTotalLocal: r.costoTotalLocal, analisisSincronizados },
      });
      return { ...(await this.cargarCompleta(tx, id)), analisisSincronizados };
    });
  }

  private async reconvertir(tx: Tx, idPlanilla: number, tc: string) {
    const recursos = await tx.itemComponenteRecurso.findMany({
      where: { itemComponente: { item: { idPlanilla } }, monedaOriginal: { not: 'USD' } },
    });
    const serviciosAfectados = new Set<number>();
    for (const r of recursos) {
      const usd = convertirAUsd(r.costoUnitarioOriginal.toString(), r.monedaOriginal, tc);
      await tx.itemComponenteRecurso.update({ where: { id: r.id }, data: { costoUnitarioUsd: usd, costoTotalUsd: costoLinea(r.cantidad.toString(), usd) } });
      serviciosAfectados.add(r.idItemComponente);
    }
    for (const idLinea of serviciosAfectados) {
      const l = await tx.itemComponente.findUniqueOrThrow({ where: { id: idLinea }, include: { recursos: true } });
      const unit = this.snapshot.sumarRecursos(l.recursos);
      await tx.itemComponente.update({
        where: { id: idLinea },
        data: { costoUnitarioOriginal: unit, costoUnitarioSnapshot: unit, costoTotal: costoLinea(l.cantidad.toString(), unit) },
      });
    }
    const lineas = await tx.itemComponente.findMany({ where: { item: { idPlanilla }, monedaOriginal: { not: 'USD' } } });
    for (const l of lineas) {
      const usd = convertirAUsd(l.costoUnitarioOriginal.toString(), l.monedaOriginal, tc);
      await tx.itemComponente.update({ where: { id: l.id }, data: { costoUnitarioSnapshot: usd, costoTotal: costoLinea(l.cantidad.toString(), usd) } });
    }
  }

  /** Vuelve a tomar del catálogo el costo vigente de todas las líneas no modificadas manualmente. */
  async refrescarCostos(id: number) {
    return this.prisma.tx(async (tx) => {
      await this.calculo.bloquear(tx, id);
      const p = await tx.planillaCosto.findUniqueOrThrow({ where: { id }, include: { items: { include: { componentes: true } } } });
      const antes = p.costoTotal;
      let actualizadas = 0;
      // DEF-026: las líneas que no pueden actualizarse se informan (antes se omitían en silencio)
      const omitidas: { idLinea: number; codigo: string; motivo: string }[] = [];
      for (const l of p.items.flatMap((i) => i.componentes)) {
        if (l.costoModificado) continue;
        let snap;
        try {
          snap =
            l.tipoLinea === 'RECURSO'
              ? await this.snapshot.construirRecurso(tx, l.idRecursoInterno!, p.tipoCambio.toString())
              : await this.snapshot.construir(
                  tx,
                  l.idComponente!,
                  l.idAlternativa ? null : l.idDistribuidor,
                  p.tipoCambio.toString(),
                  l.idDistribuidor === null && l.idAlternativa === null,
                  l.idAlternativa,
                );
        } catch (e) {
          omitidas.push({ idLinea: l.id, codigo: l.codigoSnapshot, motivo: e instanceof Error ? e.message : String(e) });
          continue;
        }
        // Sin composición se conserva el desglose tributario editado en la línea
        const { idComponente: _i, rubroCosto: _r, condicionIva: _c, tasaIva: _t, porcentajeCreditoFiscal: _pc, ...resto } = snap.linea;
        const datos = snap.linea.ivaUnitarioSnapshot === null ? resto : { ...resto, rubroCosto: _r, condicionIva: _c, tasaIva: _t, porcentajeCreditoFiscal: _pc };
        await tx.itemComponenteRecurso.deleteMany({ where: { idItemComponente: l.id } });
        await tx.itemComponente.update({
          where: { id: l.id },
          data: { ...datos, costoTotal: costoLinea(l.cantidad.toString(), String(snap.linea.costoUnitarioSnapshot)) },
        });
        if (snap.recursos.length) await tx.itemComponenteRecurso.createMany({ data: snap.recursos.map((r) => ({ ...r, idItemComponente: l.id })) });
        actualizadas++;
      }
      const r = await this.calculo.recalcular(tx, id);
      await this.audit.registrar(tx, {
        entidad: 'PLANILLA_COSTO',
        idRegistro: id,
        idProyecto: p.idProyecto,
        accion: 'COSTOS_ACTUALIZADOS_DESDE_CATALOGO',
        antes: { costoTotal: antes },
        despues: { costoTotal: r.costoTotal, lineasActualizadas: actualizadas, lineasOmitidas: omitidas },
      });
      return { ...(await this.cargarCompleta(tx, id)), actualizacion: { lineasActualizadas: actualizadas, lineasOmitidas: omitidas } };
    });
  }

  // ------------------------------------------------------------- transiciones
  private async transicion(
    id: number,
    accion: string,
    validar: (p: Prisma.PlanillaCostoGetPayload<{ include: { items: { include: { componentes: true } } } }>) => void,
    data: (tx: Tx, p: { idProyecto: number; codigoPlanilla: string }) => Promise<Prisma.PlanillaCostoUncheckedUpdateInput>,
  ) {
    return this.prisma.tx(async (tx) => {
      await this.calculo.bloquear(tx, id, false);
      const p = await tx.planillaCosto.findUniqueOrThrow({ where: { id }, include: { items: { include: { componentes: true } } } });
      validar(p);
      const upd = await data(tx, p);
      const r = await tx.planillaCosto.update({ where: { id }, data: upd });
      await this.audit.registrar(tx, {
        entidad: 'PLANILLA_COSTO',
        idRegistro: id,
        idProyecto: p.idProyecto,
        accion,
        antes: { estado: p.estado },
        despues: { estado: r.estado, costoTotal: r.costoTotal, motivo: r.motivoAnulacion ?? undefined },
      });
      return this.cargarCompleta(tx, id);
    });
  }

  enviarRevision(id: number) {
    return this.transicion(
      id,
      'ENVIAR_REVISION',
      (p) => {
        if (p.estado !== 'BORRADOR') throw new ReglaNegocio('Solo un borrador puede enviarse a revisión');
        if (!p.items.some((i) => i.estado === 'ACTIVO' && i.componentes.length)) {
          throw new ReglaNegocio('La planilla debe tener al menos un ítem activo con componentes');
        }
      },
      async () => ({ estado: 'EN_REVISION', enviadoRevisionEn: new Date() }),
    );
  }

  devolver(id: number) {
    return this.transicion(
      id,
      'DEVOLVER_BORRADOR',
      (p) => {
        if (p.estado !== 'EN_REVISION') throw new ReglaNegocio('Solo una planilla en revisión puede devolverse a borrador');
      },
      async () => ({ estado: 'BORRADOR', enviadoRevisionEn: null }),
    );
  }

  aprobar(id: number, idUsuario: number) {
    return this.transicion(
      id,
      'APROBAR',
      (p) => {
        if (p.estado !== 'EN_REVISION') throw new ReglaNegocio('Solo una planilla en revisión puede aprobarse');
      },
      async (tx, p) => {
        // La versión aprobada anterior de la misma serie pasa a REEMPLAZADA (misma transacción)
        const previas = await tx.planillaCosto.findMany({
          where: { idProyecto: p.idProyecto, codigoPlanilla: p.codigoPlanilla, estado: 'APROBADA', id: { not: id } },
        });
        for (const prev of previas) {
          await tx.planillaCosto.update({ where: { id: prev.id }, data: { estado: 'REEMPLAZADA' } });
          await this.audit.registrar(tx, {
            entidad: 'PLANILLA_COSTO',
            idRegistro: prev.id,
            idProyecto: p.idProyecto,
            accion: 'REEMPLAZADA',
            antes: { estado: 'APROBADA' },
            despues: { estado: 'REEMPLAZADA', reemplazadaPor: id },
          });
        }
        return { estado: 'APROBADA', aprobadoPor: idUsuario, fechaAprobacion: new Date() };
      },
    );
  }

  anular(id: number, motivo: string, idUsuario: number) {
    return this.transicion(
      id,
      'ANULAR',
      (p) => {
        if (!['BORRADOR', 'EN_REVISION', 'APROBADA'].includes(p.estado)) {
          throw new ReglaNegocio(`Una planilla ${p.estado.toLowerCase()} no puede anularse`);
        }
      },
      async () => ({ estado: 'ANULADA', anuladoPor: idUsuario, fechaAnulacion: new Date(), motivoAnulacion: motivo }),
    );
  }

  // ------------------------------------------------------ versiones y copias
  /**
   * Copia ítems, componentes (con snapshots y desglose tributario) y desglose de servicios.
   * Los costos administrativos del modelo anterior NO se copian: la nueva planilla es costo de
   * ejecución y la administración/pólizas se calculan en el Análisis financiero. Devuelve cuántos se omitieron.
   */
  private async copiarContenido(tx: Tx, idOrigen: number, idDestino: number) {
    const o = await tx.planillaCosto.findUniqueOrThrow({ where: { id: idOrigen }, include: INCLUDE_PLANILLA });
    for (const item of o.items) {
      const { id: _i, idPlanilla: _p, componentes, ...datosItem } = item;
      const nuevo = await tx.costoItem.create({ data: { ...datosItem, idPlanilla: idDestino } });
      for (const c of componentes) {
        const { id: _c, idItem: _it, recursos, composicionSnapshot, ...datosLinea } = c;
        const linea = await tx.itemComponente.create({
          data: { ...datosLinea, composicionSnapshot: composicionSnapshot ?? Prisma.DbNull, idItem: nuevo.id },
        });
        if (recursos.length) {
          await tx.itemComponenteRecurso.createMany({
            data: recursos.map(({ id: _r, idItemComponente: _x, ...r }) => ({ ...r, idItemComponente: linea.id })),
          });
        }
      }
    }
    const max = Math.max(o.ultimoCodigoItem, ...o.items.map((i) => Number(i.codigoItem) || 0));
    await tx.planillaCosto.update({ where: { id: idDestino }, data: { ultimoCodigoItem: max } });
    return { costosAdminNoCopiados: o.costosAdmin.length };
  }

  async nuevaVersion(id: number, idUsuario: number) {
    return this.prisma.tx(async (tx) => {
      const o = await tx.planillaCosto.findUnique({ where: { id } });
      if (!o) throw new NoEncontrado('Planilla', id);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('planilla:' || ${o.idProyecto}::text || ':' || ${o.codigoPlanilla}))`;
      const ultima = await tx.planillaCosto.findFirstOrThrow({
        where: { idProyecto: o.idProyecto, codigoPlanilla: o.codigoPlanilla },
        orderBy: { version: 'desc' },
      });
      if (ultima.id !== o.id) throw new ReglaNegocio(`Solo puede versionarse la última versión (v${ultima.version})`);
      if (['BORRADOR', 'EN_REVISION'].includes(o.estado)) {
        throw new Conflicto('Ya hay una versión abierta de esta planilla; edítela directamente', 'VERSION_ABIERTA');
      }
      const nueva = await tx.planillaCosto.create({
        data: {
          idProyecto: o.idProyecto,
          codigoPlanilla: o.codigoPlanilla,
          nombre: o.nombre,
          version: o.version + 1,
          idVersionAnterior: o.id,
          tipoCambio: o.tipoCambio,
          fechaTipoCambio: o.fechaTipoCambio,
          fuenteTipoCambio: o.fuenteTipoCambio,
          monedaConsolidacion: o.monedaConsolidacion,
          visualizacionMoneda: o.visualizacionMoneda,
          observaciones: o.observaciones,
          creadoPor: idUsuario,
        },
      });
      const copia = await this.copiarContenido(tx, o.id, nueva.id);
      const r = await this.calculo.recalcular(tx, nueva.id, idUsuario);
      // El costo de ejecución de la copia debe coincidir con el de la versión de origen. Si no coincide
      // (no debería), se registra la diferencia: nunca se responde con un error interno (DEF-006).
      const diferencia = r.costoEjecucion.minus(o.costoEjecucion);
      await this.audit.registrar(tx, {
        entidad: 'PLANILLA_COSTO',
        idRegistro: nueva.id,
        idProyecto: o.idProyecto,
        accion: 'NUEVA_VERSION',
        antes: { id: o.id, version: o.version, estado: o.estado, modelo: o.modeloCalculo, costoEjecucion: o.costoEjecucion },
        despues: { id: nueva.id, version: nueva.version, costoEjecucion: r.costoEjecucion, diferencia: diferencia.toString(), ...copia },
      });
      return { ...(await this.cargarCompleta(tx, nueva.id)), avisos: this.avisosCopia(copia.costosAdminNoCopiados, diferencia.isZero() ? null : diferencia.toString()) };
    });
  }

  async duplicar(id: number, d: { idProyectoDestino?: number; nombre?: string }, idUsuario: number) {
    const o = await this.prisma.planillaCosto.findUnique({ where: { id } });
    if (!o) throw new NoEncontrado('Planilla', id);
    const idProyecto = d.idProyectoDestino ?? o.idProyecto;
    if (!(await this.prisma.proyecto.findUnique({ where: { id: idProyecto } }))) throw new NoEncontrado('Proyecto destino', idProyecto);
    return this.prisma.tx(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('planillas-proyecto:' || ${idProyecto}::text))`;
      const nueva = await tx.planillaCosto.create({
        data: {
          idProyecto,
          codigoPlanilla: await this.siguienteCodigo(tx, idProyecto),
          nombre: d.nombre ?? `${o.nombre} (copia)`,
          tipoCambio: o.tipoCambio,
          fechaTipoCambio: o.fechaTipoCambio,
          fuenteTipoCambio: o.fuenteTipoCambio,
          monedaConsolidacion: o.monedaConsolidacion,
          visualizacionMoneda: o.visualizacionMoneda,
          observaciones: o.observaciones,
          creadoPor: idUsuario,
        },
      });
      const copia = await this.copiarContenido(tx, o.id, nueva.id);
      await this.calculo.recalcular(tx, nueva.id, idUsuario);
      await this.audit.registrar(tx, {
        entidad: 'PLANILLA_COSTO',
        idRegistro: nueva.id,
        idProyecto,
        accion: 'DUPLICAR',
        antes: { origen: `${o.codigoPlanilla} v${o.version}`, idOrigen: o.id },
        despues: { codigo: nueva.codigoPlanilla, ...copia },
      });
      return { ...(await this.cargarCompleta(tx, nueva.id)), avisos: this.avisosCopia(copia.costosAdminNoCopiados, null) };
    });
  }

  private avisosCopia(costosAdmin: number, diferencia: string | null) {
    const avisos: string[] = [];
    if (costosAdmin) {
      avisos.push(
        `La planilla de origen tenía ${costosAdmin} costo(s) administrativo(s) del modelo anterior; no se copiaron. Cárguelos en el Análisis financiero (administración sobre el precio de venta y pólizas).`,
      );
    }
    if (diferencia) avisos.push(`El costo de ejecución recalculado difiere del de origen en ${diferencia} USD.`);
    return avisos;
  }

  basesCalculo() {
    return this.prisma.baseCalculo.findMany({ where: { estado: 'ACTIVO' }, orderBy: { id: 'asc' } });
  }
}
