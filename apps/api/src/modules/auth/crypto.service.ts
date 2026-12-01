import { Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'crypto';
import { env } from '../../config/env';

/** Cifrado simétrico AES-256-GCM para secretos MFA (la clave vive solo en variables de entorno). */
@Injectable()
export class CryptoService {
  private readonly clave = Buffer.from(env().MFA_ENCRYPTION_KEY, 'base64');

  cifrar(texto: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.clave, iv);
    const datos = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
    return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), datos.toString('base64')].join(':');
  }

  descifrar(paquete: string): string {
    const [v, iv, tag, datos] = paquete.split(':');
    if (v !== 'v1') throw new Error('Formato de secreto cifrado desconocido');
    const d = createDecipheriv('aes-256-gcm', this.clave, Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(datos, 'base64')), d.final()]).toString('utf8');
  }

  sha256(texto: string): string {
    return createHash('sha256').update(texto).digest('hex');
  }

  aleatorio(bytes = 32): string {
    return randomBytes(bytes).toString('base64url');
  }

  igual(a: string, b: string): boolean {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
  }

  /** Código de recuperación legible: XXXX-XXXX (sin caracteres ambiguos). */
  codigoRecuperacion(): string {
    const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const b = randomBytes(8);
    const s = Array.from(b, (x) => alfabeto[x % alfabeto.length]).join('');
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  }
}
