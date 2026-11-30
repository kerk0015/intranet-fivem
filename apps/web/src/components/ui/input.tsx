import * as React from 'react';
import { cn } from '@/lib/utils';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input ref={ref} className={cn('flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive', className)} {...p} />
));
Input.displayName = 'Input';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...p }, ref) => (
  <textarea ref={ref} className={cn('flex min-h-20 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50 aria-invalid:border-destructive', className)} {...p} />
));
Textarea.displayName = 'Textarea';

export function Label({ className, ...p }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('text-xs font-medium text-muted-foreground', className)} {...p} />;
}

export function NativeSelect({ className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn('h-9 w-full rounded-md border border-input bg-card px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring', className)} {...p} />;
}

/** Campo de formulario accesible: asocia la etiqueta, la ayuda y el error al control hijo. */
export function Field({ label, error, children, hint, htmlFor }: { label: string; error?: string | undefined; hint?: string; children: React.ReactNode; htmlFor?: string }) {
  const autoId = React.useId();
  const id = htmlFor ?? autoId;
  const descId = `${id}-desc`;
  const child = htmlFor ? children : React.isValidElement<{ id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }>(children)
    ? React.cloneElement(children, {
        id: children.props.id ?? id,
        ...(hint || error ? { 'aria-describedby': descId } : {}),
        ...(error ? { 'aria-invalid': true } : {}),
      })
    : children;
  const controlId = htmlFor ?? (React.isValidElement<{ id?: string }>(children) ? (children.props.id ?? id) : undefined);
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={controlId}>{label}</Label>
      {child}
      {hint && !error && <p id={descId} className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p id={descId} className="text-xs text-destructive" role="alert">{error}</p>}
    </div>
  );
}
