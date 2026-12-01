/** Formateo para presentación (es-PY). No usar para cálculos. */
const nf = (min: number, max: number) =>
  new Intl.NumberFormat('es-PY', { minimumFractionDigits: min, maximumFractionDigits: max });

const f2 = nf(2, 2);
const f0 = nf(0, 0);
const fq = nf(0, 4);

export function formatMonto(valor: string | number | null | undefined, moneda: 'USD' | 'PYG' | string = 'USD'): string {
  if (valor === null || valor === undefined || valor === '') return '—';
  const n = Number(valor);
  if (moneda === 'PYG') return `₲ ${f0.format(n)}`;
  return `US$ ${f2.format(n)}`;
}

export function formatNumero(valor: string | number | null | undefined, decimales = 2): string {
  if (valor === null || valor === undefined || valor === '') return '—';
  return nf(decimales, decimales).format(Number(valor));
}

export function formatCantidad(valor: string | number | null | undefined): string {
  if (valor === null || valor === undefined || valor === '') return '—';
  return fq.format(Number(valor));
}

export function formatPorcentaje(valor: string | number | null | undefined): string {
  if (valor === null || valor === undefined || valor === '') return '—';
  return `${nf(0, 4).format(Number(valor))} %`;
}
