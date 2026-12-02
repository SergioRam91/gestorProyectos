import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configurarApp, configurarSwagger } from './bootstrap';
import { env } from './config/env';

async function main() {
  const cfg = env();
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn', 'log'] });
  configurarApp(app);
  // DEF-022: la documentación de la API no se publica en producción salvo que se habilite explícitamente
  if (process.env.NODE_ENV !== 'production' || process.env.SWAGGER_PUBLICO === 'true') configurarSwagger(app);
  app.enableShutdownHooks();
  await app.listen(cfg.PORT);
  Logger.log(`API escuchando en http://localhost:${cfg.PORT}/api — Swagger en /api/docs`, 'Bootstrap');
}
main();
