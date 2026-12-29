'use client';
import {
  BarChart3,
  Boxes,
  HardHat,
  Building2,
  Calculator,
  ChevronsUpDown,
  ClipboardList,
  FileSpreadsheet,
  FolderKanban,
  Gavel,
  History,
  KeyRound,
  LayoutDashboard,
  LibraryBig,
  LogOut,
  Menu as MenuIcon,
  Monitor,
  Moon,
  Ruler,
  ScrollText,
  ShieldCheck,
  Sun,
  Receipt,
  Tags,
  Users,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { post } from '@/lib/api';
import { usePerfil } from '@/lib/sesion';
import { cn, iniciales } from '@/lib/utils';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/card';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '../ui/overlay';

interface Item {
  href: string;
  label: string;
  icono: LucideIcon;
  permiso?: string;
  pendiente?: boolean;
}

const NAV: { grupo: string; items: Item[] }[] = [
  { grupo: 'General', items: [{ href: '/dashboard', label: 'Dashboard', icono: LayoutDashboard, permiso: 'dashboard.ver' }] },
  {
    grupo: 'Comercial',
    items: [
      { href: '/proyectos', label: 'Proyectos', icono: FolderKanban, permiso: 'core.proyecto.ver' },
      { href: '/empresas', label: 'Empresas', icono: Building2, permiso: 'core.empresa.ver' },
      { href: '/ventas', label: 'Ventas y licitaciones', icono: Gavel, permiso: 'core.venta.ver' },
    ],
  },
  {
    grupo: 'Catálogo',
    items: [
      { href: '/catalogo/componentes', label: 'Componentes', icono: Boxes, permiso: 'catalogo.componente.ver' },
      { href: '/catalogo/recursos', label: 'Recursos', icono: HardHat, permiso: 'catalogo.componente.ver' },
      { href: '/trazabilidad', label: 'Trazabilidad de costos', icono: BarChart3, permiso: 'catalogo.historial.ver' },
      { href: '/catalogo/maestros', label: 'Maestros', icono: Tags, permiso: 'catalogo.componente.ver' },
      { href: '/catalogo/indirectos', label: 'Gastos indirectos', icono: Receipt, permiso: 'indirectos.ver' },
    ],
  },
  {
    grupo: 'Finanzas',
    items: [{ href: '/finanzas', label: 'Análisis financiero', icono: Calculator, permiso: 'finanzas.analisis.ver' }],
  },
  {
    grupo: 'Módulos del proyecto',
    items: [
      { href: '/modulos/relevamiento', label: 'Relevamiento', icono: Ruler, pendiente: true },
      { href: '/modulos/propuesta', label: 'Propuesta comercial', icono: FileSpreadsheet, pendiente: true },
      { href: '/modulos/precios-referenciales', label: 'Precios referenciales', icono: LibraryBig, pendiente: true },
      { href: '/modulos/especificaciones', label: 'Especificaciones', icono: ClipboardList, pendiente: true },
      { href: '/modulos/licitacion', label: 'Proceso licitatorio', icono: ScrollText, pendiente: true },
    ],
  },
  {
    grupo: 'Administración',
    items: [
      { href: '/admin/usuarios', label: 'Usuarios', icono: Users, permiso: 'seguridad.usuario.administrar' },
      { href: '/admin/roles', label: 'Roles y permisos', icono: ShieldCheck, permiso: 'seguridad.rol.administrar' },
      { href: '/admin/auditoria', label: 'Auditoría', icono: History, permiso: 'auditoria.ver' },
    ],
  },
];

function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground shadow-xs">
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M5 19V5l14 14V5" />
        </svg>
      </div>
      <div className="leading-tight">
        <p className="text-[13px] font-semibold tracking-tight">Nexo</p>
        <p className="text-[10px] text-muted-foreground">Preventa y costeo</p>
      </div>
    </div>
  );
}

