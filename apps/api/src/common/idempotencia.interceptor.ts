import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { from, Observable, of, throwError } from 'rxjs';
import { catchError, mergeMap } from 'rxjs/operators';
import { PrismaService } from '../prisma/prisma.service';
import { Conflicto, ReglaNegocio } from './errores';

const CABECERA = 'idempotency-key';
const VIGENCIA_MS = 24 * 3600 * 1000;

/**
 * DEF-013 — Idempotencia de altas (POST) con la cabecera Idempotency-Key.
 *
 * Si la conexión se corta después de que el servidor confirmó la operación, el cliente reintenta con
 * la MISMA clave y recibe la respuesta original sin ejecutar de nuevo la operación. Una reserva previa
 * (estado 0) evita que dos envíos simultáneos con la misma clave se ejecuten ambos. Si la operación
 * falla, la reserva se libera para permitir el reintento.
 */
@Injectable()
export class IdempotenciaInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<Request & { usuario?: { id: number } }>();
    const res = ctx.switchToHttp().getResponse<Response>();
    const clave = req.headers[CABECERA];
    if (req.method !== 'POST' || typeof clave !== 'string' || !req.usuario) return next.handle();
    if (!/^[\w-]{8,100}$/.test(clave)) return throwError(() => new ReglaNegocio('Idempotency-Key inválida (8 a 100 caracteres alfanuméricos)', 'IDEMPOTENCIA_INVALIDA'));
    const idUsuario = req.usuario.id;
    const ruta = req.originalUrl.slice(0, 300);
    return from(this.reservar(idUsuario, clave, ruta)).pipe(
      mergeMap((previa) => {
        if (previa) {
          res.status(previa.estadoHttp);
          res.setHeader('Idempotent-Replay', 'true');
          return of(previa.respuesta);
        }
        return next.handle().pipe(
          mergeMap((cuerpo) =>
            from(
              this.prisma.solicitudIdempotente.update({
                where: { idUsuario_clave: { idUsuario, clave } },
                data: { estadoHttp: res.statusCode || 201, respuesta: (cuerpo ?? null) as Prisma.InputJsonValue },
              }),
            ).pipe(mergeMap(() => of(cuerpo))),
          ),
          catchError((err) => from(this.prisma.solicitudIdempotente.deleteMany({ where: { idUsuario, clave, estadoHttp: 0 } })).pipe(mergeMap(() => throwError(() => err)))),
        );
      }),
    );
  }

  /** Devuelve la respuesta guardada si la clave ya se usó; si no, la reserva. */
  private async reservar(idUsuario: number, clave: string, ruta: string) {
    await this.prisma.solicitudIdempotente.deleteMany({ where: { fechaCreacion: { lt: new Date(Date.now() - VIGENCIA_MS) } } });
    const creada = await this.prisma.$executeRaw`
      INSERT INTO solicitud_idempotente (id_usuario, clave, metodo, ruta, estado_http, respuesta)
      VALUES (${idUsuario}, ${clave}, 'POST', ${ruta}, 0, 'null'::jsonb) ON CONFLICT DO NOTHING`;
    if (creada === 1) return null;
    const previa = await this.prisma.solicitudIdempotente.findUniqueOrThrow({ where: { idUsuario_clave: { idUsuario, clave } } });
    if (previa.ruta !== ruta) throw new ReglaNegocio('La Idempotency-Key ya se usó para otra operación', 'IDEMPOTENCIA_REUTILIZADA');
    if (previa.estadoHttp === 0) throw new Conflicto('La misma operación ya se está procesando', 'OPERACION_EN_CURSO');
    return previa;
  }
}
