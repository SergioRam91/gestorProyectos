import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { Readable } from 'stream';
import { componenteSchema } from '@erp/shared';
import { ReglaNegocio } from '../../common/errores';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ComponentesService, FiltroComponentes, INCLUDE_COMPONENTE } from './componentes.service';

/** Columnas del archivo de intercambio (import y export usan el mismo formato). */
export const COLUMNAS = [
  'codigo',
  'descripcion',
  'tipo',
  'modo_costo',
  'costo_referencia',
  'moneda',
  'unidad',
  'marca',
  'modelo',
  'pais',
  'distribuidor',
  'estado',
  'rubro',
  'condicion_iva',
  'tasa_iva',
  'credito_fiscal',
] as const;

/** Texto que una planilla de cálculo interpretaría como fórmula (CSV/Excel injection). */
const PATRON_FORMULA = /^[=+@\t\r]|^-[^0-9.]/;
/** DEF-009: neutraliza celdas de texto en la exportación anteponiendo un apóstrofo. */
export const celdaSegura = (v: unknown) => (typeof v === 'string' && PATRON_FORMULA.test(v) ? `'${v}` : v);

export interface FilaResultado {
  fila: number;
  codigo: string;
  accion: 'CREAR' | 'ACTUALIZAR' | 'ERROR';
  errores: string[];
}

const txt = (v: unknown) => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object' && v && 'text' in v) return String((v as { text: unknown }).text).trim();
  if (typeof v === 'object' && v && 'result' in v) return String((v as { result: unknown }).result).trim();
  return String(v).trim();
};

