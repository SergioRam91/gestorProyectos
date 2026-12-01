'use client';
import { Dialog as D, DropdownMenu as DM, Tabs as T, Tooltip as TT, Popover as PO } from 'radix-ui';
import { X } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';

// ---------------------------------------------------------------- Dialog
export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function DialogContent({
  title,
  description,
  children,
  className,
  lado = false,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** Panel lateral (sheet) en lugar de modal centrado. */
  lado?: boolean;
}) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] data-[state=open]:animate-in" />
      <D.Content
        className={cn(
          'fixed z-50 flex flex-col bg-popover shadow-pop outline-none',
          lado
            ? 'inset-y-0 right-0 w-full max-w-lg border-l'
            : 'left-1/2 top-[8vh] max-h-[84vh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 rounded-xl border',
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b px-5 py-4">
          <div>
            <D.Title className="text-[15px] font-semibold">{title}</D.Title>
            {description ? (
              <D.Description className="mt-1 text-xs text-muted-foreground">{description}</D.Description>
            ) : (
              <D.Description className="sr-only">{typeof title === 'string' ? title : 'Diálogo'}</D.Description>
            )}
          </div>
          <D.Close className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Cerrar">
            <X className="size-4" />
          </D.Close>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">{children}</div>
      </D.Content>
    </D.Portal>
  );
}

export function DialogFooter({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('flex items-center justify-end gap-2 border-t bg-subtle px-5 py-3', className)}>{children}</div>;
}

// --------------------------------------------------------------- Dropdown
export const Menu = DM.Root;
export const MenuTrigger = DM.Trigger;
export function MenuContent({ children, align = 'end', className }: { children: React.ReactNode; align?: 'start' | 'end' | 'center'; className?: string }) {
  return (
    <DM.Portal>
      <DM.Content align={align} sideOffset={6} className={cn('z-50 min-w-44 rounded-lg border bg-popover p-1 shadow-pop', className)}>
        {children}
      </DM.Content>
    </DM.Portal>
  );
}
export function MenuItem({ className, peligro, ...p }: React.ComponentProps<typeof DM.Item> & { peligro?: boolean }) {
  return (
    <DM.Item
      className={cn(
        'flex cursor-default select-none items-center gap-2 rounded-md px-2 py-1.5 text-[13px] outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-muted [&_svg]:size-4 [&_svg]:text-muted-foreground',
        peligro && 'text-destructive [&_svg]:text-destructive',
        className,
      )}
      {...p}
    />
  );
}
export const MenuSeparator = () => <DM.Separator className="my-1 h-px bg-border" />;
export const MenuLabel = ({ children }: { children: React.ReactNode }) => (
  <DM.Label className="px-2 py-1 text-[11px] font-medium text-muted-foreground">{children}</DM.Label>
);

// ------------------------------------------------------------------- Tabs
export const Tabs = T.Root;
export const TabsContent = T.Content;
export function TabsList({ children, className }: { children: React.ReactNode; className?: string }) {
  return <T.List className={cn('flex items-center gap-1 border-b', className)}>{children}</T.List>;
}
export function TabsTrigger({ className, ...p }: React.ComponentProps<typeof T.Trigger>) {
  return (
    <T.Trigger
      className={cn(
        '-mb-px inline-flex items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground data-[state=active]:border-primary data-[state=active]:text-foreground [&_svg]:size-4',
        className,
      )}
      {...p}
    />
  );
}

// ---------------------------------------------------------------- Tooltip
export function Tip({ contenido, children }: { contenido: React.ReactNode; children: React.ReactNode }) {
  return (
    <TT.Provider delayDuration={250}>
      <TT.Root>
        <TT.Trigger asChild>{children}</TT.Trigger>
        <TT.Portal>
          <TT.Content sideOffset={6} className="z-50 max-w-xs rounded-md bg-foreground px-2 py-1 text-xs text-background shadow-pop">
            {contenido}
          </TT.Content>
        </TT.Portal>
      </TT.Root>
    </TT.Provider>
  );
}

// ---------------------------------------------------------------- Popover
export const Popover = PO.Root;
export const PopoverTrigger = PO.Trigger;
export function PopoverContent({ children, className, align = 'start' }: { children: React.ReactNode; className?: string; align?: 'start' | 'end' }) {
  return (
    <PO.Portal>
      <PO.Content align={align} sideOffset={6} className={cn('z-50 rounded-lg border bg-popover p-3 shadow-pop', className)}>
        {children}
      </PO.Content>
    </PO.Portal>
  );
}
