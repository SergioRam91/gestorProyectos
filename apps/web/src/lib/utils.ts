import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * DEF-003: las fechas sin hora (cierre de licitación, inicio/cierre de proyecto) llegan como medianoche UTC.
 * Convertirlas a la hora local las corría un día en Paraguay (UTC−3). Se tratan como fecha de calendario.
 */
const ES_FECHA_CALENDARIO = /^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/;

export function esFechaCalendario(v: string) {
  return ES_FECHA_CALENDARIO.test(v);
}

export function fecha(v: string | Date | null | undefined, conHora = false) {
  if (!v) return '—';
  const calendario = typeof v === 'string' && esFechaCalendario(v);
  const d = typeof v === 'string' ? new Date(calendario ? `${v.slice(0, 10)}T00:00:00Z` : v) : v;
  return new Intl.DateTimeFormat('es-PY', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(calendario ? { timeZone: 'UTC' } : {}),
    ...(conHora && !calendario ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(d);
}

/** Fecha de hoy en la zona del usuario (AAAA-MM-DD). toISOString() daría la fecha UTC. */
export function hoyLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Días de calendario desde hoy (local) hasta la fecha indicada. */
export function diasHasta(v: string) {
  const objetivo = Date.parse(`${v.slice(0, 10)}T00:00:00Z`);
  const hoy = Date.parse(`${hoyLocal()}T00:00:00Z`);
  return Math.round((objetivo - hoy) / 86400000);
}

export function relativo(v: string | Date) {
  const s = (Date.now() - new Date(v).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  if (s < 60) return 'hace instantes';
  if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
  if (s < 86400 * 30) return rtf.format(-Math.round(s / 86400), 'day');
  return fecha(v);
}

export function iniciales(nombre?: string, apellido?: string) {
  return `${nombre?.[0] ?? ''}${apellido?.[0] ?? ''}`.toUpperCase() || '?';
}

export function aFechaInput(v: string | null | undefined) {
  return v ? v.slice(0, 10) : '';
}