@Injectable()
export class ImportExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly componentes: ComponentesService,
  ) {}

  private async leer(buffer: Buffer, nombre: string) {
    const wb = new ExcelJS.Workbook();
    try {
      if (nombre.toLowerCase().endsWith('.csv')) {
        await wb.csv.read(Readable.from(buffer), { parserOptions: { delimiter: buffer.includes(';') && !buffer.includes(',') ? ';' : ',' } });
      } else {
        await wb.xlsx.load(buffer as unknown as ArrayBuffer);
      }
    } catch {
      // DEF-027: un archivo dañado o que no es una planilla válida es un error del usuario, no del servidor
      throw new ReglaNegocio('No se pudo leer el archivo: está dañado o no es un Excel/CSV válido', 'ARCHIVO_ILEGIBLE');
    }
    const hoja = wb.worksheets[0];
    if (!hoja) throw new ReglaNegocio('El archivo no tiene hojas');
    const cabecera = (hoja.getRow(1).values as unknown[]).slice(1).map((v) => txt(v).toLowerCase());
    const faltantes = ['codigo', 'descripcion', 'tipo', 'unidad'].filter((c) => !cabecera.includes(c));
    if (faltantes.length) throw new ReglaNegocio(`Faltan columnas obligatorias: ${faltantes.join(', ')}`);
    const filas: { numero: number; datos: Record<string, string> }[] = [];
    hoja.eachRow((row, numero) => {
      if (numero === 1) return;
      const vals = (row.values as unknown[]).slice(1);
      const datos: Record<string, string> = {};
      cabecera.forEach((c, i) => (datos[c] = txt(vals[i])));
      if (Object.values(datos).some((v) => v !== '')) filas.push({ numero, datos });
    });
    if (filas.length > 5000) throw new ReglaNegocio('Máximo 5000 filas por importación');
    return filas;
  }

  /**
   * Importa componentes. En modo "previsualizar" solo valida; en "confirmar" aplica todo
   * en una única transacción (todo o nada). Crea marcas/distribuidores faltantes si se indica.
   */
  async importar(buffer: Buffer, nombre: string, confirmar: boolean, crearFaltantes: boolean, idUsuario: number) {
    const filas = await this.leer(buffer, nombre);
    const [unidades, marcas, paises, distribuidores, existentes] = await Promise.all([
      this.prisma.unidadMedida.findMany(),
      this.prisma.marca.findMany(),
      this.prisma.paisProcedencia.findMany(),
      this.prisma.distribuidor.findMany(),
      this.prisma.componente.findMany({ select: { id: true, codigoComponente: true, tipoComponente: true, modoCosto: true } }),
    ]);
    const k = (s: string) => s.trim().toLowerCase();
    const mUnidad = new Map(unidades.flatMap((u) => [[k(u.abreviatura), u.id], [k(u.nombre), u.id]]));
    const mMarca = new Map(marcas.map((m) => [k(m.nombre), m.id]));
    const mPais = new Map(paises.flatMap((p) => [[k(p.codigo), p.id], [k(p.nombre), p.id]]));
    const mDist = new Map(distribuidores.map((d) => [k(d.razonSocial), d.id]));
    const mExist = new Map(existentes.map((e) => [e.codigoComponente, e]));
    const vistos = new Set<string>();
    const marcasNuevas = new Set<string>();
    const distNuevos = new Set<string>();

    const resultados: FilaResultado[] = [];
    const validas: { fila: number; codigo: string; datos: ReturnType<typeof componenteSchema.parse>; marca?: string; dist?: string; estado: 'ACTIVO' | 'INACTIVO' }[] = [];

    for (const { numero, datos } of filas) {
      const errores: string[] = [];
      const codigo = datos.codigo?.toUpperCase() ?? '';
      if (vistos.has(codigo)) errores.push('Código repetido dentro del archivo');
      vistos.add(codigo);
      const idUnidad = mUnidad.get(k(datos.unidad ?? ''));
      if (!idUnidad) errores.push(`Unidad "${datos.unidad}" inexistente`);
      let idMarca: number | null = null;
      if (datos.marca) {
        idMarca = mMarca.get(k(datos.marca)) ?? null;
        if (!idMarca) crearFaltantes ? marcasNuevas.add(datos.marca) : errores.push(`Marca "${datos.marca}" inexistente`);
      }
      let idDist: number | null = null;
      if (datos.distribuidor) {
        idDist = mDist.get(k(datos.distribuidor)) ?? null;
        if (!idDist) crearFaltantes ? distNuevos.add(datos.distribuidor) : errores.push(`Distribuidor "${datos.distribuidor}" inexistente`);
      }
      let idPais: number | null = null;
      if (datos.pais) {
        idPais = mPais.get(k(datos.pais)) ?? null;
        if (!idPais) errores.push(`País "${datos.pais}" inexistente`);
      }
      const tipo = (datos.tipo ?? '').toUpperCase();
      // DEF-029: no se aceptan valores que una planilla de cálculo ejecutaría como fórmula
      for (const campo of ['descripcion', 'modelo', 'marca', 'distribuidor'] as const) {
        if (datos[campo] && PATRON_FORMULA.test(datos[campo])) errores.push(`${campo}: no puede comenzar con =, +, -, @ (se interpretaría como fórmula)`);
      }
      // DEF-028: los servicios por recursos tienen costo calculado; no se crean por importación
      if (tipo === 'SERVICIO' && (datos.modo_costo ?? '').toUpperCase() === 'POR_RECURSOS') {
        errores.push('modo_costo: los servicios por recursos se arman en la aplicación (su costo se calcula a partir de los recursos)');
      }
      const parse = componenteSchema.safeParse({
        codigoComponente: codigo,
        descripcion: datos.descripcion,
        tipoComponente: tipo,
        modoCosto: tipo === 'SERVICIO' ? (datos.modo_costo || 'DIRECTO').toUpperCase() : null,
        costoUnitarioReferencia: datos.costo_referencia || '0',
        monedaReferencia: (datos.moneda || 'USD').toUpperCase(),
        idUnidadMedida: idUnidad ?? 1,
        idMarca,
        modelo: datos.modelo,
        idPaisProcedencia: idPais,
        idDistribuidor: idDist,
        ...(datos.rubro ? { rubroCosto: datos.rubro.toUpperCase() } : {}),
        ...(datos.condicion_iva ? { condicionIva: datos.condicion_iva.toUpperCase() } : {}),
        ...(datos.tasa_iva ? { tasaIva: datos.tasa_iva } : {}),
        porcentajeCreditoFiscal: datos.credito_fiscal || null,
      });
      if (!parse.success) errores.push(...parse.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
      const existente = mExist.get(codigo);
      if (existente && parse.success && existente.tipoComponente !== parse.data.tipoComponente) {
        errores.push('No se puede cambiar el tipo (bien/servicio) de un componente existente');
      }
      if (existente?.modoCosto === 'POR_RECURSOS') errores.push('Los servicios por recursos no se actualizan por importación');
      const estado = (datos.estado || 'ACTIVO').toUpperCase();
      if (!['ACTIVO', 'INACTIVO'].includes(estado)) errores.push('Estado inválido');
      resultados.push({ fila: numero, codigo, accion: errores.length ? 'ERROR' : existente ? 'ACTUALIZAR' : 'CREAR', errores });
      if (!errores.length && parse.success) {
        validas.push({
          fila: numero,
          codigo,
          datos: parse.data,
          marca: idMarca ? undefined : datos.marca || undefined,
          dist: idDist ? undefined : datos.distribuidor || undefined,
          estado: estado as 'ACTIVO' | 'INACTIVO',
        });
      }
    }

    const resumen = {
      total: resultados.length,
      crear: resultados.filter((r) => r.accion === 'CREAR').length,
      actualizar: resultados.filter((r) => r.accion === 'ACTUALIZAR').length,
      errores: resultados.filter((r) => r.accion === 'ERROR').length,
      marcasNuevas: [...marcasNuevas],
      distribuidoresNuevos: [...distNuevos],
    };
    if (!confirmar) return { confirmado: false, resumen, resultados };
    if (resumen.errores) throw new ReglaNegocio('El archivo tiene errores; corríjalos antes de confirmar', 'IMPORTACION_CON_ERRORES', resultados.filter((r) => r.errores.length));

    await this.prisma.tx(async (tx) => {
      for (const nombreMarca of marcasNuevas) mMarca.set(k(nombreMarca), (await tx.marca.create({ data: { nombre: nombreMarca } })).id);
      for (const rs of distNuevos) mDist.set(k(rs), (await tx.distribuidor.create({ data: { razonSocial: rs } })).id);
      for (const v of validas) {
        const data = {
          ...v.datos,
          rubroCosto: v.datos.rubroCosto ?? (v.datos.tipoComponente === 'BIEN' ? 'BIEN' : 'SERVICIO'),
          idMarca: v.marca ? mMarca.get(k(v.marca))! : v.datos.idMarca,
          idDistribuidor: v.dist ? mDist.get(k(v.dist))! : v.datos.idDistribuidor,
          estado: v.estado,
        };
        const ex = mExist.get(v.codigo);
        if (ex) {
          const antes = await tx.componente.findUniqueOrThrow({ where: { id: ex.id } });
          const { tipoComponente: _t, codigoComponente: _c, ...upd } = data;
          const c = await tx.componente.update({ where: { id: ex.id }, data: upd });
          if (!c.costoUnitarioReferencia.equals(antes.costoUnitarioReferencia) || c.monedaReferencia !== antes.monedaReferencia) {
            await tx.historialPrecio.create({
              data: { idComponente: c.id, costoAnterior: antes.costoUnitarioReferencia, costoNuevo: c.costoUnitarioReferencia, moneda: c.monedaReferencia, origen: 'IMPORTACION', idUsuario },
            });
          }
        } else {
          const c = await tx.componente.create({ data });
          if (c.costoUnitarioReferencia.gt(0)) {
            await tx.historialPrecio.create({
              data: { idComponente: c.id, costoNuevo: c.costoUnitarioReferencia, moneda: c.monedaReferencia, origen: 'IMPORTACION', idUsuario },
            });
          }
        }
      }
      await this.audit.registrar(tx, { entidad: 'COMPONENTE', idRegistro: 'IMPORTACION', accion: 'IMPORTAR', despues: { archivo: nombre, ...resumen } });
    }, );
    return { confirmado: true, resumen, resultados };
  }

  async exportar(f: Partial<FiltroComponentes>, formato: 'xlsx' | 'csv') {
    const datos = await this.prisma.componente.findMany({
      where: this.componentes.where(f),
      include: INCLUDE_COMPONENTE,
      orderBy: { codigoComponente: 'asc' },
    });
    const wb = new ExcelJS.Workbook();
    wb.creator = 'ERP Costeo';
    const ws = wb.addWorksheet('Componentes');
    ws.columns = COLUMNAS.map((c) => ({ header: c, key: c, width: c === 'descripcion' ? 50 : 18 }));
    for (const c of datos) {
      const fila = {
        codigo: c.codigoComponente,
        descripcion: c.descripcion,
        tipo: c.tipoComponente,
        modo_costo: c.modoCosto ?? '',
        costo_referencia: Number(c.costoUnitarioReferencia),
        moneda: c.monedaReferencia,
        unidad: c.unidadMedida.abreviatura,
        marca: c.marca?.nombre ?? '',
        modelo: c.modelo ?? '',
        pais: c.paisProcedencia?.codigo ?? '',
        distribuidor: c.distribuidor?.razonSocial ?? '',
        estado: c.estado,
        rubro: c.rubroCosto,
        condicion_iva: c.condicionIva,
        tasa_iva: Number(c.tasaIva),
        credito_fiscal: c.porcentajeCreditoFiscal === null ? '' : Number(c.porcentajeCreditoFiscal),
      };
      ws.addRow(Object.fromEntries(Object.entries(fila).map(([k, v]) => [k, celdaSegura(v)])));
    }
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    const buffer = formato === 'csv' ? await wb.csv.writeBuffer() : await wb.xlsx.writeBuffer();
    return Buffer.from(buffer as ArrayBuffer);
  }

  async plantilla() {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Componentes');
    ws.columns = COLUMNAS.map((c) => ({ header: c, key: c, width: 20 }));
    ws.getRow(1).font = { bold: true };
    const ayuda = wb.addWorksheet('Instrucciones');
    [
      ['Columna', 'Descripción'],
      ['codigo', 'Obligatorio. Código interno único (letras, números, . _ - /). Si existe, se actualiza.'],
      ['descripcion', 'Obligatorio.'],
      ['tipo', 'Obligatorio. BIEN o SERVICIO.'],
      ['modo_costo', 'Solo servicios: DIRECTO (por defecto). Los servicios por recursos se arman en la aplicación.'],
      ['costo_referencia', 'Costo unitario de referencia (punto decimal).'],
      ['moneda', 'USD (por defecto) o PYG.'],
      ['unidad', 'Obligatorio. Abreviatura o nombre de unidad existente (u, h, día, mes, gl, lic...).'],
      ['marca / distribuidor', 'Nombre existente; puede crearse automáticamente al importar.'],
      ['pais', 'Código ISO de 2 letras (US, CN, TW...) o nombre.'],
      ['estado', 'ACTIVO (por defecto) o INACTIVO.'],
      ['rubro', 'Opcional: BIEN, EQUIPO, HARDWARE, LICENCIA, SERVICIO, MANO_OBRA, INSTALACION, CONFIGURACION, TRANSPORTE, VIATICOS, CONSUMIBLES, OTRO.'],
      ['condicion_iva', 'GRAVADO (por defecto), EXENTO o NO_GRAVADO. El costo se registra CON IVA incluido.'],
      ['tasa_iva', 'Tasa de IVA incluida en el costo (10 por defecto).'],
      ['credito_fiscal', '% del IVA incluido que es crédito fiscal recuperable (vacío = no configurado: no se asume crédito).'],
    ].forEach((r) => ayuda.addRow(r));
    ayuda.getColumn(1).width = 22;
    ayuda.getColumn(2).width = 90;
    return Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  }
}
