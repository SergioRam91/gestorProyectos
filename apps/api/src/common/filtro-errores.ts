import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ErrorAdquisicion, ErrorCalculo, ErrorFinanciero } from '@erp/shared';
import type { Response } from 'express';
import { ZodError } from 'zod';
import { ErrorDominio } from './errores';

interface CuerpoError {
  statusCode: number;
  codigo: string;
  message: string;
  detalles?: unknown;
}

/** Extrae el mensaje de una excepción de PostgreSQL (triggers/CHECK) envuelta por Prisma. */
function mensajePostgres(msg: string): { code?: string; message?: string } {
  const code = /code: \\?"(\w+)\\?"/.exec(msg)?.[1] ?? /Code: `(\w+)`/.exec(msg)?.[1];
  const message = /message: \\?"(.*?)\\?", severity/.exec(msg)?.[1] ?? /Message: `(.*?)`/s.exec(msg)?.[1];
  return { code, message };
}

const NOMBRES_CHECK: Record<string, string> = {
  ck_ic_total: 'El total de la línea no coincide con cantidad × costo unitario',
  ck_planilla_totales: 'Los totales de la planilla no cuadran',
  ck_componente_modo_costo: 'Un servicio requiere modo de costo; un bien no lo admite',
  ck_proyecto_fechas: 'La fecha de cierre no puede ser anterior a la de inicio',
  ck_venta_moneda_monto: 'Indique la moneda del monto referencial',
  ck_servicio_recurso_distinto: 'Un servicio no puede ser recurso de sí mismo',
};

@Catch()
export class FiltroErrores implements ExceptionFilter {
  private readonly log = new Logger('Errores');

  catch(ex: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const cuerpo = this.traducir(ex);
    if (cuerpo.statusCode >= 500) this.log.error(ex instanceof Error ? ex.stack : String(ex));
    res.status(cuerpo.statusCode).json(cuerpo);
  }

  private traducir(ex: unknown): CuerpoError {
    if (ex instanceof ErrorDominio) {
      return { statusCode: ex.status, codigo: ex.codigo, message: ex.message, detalles: ex.detalles };
    }
    if (ex instanceof ZodError) {
      return {
        statusCode: 400,
        codigo: 'VALIDACION',
        message: 'Datos inválidos',
        detalles: ex.issues.map((i) => ({ campo: i.path.join('.'), mensaje: i.message })),
      };
    }
    if (ex instanceof ErrorFinanciero) {
      return { statusCode: 422, codigo: ex.codigo, message: ex.message };
    }
    if (ex instanceof ErrorAdquisicion) {
      return { statusCode: 422, codigo: ex.codigo, message: ex.message };
    }
    if (ex instanceof ErrorCalculo) {
      return { statusCode: 422, codigo: ex.codigo, message: ex.message };
    }
    if (ex instanceof Prisma.PrismaClientKnownRequestError) {
      switch (ex.code) {
        case 'P2002': {
          const campos = (ex.meta?.target as string[] | undefined)?.join(', ');
          return {
            statusCode: 409,
            codigo: 'DUPLICADO',
            message: `Ya existe un registro con el mismo valor${campos ? ` (${campos})` : ''}`,
          };
        }
        case 'P2003':
          return {
            statusCode: 409,
            codigo: 'REFERENCIA_INVALIDA',
            message: 'El registro referenciado no existe o está en uso por otros registros',
          };
        case 'P2025':
          return { statusCode: 404, codigo: 'NO_ENCONTRADO', message: 'Registro no encontrado' };
      }
      const pg = mensajePostgres(ex.message);
      if (pg.message) return this.desdePostgres(pg.code, pg.message);
    }
    if (ex instanceof Prisma.PrismaClientUnknownRequestError) {
      const pg = mensajePostgres(ex.message);
      if (pg.message) return this.desdePostgres(pg.code, pg.message);
    }
    if (ex instanceof HttpException) {
      const r = ex.getResponse();
      const message = typeof r === 'string' ? r : ((r as { message?: string }).message ?? ex.message);
      return {
        statusCode: ex.getStatus(),
        codigo: ex.getStatus() === 429 ? 'DEMASIADOS_INTENTOS' : 'HTTP',
        message: ex.getStatus() === 429 ? 'Demasiados intentos. Espere un momento.' : String(message),
      };
    }
    return { statusCode: 500, codigo: 'ERROR_INTERNO', message: 'Error interno del servidor' };
  }

  private desdePostgres(code: string | undefined, message: string): CuerpoError {
    // DEF-021: el desbordamiento numérico residual se informa en español
    if (/numeric field overflow/i.test(message)) {
      return { statusCode: 422, codigo: 'VALOR_FUERA_DE_RANGO', message: 'Un valor numérico excede el máximo permitido (revise cantidades, costos y tipo de cambio)' };
    }
    const check = /constraint \\?"(\w+)\\?"/.exec(message)?.[1];
    const legible = (check && NOMBRES_CHECK[check]) || message;
    if (code === '42501') return { statusCode: 409, codigo: 'OPERACION_NO_PERMITIDA', message: legible };
    return { statusCode: 422, codigo: 'REGLA_INTEGRIDAD', message: legible };
  }
}
