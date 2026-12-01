import * as React from 'react';
import { cn } from '@/lib/utils';

const base =
  'w-full rounded-md border border-input bg-card px-2.5 text-[13px] text-foreground shadow-xs transition-colors placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/15 disabled:opacity-60 disabled:bg-muted aria-[invalid=true]:border-destructive';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input ref={ref} className={cn(base, 'h-8', className)} {...p} />
));
Input.displayName = 'Input';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...p }, ref) => (
  <textarea ref={ref} className={cn(base, 'min-h-20 py-2', className)} {...p} />
));
Textarea.displayName = 'Textarea';

/** Select nativo estilizado: accesible, rápido y consistente en móvil. */
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, children, ...p }, ref) => (
  <select
    ref={ref}
    className={cn(
      base,
      'h-8 appearance-none bg-[length:14px] bg-[right_8px_center] bg-no-repeat pr-7',
      "bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")]",
      className,
    )}
    {...p}
  >
    {children}
  </select>
));
Select.displayName = 'Select';

export function Label({ className, ...p }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('text-xs font-medium text-foreground/80', className)} {...p} />;
}

export function Field({
  label,
  error,
  hint,
  children,
  className,
  htmlFor,
  required,
}: {
  label: string;
  error?: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  htmlFor?: string;
  required?: boolean;
}) {
  // La etiqueta se asocia al control por id: el nombre accesible es exactamente el texto de la etiqueta.
  const auto = React.useId();
  const unico = React.isValidElement<{ id?: string }>(children) && (typeof children.type !== 'string' || ['input', 'select', 'textarea'].includes(children.type));
  const id = htmlFor ?? (unico ? ((children as React.ReactElement<{ id?: string }>).props.id ?? auto) : undefined);
  const control = unico && !htmlFor ? React.cloneElement(children as React.ReactElement<{ id?: string; 'aria-invalid'?: boolean }>, { id, 'aria-invalid': error ? true : undefined }) : children;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-xs font-medium text-foreground/80">
        {label}
        {required && <span className="text-destructive" aria-hidden> *</span>}
      </label>
      {control}
      {error ? <p className="text-xs text-destructive" role="alert">{error}</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function Checkbox({ className, ...p }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input type="checkbox" className={cn('size-4 rounded border-input accent-[var(--primary)]', className)} {...p} />;
}
