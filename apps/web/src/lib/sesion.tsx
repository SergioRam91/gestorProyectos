'use client';
import { useQuery } from '@tanstack/react-query';
import { get } from './api';
import type { Perfil } from './tipos';

export function usePerfil() {
  return useQuery({ queryKey: ['perfil'], queryFn: () => get<Perfil>('/auth/me'), staleTime: 60_000, retry: false });
}

/** Permiso global (o derivado de algún rol de proyecto). Para acciones dentro de un proyecto usar los permisos del recurso. */
export function usePermiso(codigo: string) {
  const { data } = usePerfil();
  return !!data?.permisos.includes(codigo);
}

export const tiene = (permisos: string[] | undefined, codigo: string) => !!permisos?.includes(codigo);
