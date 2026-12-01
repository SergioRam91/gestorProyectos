import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { env } from './config/env';
import { COOKIE_ACCESO } from './modules/security/seguridad.guard';

// Los BigInt (ids de auditoría) se serializan como string
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(BigInt.prototype as any).toJSON = function () {
  return this.toString();
};

/** Configuración compartida entre main.ts y las pruebas de integración. */
export function configurarApp(app: INestApplication) {
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  const express = app.getHttpAdapter().getInstance();
  express.set('trust proxy', 'loopback');
  express.disable('x-powered-by');
  // Cabeceras de seguridad básicas
  express.use((_req: unknown, res: { setHeader: (k: string, v: string) => void }, next: () => void) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });
  app.enableCors({ origin: env().CORS_ORIGIN.split(','), credentials: true });
  return app;
}

export function configurarSwagger(app: INestApplication) {
  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('ERP de Proyectos, Preventa y Costeo — API')
      .setDescription(
        'API REST. Autenticación: login + TOTP obligatorio. Las cookies se envían automáticamente; ' +
          'para clientes externos use Authorization: Bearer <token de acceso>. ' +
          'Las solicitudes que modifican datos con cookie requieren la cabecera X-Requested-With: erp-web.',
      )
      .setVersion('1.0')
      .addBearerAuth()
      .addCookieAuth(COOKIE_ACCESO)
      .build(),
  );
  SwaggerModule.setup('api/docs', app, doc);
}
