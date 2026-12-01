import { HttpStatus } from '@nestjs/common';

/** Errores de dominio: el filtro global los traduce a respuestas HTTP coherentes. */
export class ErrorDominio extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly codigo: string,
    public readonly detalles?: unknown,
  ) {
    super(message);
  }
}
export class NoEncontrado extends ErrorDominio {
  constructor(entidad: string, id?: string | number) {
    super(`${entidad}${id !== undefined ? ` ${id}` : ''} no encontrado`, HttpStatus.NOT_FOUND, 'NO_ENCONTRADO');
  }
}
export class Conflicto extends ErrorDominio {
  constructor(message: string, codigo = 'CONFLICTO') {
    super(message, HttpStatus.CONFLICT, codigo);
  }
}
export class ReglaNegocio extends ErrorDominio {
  constructor(message: string, codigo = 'REGLA_NEGOCIO', detalles?: unknown) {
    super(message, HttpStatus.UNPROCESSABLE_ENTITY, codigo, detalles);
  }
}
export class Prohibido extends ErrorDominio {
  constructor(message = 'No tiene permisos para realizar esta acción', codigo = 'PROHIBIDO') {
    super(message, HttpStatus.FORBIDDEN, codigo);
  }
}
export class NoAutenticado extends ErrorDominio {
  constructor(message = 'Sesión no válida o expirada', codigo = 'NO_AUTENTICADO') {
    super(message, HttpStatus.UNAUTHORIZED, codigo);
  }
}
