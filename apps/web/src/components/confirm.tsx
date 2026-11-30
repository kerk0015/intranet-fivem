'use client';
import * as React from 'react';
import { AlertDialog, AlertDialogContent } from './ui/dialog';
import { Field, Textarea } from './ui/input';

/**
 * Confirmación de acciones importantes con MOTIVO OBLIGATORIO (queda registrado en auditoría).
 * Uso: <ConfirmReason trigger={<Button/>} title=".." onConfirm={(reason) => mutate({ reason })} />
 */
export function ConfirmReason({ trigger, title, description, confirmLabel, destructive, onConfirm, loading, minLength = 5, children }: {
  trigger: React.ReactElement; title: string; description: string; confirmLabel?: string; destructive?: boolean;
  onConfirm: (reason: string) => Promise<unknown> | void; loading?: boolean; minLength?: number; children?: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState('');
  const valid = reason.trim().length >= minLength;
  return (
    <AlertDialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setReason(''); }}>
      {React.cloneElement(trigger as React.ReactElement<{ onClick?: () => void }>, { onClick: () => setOpen(true) })}
      <AlertDialogContent
        title={title}
        description={description}
        {...(confirmLabel ? { confirmLabel } : {})}
        {...(destructive ? { destructive } : {})}
        {...(loading !== undefined ? { loading } : {})}
        confirmDisabled={!valid}
        onConfirm={async () => {
          try {
            await onConfirm(reason.trim());
            setOpen(false);
            setReason('');
          } catch {
            /* el toast de error lo gestiona la mutación */
          }
        }}
      >
        {children}
        <Field label="Motivo (obligatorio, queda registrado en auditoría)" {...(!valid && reason.length > 0 ? { error: `Mínimo ${minLength} caracteres` } : {})}>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Describe el motivo de esta acción…" autoFocus maxLength={1000} />
        </Field>
      </AlertDialogContent>
    </AlertDialog>
  );
}
