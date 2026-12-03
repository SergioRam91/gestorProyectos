/**
 * Cliente HTTP de la API. Todas las solicitudes van a /api (Next las reenvía a la API),
 * con cookies httpOnly y la cabecera anti-CSRF. Si el token de acceso venció, intenta
 * renovarlo una vez con el refresh token y repite la solicitud.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    public codigo: string,
    message: string,
    public detalles?: { campo: string; mensaje: string }[] | unknown,
  ) {
    super(message);
  }
}

let refrescando: Promise<boolean> | null = null;

async function refrescar() {
  refrescando ??= fetch('/api/auth/refresh', { method: 'POST', headers: { 'x-requested-with': 'erp-web' } })
    .then((r) => r.ok)
    .finally(() => setTimeout(() => (refrescando = null), 0));
  return refrescando;
}

type Opciones = { method?: string; body?: unknown; form?: FormData; reintento?: boolean; headers?: Record<string, string>; clave?: string };

function claveIdempotencia() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function api<T = unknown>(url: string, o: Opciones = {}): Promise<T> {
  const metodo = o.method ?? (o.body !== undefined || o.form ? 'POST' : 'GET');
  const headers: Record<string, string> = { 'x-requested-with': 'erp-web', ...(o.headers ?? {}) };
  if (o.body !== undefined) headers['content-type'] = 'application/json';
  // DEF-013: cada alta lleva una clave de idempotencia; si la red se corta, el reintento usa la MISMA clave
  // y el servidor devuelve la respuesta original en lugar de duplicar el registro.
  // (Las simulaciones no persisten nada: no necesitan clave.)
  const clave = metodo === 'POST' && !url.startsWith('/auth/') && !url.endsWith('/simular') ? (o.clave ?? claveIdempotencia()) : undefined;
  if (clave) headers['idempotency-key'] = clave;
  let res: Response | undefined;
  for (let intento = 0; !res; intento++) {
    try {
      res = await fetch(`/api${url}`, {
        method: metodo,
        headers,
        body: o.form ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined),
        credentials: 'same-origin',
      });
    } catch (e) {
      if (!clave || intento >= 2) throw new ApiError(0, 'SIN_CONEXION', 'No se pudo conectar con el servidor. Verifique la conexión e intente nuevamente.');
      await new Promise((r) => setTimeout(r, 400 * (intento + 1)));
    }
  }
  if (res.status === 401 && !o.reintento && !url.startsWith('/auth/')) {
    if (await refrescar()) return api<T>(url, { ...o, reintento: true, clave });
    if (typeof window !== 'undefined' && !location.pathname.startsWith('/login')) {
      location.href = `/login?volver=${encodeURIComponent(location.pathname)}`;
    }
  }
  const tipo = res.headers.get('content-type') ?? '';
  const datos = tipo.includes('application/json') ? await res.json() : null;
  if (!res.ok) {
    throw new ApiError(res.status, datos?.codigo ?? 'ERROR', datos?.message ?? `Error ${res.status}`, datos?.detalles);
  }
  return datos as T;
}

export const get = <T>(url: string) => api<T>(url);
export const post = <T>(url: string, body?: unknown, headers?: Record<string, string>) => api<T>(url, { method: 'POST', body: body ?? {}, headers });
export const patch = <T>(url: string, body: unknown, headers?: Record<string, string>) => api<T>(url, { method: 'PATCH', body, headers });
export const put = <T>(url: string, body: unknown) => api<T>(url, { method: 'PUT', body });
export const del = <T>(url: string, headers?: Record<string, string>) => api<T>(url, { method: 'DELETE', headers });

/** Descarga un archivo binario (Excel/PDF) respetando la sesión. */
export async function descargar(url: string) {
  let res = await fetch(`/api${url}`, { credentials: 'same-origin' });
  if (res.status === 401 && (await refrescar())) res = await fetch(`/api${url}`, { credentials: 'same-origin' });
  if (!res.ok) {
    const d = await res.json().catch(() => null);
    throw new ApiError(res.status, d?.codigo ?? 'ERROR', d?.message ?? 'No se pudo descargar');
  }
  const nombre = /filename="(.+?)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'archivo';
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function qs(params: Record<string, unknown>) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
  const r = s.toString();
  return r ? `?${r}` : '';
}

export function mensajeError(e: unknown) {
  if (e instanceof ApiError) return e.message;
  return 'Ocurrió un error inesperado';
}
