'use client';
import { PageHeader } from '@/components/ui/misc';
import { CatalogoRecursos } from '@/features/recursos/catalogo';
import { usePermiso } from '@/lib/sesion';

export default function CatalogoDeRecursos() {
  const administrar = usePermiso('catalogo.recurso.administrar');
  const verCosto = usePermiso('indirectos.costo_laboral.ver');
  return (
    <>
      <PageHeader
        migas={[{ label: 'Catálogo' }, { label: 'Recursos' }]}
        title="Recursos"
        description="Recursos humanos, operativos, técnicos y materiales. Componen los servicios por recursos y pueden agregarse como líneas directas de la planilla. Los bienes y servicios que se venden siguen en Componentes."
      />
      <CatalogoRecursos puedeAdministrar={administrar} verCostoLaboral={verCosto} />
    </>
  );
}