function Navegacion({ onNavegar }: { onNavegar?: () => void }) {
  const path = usePathname();
  const { data: perfil } = usePerfil();
  return (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4 scrollbar-thin">
      {NAV.map((g) => {
        const visibles = g.items.filter((i) => !i.permiso || perfil?.permisos.includes(i.permiso));
        if (!visibles.length) return null;
        return (
          <div key={g.grupo}>
            <p className="mb-1 px-2 text-[10.5px] font-medium uppercase tracking-wider text-muted-foreground/80">{g.grupo}</p>
            <ul className="space-y-px">
              {visibles.map((i) => {
                const activo = path === i.href || path.startsWith(`${i.href}/`) || (i.href === '/proyectos' && path.startsWith('/planillas'));
                return (
                  <li key={i.href}>
                    <Link
                      href={i.href}
                      onClick={onNavegar}
                      className={cn(
                        'group flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] transition-colors',
                        activo ? 'bg-sidebar-active font-medium text-foreground shadow-xs ring-1 ring-border' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                      )}
                    >
                      <i.icono className={cn('size-4 shrink-0', activo ? 'text-primary' : 'text-muted-foreground/80 group-hover:text-foreground')} />
                      <span className="truncate">{i.label}</span>
                      {i.pendiente && (
                        <Badge tone="outline" className="ml-auto px-1.5 text-[9.5px] text-muted-foreground">
                          Pronto
                        </Badge>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

function MenuUsuario() {
  const { data: p } = usePerfil();
  const { theme, setTheme } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  if (!p) return <Skeleton className="h-10 w-full" />;
  const salir = async () => {
    await post('/auth/logout').catch(() => null);
    qc.clear();
    router.replace('/login');
  };
  return (
    <Menu>
      <MenuTrigger asChild>
        <button className="flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-muted" aria-label="Menú de usuario">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-[11px] font-semibold text-primary-soft-foreground">{iniciales(p.nombre, p.apellido)}</span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[13px] font-medium">
              {p.nombre} {p.apellido}
            </span>
            <span className="block truncate text-[11px] text-muted-foreground">{p.rolesGlobales.map((r) => r.nombre).join(', ') || 'Roles por proyecto'}</span>
          </span>
          <ChevronsUpDown className="size-3.5 text-muted-foreground" />
        </button>
      </MenuTrigger>
      <MenuContent align="start" className="w-60">
        <MenuLabel>{p.email}</MenuLabel>
        <MenuItem onSelect={() => router.push('/perfil')}>
          <KeyRound /> Seguridad de la cuenta
        </MenuItem>
        <MenuSeparator />
        <MenuLabel>Tema</MenuLabel>
        {(
          [
            ['light', 'Claro', Sun],
            ['dark', 'Oscuro', Moon],
            ['system', 'Sistema', Monitor],
          ] as const
        ).map(([v, l, I]) => (
          <MenuItem key={v} onSelect={() => setTheme(v)} className={cn(theme === v && 'font-medium')}>
            <I /> {l}
            {theme === v && <span className="ml-auto size-1.5 rounded-full bg-primary" />}
          </MenuItem>
        ))}
        <MenuSeparator />
        <MenuItem onSelect={salir}>
          <LogOut /> Cerrar sesión
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { data, error, isLoading } = usePerfil();
  const router = useRouter();
  const [movil, setMovil] = React.useState(false);

  React.useEffect(() => {
    if (error) router.replace(`/login?volver=${encodeURIComponent(location.pathname)}`);
    else if (data?.debeCambiarPassword) router.replace('/cambiar-password');
  }, [error, data, router]);

  if (isLoading || error || !data || data.debeCambiarPassword) {
    return (
      <div className="grid min-h-screen place-items-center">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <span className="size-2 animate-ping rounded-full bg-primary" /> Cargando…
        </div>
      </div>
    );
  }

  const lateral = (
    <>
      <div className="flex h-14 items-center border-b px-4">
        <Logo />
      </div>
      <Navegacion onNavegar={() => setMovil(false)} />
      <div className="border-t p-2">
        <MenuUsuario />
      </div>
    </>
  );

  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col border-r bg-sidebar lg:flex">{lateral}</aside>
      {movil && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/30" onClick={() => setMovil(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-[264px] flex-col border-r bg-sidebar shadow-pop">{lateral}</aside>
        </div>
      )}
      <div className="lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur lg:hidden">
          <Button variant="ghost" size="icon" onClick={() => setMovil(true)} aria-label="Abrir menú">
            <MenuIcon />
          </Button>
          <Logo />
        </header>
        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
