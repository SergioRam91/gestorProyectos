import { Controller, Get, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

/**
 * Módulos satélite del proyecto (fase futura). Cada uno tendrá su propio módulo Nest,
 * tablas con FK a `proyecto` y permisos `<modulo>.*`. Por ahora solo se expone su estado
 * para que la interfaz muestre la navegación como "pendiente de implementación".
 */
export const MODULOS_SATELITE = [
  { clave: 'relevamiento', nombre: 'Relevamiento', descripcion: 'Información técnica y relevamientos de campo.' },
  { clave: 'propuesta', nombre: 'Propuesta comercial', descripcion: 'Propuestas económicas a partir de la planilla de costos, con márgenes.' },
  { clave: 'precios-referenciales', nombre: 'Precios referenciales', descripcion: 'Registro y comparación de precios históricos y referenciales.' },
  { clave: 'especificaciones', nombre: 'Especificaciones técnicas', descripcion: 'Requerimientos y características técnicas de los componentes.' },
  { clave: 'licitacion', nombre: 'Proceso licitatorio', descripcion: 'Seguimiento de fechas, documentación, requisitos y adjudicaciones.' },
].map((m) => ({ ...m, estado: 'PENDIENTE' as const }));

@ApiTags('Módulos satélite')
@Controller('modulos')
class SatellitesController {
  @Get()
  listar() {
    return MODULOS_SATELITE;
  }
}

@Module({ controllers: [SatellitesController] })
export class SatellitesModule {}
