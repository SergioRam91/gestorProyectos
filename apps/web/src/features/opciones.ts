'use client';
import { useQuery } from '@tanstack/react-query';
import { get } from '@/lib/api';
import type { BaseCalculo, Empresa, Entidad, PerfilEntidad, TipoVenta, UsuarioMin } from '@/lib/tipos';

/** Catálogos pequeños usados por selectores en toda la app. */
export const useEmpresasOpc = () => useQuery({ queryKey: ['opc', 'empresas'], queryFn: () => get<Pick<Empresa, 'id' | 'razonSocial' | 'nombreComercial' | 'ruc'>[]>('/empresas/opciones') });
export const useUsuariosOpc = () => useQuery({ queryKey: ['opc', 'usuarios'], queryFn: () => get<UsuarioMin[]>('/usuarios/opciones') });
export const useTiposVenta = () => useQuery({ queryKey: ['opc', 'tipos-venta'], queryFn: () => get<TipoVenta[]>('/tipos-venta'), staleTime: Infinity });
export const useEntidades = () => useQuery({ queryKey: ['opc', 'entidades'], queryFn: () => get<Entidad[]>('/entidades-licitantes?activas=true') });
export const useBases = () => useQuery({ queryKey: ['opc', 'bases'], queryFn: () => get<BaseCalculo[]>('/bases-calculo'), staleTime: Infinity });
export const usePerfilesEntidad = () => useQuery({ queryKey: ['opc', 'perfiles-entidad'], queryFn: () => get<PerfilEntidad[]>('/perfiles-entidad') });
export const useMaestro = <T,>(tipo: 'marcas' | 'unidades' | 'distribuidores' | 'paises' | 'presentaciones') =>
  useQuery({ queryKey: ['maestro', tipo], queryFn: () => get<T[]>(`/maestros/${tipo}`) });
export const useTcVigente = () => useQuery({ queryKey: ['tc-vigente'], queryFn: () => get<{ valor: string; fecha: string } | null>('/tipos-cambio/vigente') });
