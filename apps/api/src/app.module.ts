import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { IdempotenciaInterceptor } from './common/idempotencia.interceptor';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { contextoMiddleware } from './common/contexto';
import { FiltroErrores } from './common/filtro-errores';
import { PrismaModule } from './prisma/prisma.service';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { CoreModule } from './modules/core/core.module';
import { CostingModule } from './modules/costing/costing.module';
import { FinanzasModule } from './modules/finanzas/finanzas.module';
import { IndirectosModule } from './modules/indirectos/indirectos.module';
import { RecursosModule } from './modules/recursos/recursos.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { SatellitesModule } from './modules/satellites/satellites.module';
import { SecurityModule } from './modules/security/security.module';
import { SeguridadGuard } from './modules/security/seguridad.guard';
import { SaludController } from './salud.controller';

@Module({
  imports: [
    // Límite general por IP; las rutas de autenticación tienen límites más estrictos
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 600 }],
      // En pruebas automatizadas se desactiva para poder ejecutar muchos ingresos seguidos
      skipIf: () => process.env.NODE_ENV === 'test' && process.env.THROTTLE_EN_TEST !== 'true',
    }),
    PrismaModule,
    AuditModule,
    SecurityModule,
    AuthModule,
    CoreModule,
    CatalogModule,
    CostingModule,
    FinanzasModule,
    IndirectosModule,
    RecursosModule,
    DashboardModule,
    SatellitesModule,
  ],
  controllers: [SaludController],
  providers: [
    { provide: APP_FILTER, useClass: FiltroErrores },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: SeguridadGuard },
    { provide: APP_INTERCEPTOR, useClass: IdempotenciaInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(contextoMiddleware).forRoutes('{*ruta}');
  }
}
