import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { convertirAUsd, costoLinea, type CondicionIva, type RubroCosto } from '@erp/shared';
import { contexto } from '../../common/contexto';
import { Conflicto, NoEncontrado, Prohibido, ReglaNegocio } from '../../common/errores';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CalculoService } from './calculo.service';
import { PlanillasService } from './planillas.service';
import { GastosIndirectosService } from '../indirectos/gastos-indirectos.service';
import { SnapshotService } from './snapshot.service';

export interface LineaEditar {
  cantidad?: string;
  registroOportunidad?: boolean;
  numeroRegistro?: string | null;
  costoUnitarioOriginal?: string;
  monedaOriginal?: 'USD' | 'PYG';
  restaurarCosto?: boolean;
  idAlternativa?: number | null;
  idDistribuidor?: number | null;
  rubroCosto?: RubroCosto;
  condicionIva?: CondicionIva;
  tasaIva?: string;
  porcentajeCreditoFiscal?: string | null;
}

const codigo3 = (n: number) => String(n).padStart(3, '0');

@Injectable()
export class DetalleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly calculo: CalculoService,
    private readonly snapshot: SnapshotService,
    private readonly planillas: PlanillasService,
    private readonly indirectos: GastosIndirectosService,
  ) {}

  /** Plantilla de toda mutación: bloquea, ejecuta, recalcula, audita y devuelve la planilla completa. */
  private async operar(
    idPlanilla: number,
    accion: string,
    fn: (tx: Tx, p: { tipoCambio: string; idProyecto: number }) => Promise<{ entidad?: string; id?: number | string; antes?: unknown; despues?: unknown }>,
  ) {
    const totalAntes = await this.prisma.planillaCosto.findUnique({ where: { id: idPlanilla }, select: { costoTotal: true } });
    return this.prisma.tx(async (tx) => {
      await this.calculo.bloquear(tx, idPlanilla);
      const p = await tx.planillaCosto.findUniqueOrThrow({ where: { id: idPlanilla }, select: { tipoCambio: true, idProyecto: true, revision: true } });
      // DEF-012: si el cliente informa la revisión que editó (If-Match), otra edición intermedia se rechaza
      const esperada = contexto().revisionEsperada;
      if (esperada !== undefined && esperada !== p.revision) {
        throw new Conflicto('La planilla fue modificada por otro usuario; se recargó la versión vigente', 'REVISION_DESACTUALIZADA');
      }
      const ev = await fn(tx, { tipoCambio: p.tipoCambio.toString(), idProyecto: p.idProyecto });
      const r = await this.calculo.recalcular(tx, idPlanilla);
      // §6/§11: los gastos indirectos del proyecto se vuelven a revisar contra los costos directos
      await this.indirectos.revisarDuplicadosProyecto(tx, p.idProyecto);
      await this.audit.registrar(tx, {
        entidad: ev.entidad ?? 'PLANILLA_COSTO',
        idRegistro: ev.id ?? idPlanilla,
        idProyecto: p.idProyecto,
        accion,
        antes: { ...(ev.antes as object), costoTotalPlanilla: totalAntes?.costoTotal },
        despues: { ...(ev.despues as object), idPlanilla, costoTotalPlanilla: r.costoTotal },
      });
      return this.planillas.cargarCompleta(tx, idPlanilla);
    });
  }

  private async planillaDeItem(idItem: number) {
    const i = await this.prisma.costoItem.findUnique({ where: { id: idItem }, select: { idPlanilla: true } });
    if (!i) throw new NoEncontrado('Ítem', idItem);
    return i.idPlanilla;
  }

  private async lineaYPlanilla(idLinea: number) {
    const l = await this.prisma.itemComponente.findUnique({ where: { id: idLinea }, include: { item: true } });
    if (!l) throw new NoEncontrado('Componente de ítem', idLinea);
    return l;
  }

  // ------------------------------------------------------ presentación contractual
  /**
   * Unidad y presentación contractual del ítem. Si no se indican, se propone la combinación predeterminada del
   * perfil de la entidad convocante del proyecto (si el perfil tiene una). Se guarda un snapshot del nombre.
   */
  private async contractual(tx: Tx, idProyecto: number, d: { idUnidadContractual?: number | null; idPresentacion?: number | null }, proponer: boolean) {
    let idUnidad = d.idUnidadContractual;
    let idPres = d.idPresentacion;
    if (proponer && idUnidad === undefined && idPres === undefined) {
      const pr = await tx.proyecto.findUniqueOrThrow({ where: { id: idProyecto }, select: { idPerfilEntidad: true } });
      if (pr.idPerfilEntidad) {
        const c = await tx.perfilEntidadCombinacion.findFirst({ where: { idPerfil: pr.idPerfilEntidad, predeterminada: true } });
        if (c) {
          idUnidad = c.idUnidad;
          idPres = c.idPresentacion;
        }
      }
    }
    const datos: Record<string, unknown> = {};
    if (idUnidad !== undefined) {
      const u = idUnidad ? await tx.unidadMedida.findUnique({ where: { id: idUnidad } }) : null;
      if (idUnidad && !u) throw new ReglaNegocio('La unidad de medida no existe', 'UNIDAD_INVALIDA');
      Object.assign(datos, { idUnidadContractual: idUnidad, unidadContractualSnapshot: u?.nombre ?? null });
    }
    if (idPres !== undefined) {
      const pz = idPres ? await tx.presentacion.findUnique({ where: { id: idPres } }) : null;
      if (idPres && (!pz || pz.estado !== 'ACTIVO')) throw new ReglaNegocio('La presentación no existe o está inactiva', 'PRESENTACION_INVALIDA');
      Object.assign(datos, { idPresentacion: idPres, presentacionSnapshot: pz?.nombre ?? null });
    }
    return datos;
  }

  // -------------------------------------------------------------------- ítems
  crearItem(idPlanilla: number, d: { descripcion: string; observaciones: string | null; idUnidadContractual?: number | null; idPresentacion?: number | null; cantidadContractual?: string }) {
    return this.operar(idPlanilla, 'ITEM_CREADO', async (tx, pl) => {
      const agg = await tx.costoItem.aggregate({ where: { idPlanilla }, _max: { numeroItem: true } });
      // DEF-019: el contador de la planilla nunca retrocede, así un código eliminado no se reutiliza
      const codigos = await tx.costoItem.findMany({ where: { idPlanilla }, select: { codigoItem: true } });
      const { ultimoCodigoItem } = await tx.planillaCosto.findUniqueOrThrow({ where: { id: idPlanilla }, select: { ultimoCodigoItem: true } });
      const siguiente = Math.max(ultimoCodigoItem, ...codigos.map((c) => Number(c.codigoItem) || 0)) + 1;
      await tx.planillaCosto.update({ where: { id: idPlanilla }, data: { ultimoCodigoItem: siguiente } });
      const item = await tx.costoItem.create({
        data: {
          idPlanilla,
          numeroItem: (agg._max.numeroItem ?? 0) + 1,
          codigoItem: codigo3(siguiente),
          descripcion: d.descripcion,
          observaciones: d.observaciones,
          ...(await this.contractual(tx, pl.idProyecto, d, true)),
          ...(d.cantidadContractual !== undefined ? { cantidadContractual: d.cantidadContractual } : {}),
        },
      });
      return { entidad: 'COSTO_ITEM', id: item.id, despues: item };
    });
  }

  async editarItem(
    idItem: number,
    d: { descripcion?: string; observaciones?: string | null; estado?: 'ACTIVO' | 'EXCLUIDO'; idUnidadContractual?: number | null; idPresentacion?: number | null; cantidadContractual?: string; motivoCambioUnidad?: string | null },
  ) {
    const idPlanilla = await this.planillaDeItem(idItem);
    const { idUnidadContractual, idPresentacion, cantidadContractual, motivoCambioUnidad, ...basicos } = d;
    const cambiaUnidad = idUnidadContractual !== undefined || idPresentacion !== undefined || cantidadContractual !== undefined;
    return this.operar(idPlanilla, cambiaUnidad ? 'ITEM_UNIDAD_CONTRACTUAL' : d.estado ? 'ITEM_ESTADO' : 'ITEM_EDITADO', async (tx, pl) => {
      const antes = await tx.costoItem.findUniqueOrThrow({ where: { id: idItem } });
      const contractual = cambiaUnidad ? await this.contractual(tx, pl.idProyecto, { idUnidadContractual, idPresentacion }, false) : {};
      const despues = await tx.costoItem.update({
        where: { id: idItem },
        data: {
          ...basicos,
          ...contractual,
          ...(cantidadContractual !== undefined ? { cantidadContractual } : {}),
          // Edición manual: la unidad deja de ser la propuesta por el perfil (trazabilidad)
          ...(cambiaUnidad ? { unidadEditadaManual: true } : {}),
        },
      });
      return {
        entidad: 'COSTO_ITEM',
        id: idItem,
        antes: cambiaUnidad ? { unidad: antes.unidadContractualSnapshot, presentacion: antes.presentacionSnapshot, cantidad: antes.cantidadContractual } : antes,
        despues: cambiaUnidad ? { unidad: despues.unidadContractualSnapshot, presentacion: despues.presentacionSnapshot, cantidad: despues.cantidadContractual, motivo: motivoCambioUnidad ?? null } : despues,
      };
    });
  }

  async eliminarItem(idItem: number) {
    const idPlanilla = await this.planillaDeItem(idItem);
    return this.operar(idPlanilla, 'ITEM_ELIMINADO', async (tx) => {
      const antes = await tx.costoItem.findUniqueOrThrow({ where: { id: idItem }, include: { componentes: { include: { recursos: true } } } });
      await tx.costoItem.delete({ where: { id: idItem } });
      await this.renumerar(tx, idPlanilla);
      return { entidad: 'COSTO_ITEM', id: idItem, antes };
    });
  }

  reordenar(idPlanilla: number, orden: number[]) {
    return this.operar(idPlanilla, 'ITEMS_REORDENADOS', async (tx) => {
      const items = await tx.costoItem.findMany({ where: { idPlanilla }, select: { id: true, codigoItem: true } });
      const actuales = new Set(items.map((i) => i.id));
      if (orden.length !== actuales.size || !orden.every((id) => actuales.has(id))) {
        throw new ReglaNegocio('El nuevo orden debe incluir exactamente todos los ítems de la planilla');
      }
      await this.renumerar(tx, idPlanilla, orden);
      return { despues: { orden } };
    });
  }

  /** Numeración visible 1..n. Usa un desplazamiento temporal para no violar la unicidad. */
  private async renumerar(tx: Tx, idPlanilla: number, orden?: number[]) {
    const ids = orden ?? (await tx.costoItem.findMany({ where: { idPlanilla }, orderBy: { numeroItem: 'asc' }, select: { id: true } })).map((i) => i.id);
    await tx.$executeRaw`UPDATE costo_item SET numero_item = numero_item + 100000 WHERE id_planilla = ${idPlanilla}`;
    for (const [i, id] of ids.entries()) await tx.costoItem.update({ where: { id }, data: { numeroItem: i + 1 } });
  }

  // ------------------------------------------------------- componentes de ítem
  async agregarComponente(
    idItem: number,
    d: { idComponente: number; idDistribuidor: number | null; idAlternativa?: number | null; usarCostoReferencia?: boolean; cantidad: string; registroOportunidad: boolean; numeroRegistro: string | null },
  ) {
    const idPlanilla = await this.planillaDeItem(idItem);
    return this.operar(idPlanilla, 'COMPONENTE_AGREGADO', async (tx, p) => {
      const snap = await this.snapshot.construir(tx, d.idComponente, d.idAlternativa ? null : d.idDistribuidor, p.tipoCambio, d.usarCostoReferencia, d.idAlternativa);
      const agg = await tx.itemComponente.aggregate({ where: { idItem }, _max: { orden: true } });
      const linea = await tx.itemComponente.create({
        data: {
          ...snap.linea,
          idItem,
          orden: (agg._max.orden ?? 0) + 1,
          cantidad: d.cantidad,
          registroOportunidad: d.registroOportunidad,
          numeroRegistro: d.registroOportunidad ? d.numeroRegistro : null,
          costoTotal: costoLinea(d.cantidad, String(snap.linea.costoUnitarioSnapshot)),
        },
      });
      if (snap.recursos.length) {
        await tx.itemComponenteRecurso.createMany({ data: snap.recursos.map((r) => ({ ...r, idItemComponente: linea.id })) });
      }
      return { entidad: 'ITEM_COMPONENTE', id: linea.id, despues: { ...linea, recursos: snap.recursos.length } };
    });
  }

  /** Recurso del catálogo de recursos como línea directa del ítem (snapshot del costo vigente). */
  async agregarLineaRecurso(idItem: number, d: { idRecurso: number; cantidad: string }) {
    const idPlanilla = await this.planillaDeItem(idItem);
    return this.operar(idPlanilla, 'RECURSO_AGREGADO', async (tx, p) => {
      const snap = await this.snapshot.construirRecurso(tx, d.idRecurso, p.tipoCambio);
      const agg = await tx.itemComponente.aggregate({ where: { idItem }, _max: { orden: true } });
      const linea = await tx.itemComponente.create({
        data: {
          ...snap.linea,
          idItem,
          orden: (agg._max.orden ?? 0) + 1,
          cantidad: d.cantidad,
          costoTotal: costoLinea(d.cantidad, String(snap.linea.costoUnitarioSnapshot)),
        },
      });
      return { entidad: 'ITEM_COMPONENTE', id: linea.id, despues: { ...linea } };
    });
  }

  async editarLinea(idLinea: number, d: LineaEditar, puedeModificarCosto: boolean) {
    const l = await this.lineaYPlanilla(idLinea);
    const cambiaFuente = d.restaurarCosto || d.idDistribuidor !== undefined || d.idAlternativa !== undefined;
    const tocaCosto = d.costoUnitarioOriginal !== undefined || d.monedaOriginal !== undefined || cambiaFuente;
    if (d.costoUnitarioOriginal !== undefined && !puedeModificarCosto) {
      throw new Prohibido('No tiene permiso para modificar el costo unitario aplicado (costeo.planilla.modificar_costo)');
    }
    const accion = d.costoUnitarioOriginal !== undefined ? 'COSTO_MODIFICADO' : tocaCosto ? 'COSTO_ACTUALIZADO' : 'COMPONENTE_EDITADO';
    return this.operar(l.item.idPlanilla, accion, async (tx, p) => {
      const antes = await tx.itemComponente.findUniqueOrThrow({ where: { id: idLinea } });
      const data: Prisma.ItemComponenteUncheckedUpdateInput = {};
      let unitario = antes.costoUnitarioSnapshot.toString();

      const editaTributo = d.condicionIva !== undefined || d.tasaIva !== undefined || d.porcentajeCreditoFiscal !== undefined;
      if (editaTributo && antes.ivaUnitarioSnapshot !== null && !cambiaFuente && d.costoUnitarioOriginal === undefined) {
        throw new ReglaNegocio(
          'El IVA y el crédito de esta línea provienen de la composición de su alternativa de adquisición: corrija la alternativa y restaure el costo',
          'TRIBUTO_DE_COMPOSICION',
        );
      }
      if (antes.tipoLinea === 'RECURSO' && (d.idAlternativa !== undefined || d.idDistribuidor !== undefined)) {
        throw new ReglaNegocio('Una línea de recurso no tiene distribuidor ni alternativa de adquisición', 'LINEA_RECURSO');
      }
      if (cambiaFuente && antes.tipoLinea === 'RECURSO') {
        // Vuelve a tomar el costo vigente del recurso (nueva fecha de referencia)
        const snap = await this.snapshot.construirRecurso(tx, antes.idRecursoInterno!, p.tipoCambio);
        const { rubroCosto: _r, condicionIva: _c, tasaIva: _t, porcentajeCreditoFiscal: _pc, ...costo } = snap.linea;
        Object.assign(data, costo);
        unitario = String(snap.linea.costoUnitarioSnapshot);
      } else if (cambiaFuente) {
        // Rehace el snapshot de costo desde el catálogo. DEF-016: al restaurar se respeta la alternativa
        // (o el distribuidor) de la línea, o el costo de referencia si no tenía; nunca se cambia en silencio.
        let idAlt: number | null = null;
        let idDist: number | null = null;
        if (d.idAlternativa !== undefined) idAlt = d.idAlternativa;
        else if (d.idDistribuidor !== undefined) idDist = d.idDistribuidor;
        else if (antes.idAlternativa) idAlt = antes.idAlternativa;
        else idDist = antes.idDistribuidor;
        const snap = await this.snapshot.construir(tx, antes.idComponente!, idDist, p.tipoCambio, idAlt === null && idDist === null, idAlt);
        Object.assign(data, snap.linea);
        delete (data as Record<string, unknown>).idComponente;
        // Sin composición, el desglose tributario editado en la línea se conserva al restaurar el costo
        if (snap.linea.ivaUnitarioSnapshot === null) {
          for (const k of ['rubroCosto', 'condicionIva', 'tasaIva', 'porcentajeCreditoFiscal'] as const) delete (data as Record<string, unknown>)[k];
        }
        unitario = String(snap.linea.costoUnitarioSnapshot);
        await tx.itemComponenteRecurso.deleteMany({ where: { idItemComponente: idLinea } });
        if (snap.recursos.length) {
          await tx.itemComponenteRecurso.createMany({ data: snap.recursos.map((r) => ({ ...r, idItemComponente: idLinea })) });
        }
      } else if (d.costoUnitarioOriginal !== undefined) {
        if ((await tx.itemComponenteRecurso.count({ where: { idItemComponente: idLinea } })) > 0) {
          throw new ReglaNegocio('El costo de un servicio por recursos se modifica ajustando sus recursos');
        }
        const moneda = d.monedaOriginal ?? antes.monedaOriginal;
        unitario = convertirAUsd(d.costoUnitarioOriginal, moneda, p.tipoCambio);
        Object.assign(data, {
          costoUnitarioOriginal: d.costoUnitarioOriginal,
          monedaOriginal: moneda,
          costoUnitarioSnapshot: unitario,
          costoModificado: true,
          fechaCosto: new Date(),
          // El importe manual reemplaza la composición: el IVA vuelve a desglosarse con la tasa de la
          // línea y el costo queda pendiente de confirmación (la composición sigue en el snapshot JSON)
          ivaUnitarioSnapshot: null,
          creditoUnitarioSnapshot: null,
          costoEconomicoUnitarioSnapshot: null,
          estadoCosto: null,
        });
      }
      const cantidad = d.cantidad ?? antes.cantidad.toString();
      if (d.cantidad !== undefined) data.cantidad = d.cantidad;
      if (d.registroOportunidad !== undefined) data.registroOportunidad = d.registroOportunidad;
      if (d.numeroRegistro !== undefined) data.numeroRegistro = d.numeroRegistro;
      if (d.registroOportunidad === false) data.numeroRegistro = null;
      if (d.rubroCosto !== undefined) data.rubroCosto = d.rubroCosto;
      if (d.condicionIva !== undefined) data.condicionIva = d.condicionIva;
      if (d.tasaIva !== undefined) data.tasaIva = d.tasaIva;
      if (d.porcentajeCreditoFiscal !== undefined) data.porcentajeCreditoFiscal = d.porcentajeCreditoFiscal;
      data.costoTotal = costoLinea(cantidad, unitario);
      const despues = await tx.itemComponente.update({ where: { id: idLinea }, data });
      return { entidad: 'ITEM_COMPONENTE', id: idLinea, antes, despues };
    });
  }

  async eliminarLinea(idLinea: number) {
    const l = await this.lineaYPlanilla(idLinea);
    return this.operar(l.item.idPlanilla, 'COMPONENTE_QUITADO', async (tx) => {
      const antes = await tx.itemComponente.findUniqueOrThrow({ where: { id: idLinea }, include: { recursos: true } });
      await tx.itemComponente.delete({ where: { id: idLinea } });
      return { entidad: 'ITEM_COMPONENTE', id: idLinea, antes };
    });
  }

  private async recursoSnap(idRecursoSnap: number) {
    const r = await this.prisma.itemComponenteRecurso.findUnique({
      where: { id: idRecursoSnap },
      include: { itemComponente: { include: { item: true } } },
    });
    if (!r) throw new NoEncontrado('Recurso de servicio', idRecursoSnap);
    return r;
  }

  /**
   * Copia de trabajo del servicio (§4.3): ajusta la cantidad de un recurso o restaura uno quitado. Se conserva la
   * cantidad de la composición estándar (cantidad_original) para comparar; el catálogo no cambia.
   */
  async editarRecurso(idRecursoSnap: number, d: { cantidad?: string; eliminado?: false }) {
    const r = await this.recursoSnap(idRecursoSnap);
    return this.operar(r.itemComponente.item.idPlanilla, d.eliminado === false ? 'RECURSO_SERVICIO_RESTAURADO' : 'RECURSO_SERVICIO_EDITADO', async (tx) => {
      const cantidad = d.cantidad ?? r.cantidad.toString();
      await tx.itemComponenteRecurso.update({
        where: { id: idRecursoSnap },
        data: {
          cantidad,
          costoTotalUsd: costoLinea(cantidad, r.costoUnitarioUsd.toString()),
          ...(d.eliminado === false ? { eliminado: false } : {}),
          // Copias anteriores a la reingeniería: la cantidad estándar es la que tenía antes del primer ajuste
          ...(r.origen === 'ESTANDAR' && r.cantidadOriginal === null ? { cantidadOriginal: r.cantidad } : {}),
        },
      });
      await this.recomponerServicio(tx, r.idItemComponente, true);
      return {
        entidad: 'ITEM_COMPONENTE',
        id: r.idItemComponente,
        antes: { recurso: r.codigoSnapshot, cantidad: r.cantidad, eliminado: r.eliminado },
        despues: { recurso: r.codigoSnapshot, cantidad, eliminado: d.eliminado ?? r.eliminado },
      };
    });
  }

  /** Agrega un recurso del catálogo de recursos a la copia de trabajo de un servicio por recursos. */
  async agregarRecursoServicio(idLinea: number, d: { idRecurso: number; cantidad: string }) {
    const l = await this.lineaYPlanilla(idLinea);
    return this.operar(l.item.idPlanilla, 'RECURSO_SERVICIO_AGREGADO', async (tx, p) => {
      const linea = await tx.itemComponente.findUniqueOrThrow({ where: { id: idLinea }, include: { recursos: true } });
      if (!linea.recursos.length) throw new ReglaNegocio('Solo los servicios por recursos tienen composición editable en la planilla', 'LINEA_SIN_COMPOSICION');
      const repetido = linea.recursos.find((x) => x.idRecursoInterno === d.idRecurso);
      if (repetido) {
        throw new ReglaNegocio(
          repetido.eliminado ? 'El recurso ya está en la composición (quitado): restáurelo en lugar de agregarlo' : 'El recurso ya está en la composición: ajuste su cantidad',
          'RECURSO_DUPLICADO',
        );
      }
      const snap = await this.snapshot.recursoAgregado(tx, d.idRecurso, d.cantidad, p.tipoCambio);
      const nuevo = await tx.itemComponenteRecurso.create({ data: { ...snap, idItemComponente: idLinea } });
      await this.recomponerServicio(tx, idLinea, true);
      return { entidad: 'ITEM_COMPONENTE', id: idLinea, despues: { recursoAgregado: nuevo.codigoSnapshot, cantidad: d.cantidad } };
    });
  }

  /** Quita un recurso de la copia de trabajo: los agregados se borran; los de la composición estándar se marcan. */
  async quitarRecursoServicio(idRecursoSnap: number) {
    const r = await this.recursoSnap(idRecursoSnap);
    return this.operar(r.itemComponente.item.idPlanilla, 'RECURSO_SERVICIO_QUITADO', async (tx) => {
      const activos = await tx.itemComponenteRecurso.count({ where: { idItemComponente: r.idItemComponente, eliminado: false } });
      if (!r.eliminado && activos <= 1) throw new ReglaNegocio('El servicio debe conservar al menos un recurso: quite la línea del servicio', 'SERVICIO_SIN_RECURSOS');
      if (r.origen === 'AGREGADO') await tx.itemComponenteRecurso.delete({ where: { id: idRecursoSnap } });
      else
        await tx.itemComponenteRecurso.update({
          where: { id: idRecursoSnap },
          data: { eliminado: true, ...(r.cantidadOriginal === null ? { cantidadOriginal: r.cantidad } : {}) },
        });
      await this.recomponerServicio(tx, r.idItemComponente, true);
      return { entidad: 'ITEM_COMPONENTE', id: r.idItemComponente, antes: { recurso: r.codigoSnapshot, cantidad: r.cantidad, origen: r.origen } };
    });
  }

  /** Recalcula el costo unitario de una línea de servicio a partir de su desglose. */
  async recomponerServicio(tx: Tx, idLinea: number, marcarModificado: boolean) {
    const linea = await tx.itemComponente.findUniqueOrThrow({ where: { id: idLinea }, include: { recursos: true } });
    const unitario = this.snapshot.sumarRecursos(linea.recursos);
    await tx.itemComponente.update({
      where: { id: idLinea },
      data: {
        costoUnitarioOriginal: unitario,
        costoUnitarioSnapshot: unitario,
        costoTotal: costoLinea(linea.cantidad.toString(), unitario),
        ...(marcarModificado ? { costoModificado: true } : {}),
      },
    });
  }

  // -------------------------------------------------------- costos administrativos (reemplazados)
  /**
   * Reingeniería 2026-12: la administración interna/externa y las pólizas ya no forman parte del costo
   * de ejecución. Se calculan en el Análisis financiero sobre el precio de venta. Las filas históricas
   * de planillas LEGACY_V1 se conservan en solo lectura.
   */
  costosAdminReemplazados(): never {
    throw new ReglaNegocio(
      'Los costos administrativos y las pólizas ya no se cargan en la planilla de costos: se calculan en el Análisis financiero del proyecto sobre el precio de venta (administración interna sobre el precio bruto, externa sobre el precio neto).',
      'COSTOS_ADMIN_REEMPLAZADOS',
    );
  }
}
