import type { Paginacion } from '@erp/shared';

export interface Pagina<T> {
  datos: T[];
  total: number;
  page: number;
  pageSize: number;
  paginas: number;
}

export function skipTake(p: Paginacion) {
  return { skip: (p.page - 1) * p.pageSize, take: p.pageSize };
}

export function pagina<T>(datos: T[], total: number, p: Paginacion): Pagina<T> {
  return { datos, total, page: p.page, pageSize: p.pageSize, paginas: Math.max(1, Math.ceil(total / p.pageSize)) };
}

/** Orden seguro: solo campos permitidos (evita inyectar ordenamientos arbitrarios). */
export function orden<K extends string>(p: Paginacion, permitidos: readonly K[], porDefecto: K) {
  const campo = (permitidos as readonly string[]).includes(p.sort ?? '') ? (p.sort as K) : porDefecto;
  return { [campo]: p.dir } as Record<K, 'asc' | 'desc'>;
}
