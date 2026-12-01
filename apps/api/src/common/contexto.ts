import { AsyncLocalStorage } from 'async_hooks';
import type { NextFunction, Request, Response } from 'express';

export interface ContextoSolicitud {
  idUsuario?: number;
  ip?: string;
  userAgent?: string;
}

const als = new AsyncLocalStorage<ContextoSolicitud>();

export function contexto(): ContextoSolicitud {
  return als.getStore() ?? {};
}

/** Middleware: abre un contexto por solicitud con IP y user-agent (usado por auditoría). */
export function contextoMiddleware(req: Request, _res: Response, next: NextFunction) {
  const ip = (req.ip ?? req.socket.remoteAddress ?? '').replace(/^::ffff:/, '').slice(0, 45) || undefined;
  als.run({ ip, userAgent: req.headers['user-agent']?.slice(0, 300) }, () => next());
}
