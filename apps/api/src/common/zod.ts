import { applyDecorators, ArgumentMetadata, Injectable, PipeTransform } from '@nestjs/common';
import { ApiBody } from '@nestjs/swagger';
import type { ZodTypeAny, infer as ZInfer } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';

/** Pipe que valida y transforma con un esquema Zod compartido. */
@Injectable()
export class ZodPipe<S extends ZodTypeAny> implements PipeTransform<unknown, ZInfer<S>> {
  constructor(private readonly schema: S) {}
  transform(value: unknown, _meta: ArgumentMetadata): ZInfer<S> {
    return this.schema.parse(value ?? {});
  }
}
export const zod = <S extends ZodTypeAny>(schema: S) => new ZodPipe(schema);

/** Documenta en Swagger el cuerpo esperado a partir del mismo esquema Zod. */
export function DocCuerpo(schema: ZodTypeAny) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return applyDecorators(ApiBody({ schema: zodToJsonSchema(schema, { target: 'openApi3' }) as any }));
}
