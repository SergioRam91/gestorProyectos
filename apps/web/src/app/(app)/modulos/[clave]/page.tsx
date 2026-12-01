'use client';
import { useQuery } from '@tanstack/react-query';
import { Construction } from 'lucide-react';
import Link from 'next/link';
import { use } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/misc';
import { get } from '@/lib/api';

export default function ModuloPendiente({ params }: { params: Promise<{ clave: string }> }) {
  const { clave } = use(params);
  const { data } = useQuery({ queryKey: ['modulos'], queryFn: () => get<{ clave: string; nombre: string; descripcion: string }[]>('/modulos') });
  const m = data?.find((x) => x.clave === clave);
  return (
    <>
      <PageHeader title={m?.nombre ?? 'Módulo'} migas={[{ label: 'Módulos del proyecto' }, { label: m?.nombre ?? clave }]} />
      <Card className="grid place-items-center px-6 py-16 text-center">
        <div className="mb-4 grid size-12 place-items-center rounded-xl border bg-subtle text-muted-foreground"><Construction className="size-5" /></div>
        <Badge tone="outline">Pendiente de implementación</Badge>
        <p className="mt-3 max-w-md text-[13px] text-muted-foreground">{m?.descripcion}</p>
        <p className="mt-2 max-w-md text-xs text-muted-foreground">Este módulo se relacionará con cada proyecto y evolucionará de forma independiente. La arquitectura ya está preparada; en esta etapa no se muestran funciones simuladas.</p>
        <Button asChild className="mt-6"><Link href="/proyectos">Ir a proyectos</Link></Button>
      </Card>
    </>
  );
}
