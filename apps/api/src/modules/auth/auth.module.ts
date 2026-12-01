import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { env } from '../../config/env';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CryptoService } from './crypto.service';

@Global()
@Module({
  imports: [JwtModule.registerAsync({ global: true, useFactory: () => ({ secret: env().JWT_SECRET }) })],
  controllers: [AuthController],
  providers: [AuthService, CryptoService],
  exports: [AuthService, CryptoService],
})
export class AuthModule {}
