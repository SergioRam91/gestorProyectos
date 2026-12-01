import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PrismaService } from './prisma/prisma.service';
import { Publico } from './modules/security/permisos.decorator';

@ApiTags('Salud')
@Controller('salud')
export class SaludController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Publico()
  async salud() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { estado: 'ok', baseDeDatos: 'ok', hora: new Date().toISOString() };
  }
}
