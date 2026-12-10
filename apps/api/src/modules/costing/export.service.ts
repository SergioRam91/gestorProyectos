import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import PdfPrinter from 'pdfmake';
import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { etiqueta, formatCantidad, formatNumero, formatPorcentaje } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PlanillasService } from './planillas.service';

type Planilla = Awaited<ReturnType<PlanillasService['cargarCompleta']>>;

const usd = (v: unknown) => `US$ ${formatNumero(String(v), 2)}`;
// Las fuentes estándar de PDF no incluyen el símbolo ₲: se usa "Gs."
const pyg = (v: unknown) => `Gs. ${formatNumero(String(v), 0)}`;

@Injectable()
export class ExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly planillas: PlanillasService,
    private readonly audit: AuditService,
  ) {}

  private nombreArchivo(p: Planilla, ext: string) {
    return `${p.proyecto.codigoProyecto}_${p.codigoPlanilla}_v${p.version}.${ext}`.replace(/[^\w.-]/g, '_');
  }

  private async registrar(p: Planilla, formato: string) {
    await this.audit.registrar(this.prisma, {
      entidad: 'PLANILLA_COSTO',
      idRegistro: p.id,
      idProyecto: p.idProyecto,
      accion: `EXPORTAR_${formato}`,
    });
  }

  async excel(id: number) {
    const p = await this.planillas.cargarCompleta(this.prisma, id);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'ERP Costeo';
    wb.created = new Date();
    const ws = wb.addWorksheet('Planilla', { views: [{ state: 'frozen', ySplit: 8 }] });
    const fmtUsd = '#,##0.00;[Red]-#,##0.00';
    const fmtUnit = '#,##0.00####';

    ws.mergeCells('A1:K1');
    ws.getCell('A1').value = `Planilla de costos ${p.codigoPlanilla} v${p.version} — ${p.nombre}`;
    ws.getCell('A1').font = { bold: true, size: 14 };
    const info: [string, string][] = [
      ['Proyecto', `${p.proyecto.codigoProyecto} — ${p.proyecto.nombre}`],
      ['Empresa', p.proyecto.empresa.razonSocial],
      ['Estado', `${etiqueta(p.estado)}${p.fechaAprobacion ? ` (${p.fechaAprobacion.toISOString().slice(0, 10)})` : ''}`],
      ['Tipo de cambio', `${formatNumero(p.tipoCambio.toString(), 2)} PYG/USD (${p.fechaTipoCambio.toISOString().slice(0, 10)}${p.fuenteTipoCambio ? ` · ${p.fuenteTipoCambio}` : ''})`],
      ['Moneda de cálculo', `USD · consolidación en ${p.monedaConsolidacion} ${p.consolidacionLocal === 'POR_LINEA' ? 'línea por línea' : '(conversión del total)'}`],
    ];
    info.forEach(([k, v], i) => {
      ws.getCell(`A${i + 2}`).value = k;
      ws.getCell(`A${i + 2}`).font = { bold: true };
      ws.getCell(`C${i + 2}`).value = v;
    });

    const cab = ['Ítem', 'Código', 'Descripción', 'Marca', 'Modelo', 'Distribuidor', 'Cant.', 'Unid.', 'Moneda orig.', 'Unitario orig.', 'Unitario USD', 'Total USD', 'Reg. oport.', 'Modalidad', 'Incoterm', 'IVA contenido USD', 'Calidad del costo', 'Unitario Gs', 'Total Gs', 'Unidad contractual', 'Presentación', 'Cant. contractual'];
    const filaCab = ws.getRow(8);
    filaCab.values = cab;
    filaCab.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    filaCab.eachCell((c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } }));

    let r = 9;
    for (const item of p.items) {
      const fi = ws.getRow(r++);
      fi.values = [item.codigoItem, '', `${item.descripcion}${item.estado === 'EXCLUIDO' ? ' (EXCLUIDO)' : ''}`, '', '', '', '', '', '', '', '', Number(item.costoTotal), etiqueta(item.registroOportunidad)];
      fi.font = { bold: true };
      fi.getCell(12).numFmt = fmtUsd;
      fi.getCell(19).value = Number(item.costoTotalLocal);
      fi.getCell(19).numFmt = '#,##0';
      fi.getCell(20).value = item.unidadContractualSnapshot ?? '';
      fi.getCell(21).value = item.presentacionSnapshot ?? '';
      fi.getCell(22).value = Number(item.cantidadContractual);
      fi.eachCell((c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } }));
      for (const c of item.componentes) {
        const fc = ws.getRow(r++);
        fc.values = [
          '',
          c.codigoSnapshot,
          c.descripcionSnapshot + (c.costoModificado ? ' *' : ''),
          c.marcaSnapshot ?? '',
          c.modeloSnapshot ?? '',
          c.distribuidorSnapshot ?? '',
          Number(c.cantidad),
          c.unidadMedidaSnapshot,
          c.monedaOriginal,
          Number(c.costoUnitarioOriginal),
          Number(c.costoUnitarioSnapshot),
          Number(c.costoTotal),
          c.registroOportunidad ? `Sí${c.numeroRegistro ? ` (${c.numeroRegistro})` : ''}` : '',
          c.modalidadSnapshot ? etiqueta(c.modalidadSnapshot) : '',
          c.incotermSnapshot ?? '',
          // El crédito fiscal no forma parte de la planilla: se proyecta en el análisis financiero del proyecto
          c.ivaIncluido === null ? '' : Number(c.ivaIncluido),
          // Sin alternativa (costo de referencia, recursos o costo modificado): pendiente de confirmación
          c.estadoCosto ? etiqueta(c.estadoCosto) : 'Pendiente de confirmación',
          Number(c.costoUnitarioLocal),
          Number(c.costoTotalLocal),
        ];
        fc.getCell(18).numFmt = '#,##0';
        fc.getCell(19).numFmt = '#,##0';
        fc.getCell(16).numFmt = fmtUsd;
        fc.getCell(10).numFmt = fmtUnit;
        fc.getCell(11).numFmt = fmtUnit;
        fc.getCell(12).numFmt = fmtUsd;
        for (const rec of c.recursos) {
          const fr = ws.getRow(r++);
          fr.values = ['', '', `    ↳ ${rec.codigoSnapshot} ${rec.descripcionSnapshot}`, '', '', '', Number(rec.cantidad), rec.unidadMedidaSnapshot, rec.monedaOriginal, Number(rec.costoUnitarioOriginal), Number(rec.costoUnitarioUsd), Number(rec.costoTotalUsd), ''];
          fr.font = { italic: true, color: { argb: 'FF64748B' } };
          [10, 11].forEach((i) => (fr.getCell(i).numFmt = fmtUnit));
          fr.getCell(12).numFmt = fmtUsd;
        }
      }
    }

    const legacy = p.modeloCalculo === 'LEGACY_V1';
    if (legacy && p.costosAdmin.length) {
      // Planilla del modelo anterior: se muestran sus costos administrativos históricos
      r++;
      ws.getRow(r++).values = ['', '', 'COSTOS ADMINISTRATIVOS (MODELO ANTERIOR, HISTÓRICO)'];
      ws.getRow(r - 1).font = { bold: true };
      ws.getRow(r++).values = ['', '', 'Descripción', 'Categoría', 'Cálculo', 'Base', 'Porcentaje', '', '', 'Monto base', '', 'Importe USD'];
      ws.getRow(r - 1).font = { bold: true };
      for (const a of p.costosAdmin) {
        const f = ws.getRow(r++);
        f.values = ['', '', a.descripcion, etiqueta(a.categoria), etiqueta(a.tipoCalculo), a.baseCalculo?.nombre ?? '', a.porcentaje ? Number(a.porcentaje) / 100 : '', '', '', a.montoBase ? Number(a.montoBase) : '', '', Number(a.importe)];
        f.getCell(7).numFmt = '0.00##%';
        f.getCell(10).numFmt = fmtUsd;
        f.getCell(12).numFmt = fmtUsd;
      }
    }

    r++;
    const resumen: [string, unknown, boolean?][] = legacy
      ? [
          ['Costo de componentes', p.costoComponentes],
          ['Gestiones administrativas (modelo anterior)', p.costoGestiones],
          ['Administración externa (modelo anterior)', p.costoAdministrativoExterno],
          ['Administración interna (modelo anterior)', p.costoAdministrativoInterno],
          ['COSTO TOTAL HISTÓRICO (USD)', p.costoTotal, true],
          ['Costo de ejecución (USD, IVA incluido)', p.costoEjecucion],
        ]
      : [
          ['Costo de componentes', p.costoGrupoComponentes],
          ['Costo de servicios', p.costoGrupoServicios],
          ['Otros costos de ejecución', p.costoGrupoOtros],
          ['COSTO TOTAL DEL PROYECTO (USD, IVA incluido)', p.costoTotal, true],
          ['  Base imponible', p.baseImponible],
          ['  IVA contenido en las adquisiciones', p.ivaIncluido],
        ];
    for (const [k, v, negrita] of resumen) {
      const f = ws.getRow(r++);
      f.getCell(10).value = k;
      f.getCell(12).value = Number(v);
      f.getCell(12).numFmt = fmtUsd;
      if (negrita) f.font = { bold: true };
    }
    const fl = ws.getRow(r++);
    fl.getCell(10).value = 'Costo total consolidado en guaraníes (suma de las líneas)';
    fl.getCell(12).value = Number(p.totalesLocales.costoEjecucion);
    fl.getCell(12).numFmt = '#,##0';
    r++;
    ws.getCell(`C${r}`).value = legacy
      ? '* Costo unitario modificado manualmente. Planilla del modelo anterior: su total incluía administración y pólizas calculadas sobre el costo.'
      : '* Costo unitario modificado manualmente. Todos los costos incluyen IVA. La administración, las pólizas, los impuestos y la utilidad se calculan en el Análisis financiero.';
    ws.getCell(`C${r}`).font = { italic: true, size: 9 };

    [7, 14, 46, 14, 16, 22, 9, 7, 9, 14, 14, 15, 14].forEach((w, i) => (ws.getColumn(i + 1).width = w));
    await this.registrar(p, 'EXCEL');
    return { nombre: this.nombreArchivo(p, 'xlsx'), buffer: Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer) };
  }

  async pdf(id: number) {
    const p = await this.planillas.cargarCompleta(this.prisma, id);
    const printer = new PdfPrinter({
      Helvetica: { normal: 'Helvetica', bold: 'Helvetica-Bold', italics: 'Helvetica-Oblique', bolditalics: 'Helvetica-BoldOblique' },
    });
    const filas: TableCell[][] = [
      ['Ítem', 'Código', 'Descripción', 'Distribuidor', 'Cant.', 'Unitario USD', 'Total USD', 'Total Gs'].map((t) => ({ text: t, style: 'th' })),
    ];
    for (const item of p.items) {
      filas.push([
        { text: item.codigoItem, bold: true },
        {
          text: [
            `${item.descripcion}${item.estado === 'EXCLUIDO' ? ' (excluido)' : ''}`,
            item.unidadContractualSnapshot || item.presentacionSnapshot
              ? { text: `  · ${formatCantidad(item.cantidadContractual.toString())} ${item.unidadContractualSnapshot ?? ''}${item.presentacionSnapshot ? ` / ${item.presentacionSnapshot}` : ''}`, color: '#64748b', bold: false }
              : '',
          ],
          colSpan: 5,
          bold: true,
        },
        '',
        '',
        '',
        '',
        { text: usd(item.costoTotal), bold: true, alignment: 'right' },
        { text: pyg(item.costoTotalLocal), bold: true, alignment: 'right' },
      ]);
      for (const c of item.componentes) {
        filas.push([
          '',
          { text: c.codigoSnapshot, fontSize: 7 },
          {
            text: [
              c.descripcionSnapshot,
              c.marcaSnapshot ? { text: `  ${c.marcaSnapshot} ${c.modeloSnapshot ?? ''}`, color: '#64748b' } : '',
              c.registroOportunidad ? { text: '  [Reg. oportunidad]', color: '#0f766e' } : '',
              c.costoModificado ? { text: ' *', color: '#b45309' } : '',
            ],
          },
          { text: c.distribuidorSnapshot ?? '—', fontSize: 7 },
          { text: `${formatCantidad(c.cantidad.toString())} ${c.unidadMedidaSnapshot}`, alignment: 'right' },
          { text: usd(c.costoUnitarioSnapshot), alignment: 'right' },
          { text: usd(c.costoTotal), alignment: 'right' },
          { text: pyg(c.costoTotalLocal), alignment: 'right' },
        ]);
      }
    }
    const legacy = p.modeloCalculo === 'LEGACY_V1';
    const admin: TableCell[][] = [
      ['Descripción', 'Categoría', 'Cálculo', 'Importe USD'].map((t) => ({ text: t, style: 'th' })),
      ...p.costosAdmin.map((a) => [
        a.descripcion,
        etiqueta(a.categoria),
        a.tipoCalculo === 'PORCENTAJE' ? `${formatPorcentaje(a.porcentaje?.toString())} s/ ${a.baseCalculo?.nombre} (${usd(a.montoBase)})` : etiqueta(a.tipoCalculo),
        { text: usd(a.importe), alignment: 'right' as const },
      ]),
    ];
    const fila = (k: string, v: unknown, bold = false): TableCell[] => [{ text: k, bold }, { text: usd(v), bold, alignment: 'right' }];
    const resumen: TableCell[][] = [
      ...(legacy
        ? [
            fila('Costo de componentes', p.costoComponentes),
            fila('Gestiones (modelo anterior)', p.costoGestiones),
            fila('Administración externa (modelo anterior)', p.costoAdministrativoExterno),
            fila('Administración interna (modelo anterior)', p.costoAdministrativoInterno),
            fila('COSTO TOTAL HISTÓRICO', p.costoTotal, true),
          ]
        : [
            fila('Costo de componentes', p.costoGrupoComponentes),
            fila('Costo de servicios', p.costoGrupoServicios),
            fila('Otros costos de ejecución', p.costoGrupoOtros),
            fila('COSTO TOTAL DEL PROYECTO (IVA incluido)', p.costoTotal, true),
            fila('IVA contenido en las adquisiciones', p.ivaIncluido),
          ]),
      [
        { text: `Consolidado en guaraníes (TC ${formatNumero(p.tipoCambio.toString(), 2)}${p.consolidacionLocal === 'POR_LINEA' ? ', suma de las líneas' : ''})`, bold: true },
        { text: pyg(p.totalesLocales.costoEjecucion), alignment: 'right', bold: true },
      ],
    ];
    const contenido: Content[] = [
      { text: `Planilla de costos ${p.codigoPlanilla} · v${p.version}`, style: 'h1' },
      { text: p.nombre, style: 'h2' },
      {
        columns: [
          { text: [{ text: 'Proyecto: ', bold: true }, `${p.proyecto.codigoProyecto} — ${p.proyecto.nombre}`] },
          { text: [{ text: 'Empresa: ', bold: true }, p.proyecto.empresa.razonSocial] },
          { text: [{ text: 'Estado: ', bold: true }, etiqueta(p.estado)], width: 'auto' },
        ],
        margin: [0, 6, 0, 10],
      },
      { table: { headerRows: 1, widths: [22, 52, '*', 62, 46, 56, 60, 66], body: filas }, layout: 'lightHorizontalLines', fontSize: 8 },
      ...(legacy && p.costosAdmin.length
        ? [
            { text: 'Costos administrativos (modelo anterior, histórico)', style: 'h3' } as Content,
            { table: { headerRows: 1, widths: ['*', 110, 170, 70], body: admin }, layout: 'lightHorizontalLines', fontSize: 8 } as Content,
          ]
        : []),
      { text: 'Resumen', style: 'h3' },
      { table: { widths: ['*', 110], body: resumen }, layout: 'lightHorizontalLines', fontSize: 9, margin: [260, 0, 0, 0] },
      {
        text: legacy
          ? '* Costo unitario modificado manualmente. Planilla del modelo anterior: su total incluía administración y pólizas calculadas sobre el costo.'
          : '* Costo unitario modificado manualmente. Los costos incluyen IVA. Administración, pólizas, impuestos y utilidad: ver Análisis financiero.',
        fontSize: 7,
        italics: true,
        margin: [0, 10, 0, 0],
      },
    ];
    const doc: TDocumentDefinitions = {
      pageSize: 'A4',
      pageOrientation: 'landscape',
      pageMargins: [32, 32, 32, 40],
      defaultStyle: { font: 'Helvetica', fontSize: 9, color: '#0f172a' },
      styles: {
        h1: { fontSize: 15, bold: true },
        h2: { fontSize: 11, color: '#475569' },
        h3: { fontSize: 11, bold: true, margin: [0, 14, 0, 6] },
        th: { bold: true, color: '#475569', fontSize: 8 },
      },
      footer: (pag, total) => ({
        columns: [
          { text: `Generado ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · Moneda de cálculo USD`, fontSize: 7, color: '#94a3b8' },
          { text: `${pag} / ${total}`, alignment: 'right', fontSize: 7, color: '#94a3b8' },
        ],
        margin: [32, 10, 32, 0],
      }),
      info: { title: `${p.codigoPlanilla} v${p.version} ${p.nombre}` },
      content: contenido,
    };
    const pdf = printer.createPdfKitDocument(doc);
    const chunks: Buffer[] = [];
    const buffer = await new Promise<Buffer>((resolve, reject) => {
      pdf.on('data', (c: Buffer) => chunks.push(c));
      pdf.on('end', () => resolve(Buffer.concat(chunks)));
      pdf.on('error', reject);
      pdf.end();
    });
    await this.registrar(p, 'PDF');
    return { nombre: this.nombreArchivo(p, 'pdf'), buffer };
  }
}
