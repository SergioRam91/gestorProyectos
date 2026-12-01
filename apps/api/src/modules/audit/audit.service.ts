import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Paginacion } from '@erp/shared';
import { contexto } from '../../common/contexto';
import { pagina, skipTake } from '../../common/paginacion';
import { PrismaService, Tx } from '../../prisma/prisma.service';

export interface EventoAuditoria {
  entidad: string;
  idRegistro: string | number;
  accion: string;
  antes?: unknown;
  despues?: unknown;
  idProyecto?: number | null;
  idUsuario?: number | null;
}

/** Normaliza Decimal/BigInt/Date a JSON plano para guardar en JSONB. */
function json(v: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (v === undefined || v === null) return Prisma.DbNull;
  return JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x)));
}

/** Quita campos sensibles antes de auditar. */
const SENSIBLES = ['passwordHash', 'mfaSecretCifrado', 'refreshTokenHash', 'codigoHash'];
function limpiar(v: unknown): unknown {
  if (!v || typeof v !== 'object') return v;
  const copia: Record<string, unknown> = { ...(v as Record<string, unknown>) };
  for (const k of SENSIBLES) if (k in copia) copia[k] = '[protegido]';
  return copia;
}

/** Diferencia superficial: solo los campos que cambiaron. */
export function diferencias(antes: Record<string, unknown>, despues: Record<string, unknown>) {
  const a: Record<string, unknown> = {};
  const d: Record<string, unknown> = {};
  for (const k of Object.keys(despues)) {
    const va = JSON.stringify(antes[k] ?? null);
    const vd = JSON.stringify(despues[k] ?? null);
    if (va !== vd) {
      a[k] = antes[k] ?? null;
      d[k] = despues[k] ?? null;
    }
  }
  return { antes: a, despues: d, hayCambios: Object.keys(d).length > 0 };
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Registra un evento. Usar SIEMPRE el cliente de la transacción de la operación auditada. */
  async registrar(tx: Tx | PrismaService, e: EventoAuditoria) {
    const ctx = contexto();
    await tx.auditoria.create({
      data: {
        idUsuario: e.idUsuario ?? ctx.idUsuario ?? null,
        entidad: e.entidad,
        idRegistro: String(e.idRegistro),
        idProyecto: e.idProyecto ?? null,
        accion: e.accion,
        valorAnterior: json(limpiar(e.antes)),
        valorNuevo: json(limpiar(e.despues)),
        direccionIp: ctx.ip ?? null,
        userAgent: ctx.userAgent ?? null,
      },
    });
  }

  async listar(f: Paginacion & { entidad?: string; idRegistro?: string; idProyecto?: number; idUsuario?: number }) {
    const where: Prisma.AuditoriaWhereInput = {
      entidad: f.entidad,
      idRegistro: f.idRegistro,
      idProyecto: f.idProyecto,
      idUsuario: f.idUsuario,
      ...(f.q ? { OR: [{ accion: { contains: f.q, mode: 'insensitive' } }, { entidad: { contains: f.q, mode: 'insensitive' } }] } : {}),
    };
    const [datos, total] = await Promise.all([
      this.prisma.auditoria.findMany({
        where,
        orderBy: { fechaHora: 'desc' },
        ...skipTake(f),
        include: { usuario: { select: { id: true, nombre: true, apellido: true, email: true } } },
      }),
      this.prisma.auditoria.count({ where }),
    ]);
    return pagina(datos, total, f);
  }
}
