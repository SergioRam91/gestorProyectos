import { AsyncLocalStorage } from 'async_hooks';
import type { NextFunction, Request, Response } from 'express';

export interface ContextoSolicitud {
  idUsuario?: number;
  ip?: string;
  userAgent?: string;
  /** DEF-012: revisión esperada del recurso (cabecera If-Match) para el bloqueo optimista. */
  revisionEsperada?: number;
}

const als = new AsyncLocalStorage<ContextoSolicitud>();

export function contexto(): ContextoSolicitud {
  return als.getStore() ?? {};
}

/** Middleware: abre un contexto por solicitud con IP y user-agent (usado por auditoría). */
export function contextoMiddleware(req: Request, _res: Response, next: NextFunction) {
  const ip = (req.ip ?? req.socket.remoteAddress ?? '').replace(/^::ffff:/, '').slice(0, 45) || undefined;
  const ifMatch = String(req.headers['if-match'] ?? '').replace(/[W/"]/g, '').trim();
  const revisionEsperada = /^\d{1,9}$/.test(ifMatch) ? Number(ifMatch) : undefined;
  als.run({ ip, userAgent: req.headers['user-agent']?.slice(0, 300), revisionEsperada }, () => next());
}
