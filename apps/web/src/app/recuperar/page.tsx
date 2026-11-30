'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { passwordSchema } from '@intranet/shared';
import { CheckCircle2, LockKeyhole } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';

const schema = z.object({ newPassword: passwordSchema, confirm: z.string() }).refine((d) => d.newPassword === d.confirm, { path: ['confirm'], message: 'Las contraseñas no coinciden' });

function ResetForm() {
  const token = useSearchParams().get('token') ?? '';
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(token ? null : 'Enlace inválido. Solicita uno nuevo a un administrador.');
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { newPassword: '', confirm: '' } });
  const onSubmit = form.handleSubmit(async (v) => {
    setError(null);
    try { await api('/auth/password-reset/redeem', { method: 'POST', body: { token, newPassword: v.newPassword } }); setDone(true); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'No se pudo restablecer la contraseña.'); }
  });
  if (done) return (
    <div className="grid gap-4 text-center">
      <CheckCircle2 className="mx-auto size-8 text-success" />
      <p className="text-sm">Contraseña restablecida. Todas las sesiones anteriores fueron cerradas.</p>
      <Button asChild><Link href="/login">Ir al inicio de sesión</Link></Button>
    </div>
  );
  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      {error && <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">{error}</div>}
      <Field label="Nueva contraseña" error={form.formState.errors.newPassword?.message} hint="Mínimo 12 caracteres con mayúsculas, minúsculas y números.">
        <Input type="password" autoComplete="new-password" {...form.register('newPassword')} />
      </Field>
      <Field label="Confirmar contraseña" error={form.formState.errors.confirm?.message}>
        <Input type="password" autoComplete="new-password" {...form.register('confirm')} />
      </Field>
      <Button type="submit" loading={form.formState.isSubmitting} disabled={!token}>Restablecer contraseña</Button>
    </form>
  );
}

export default function RecoverPage() {
  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-xl">
        <div className="mb-5 flex flex-col items-center gap-2 text-center">
          <div className="flex size-10 items-center justify-center rounded-full bg-primary/15 text-primary"><LockKeyhole className="size-5" /></div>
          <h1 className="text-lg font-semibold">Recuperar acceso</h1>
          <p className="text-sm text-muted-foreground">Enlace de un solo uso emitido por un administrador (válido 1 hora).</p>
        </div>
        <Suspense fallback={null}><ResetForm /></Suspense>
      </div>
    </div>
  );
}
