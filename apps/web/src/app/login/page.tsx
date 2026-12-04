'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { Eye, EyeOff, LogIn, ShieldCheck } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { api, ApiError, navigateToApi } from '@/lib/api';

const schema = z.object({ username: z.string().trim().min(1, 'Introduce tu usuario'), password: z.string().min(1, 'Introduce tu contraseña') });

const OAUTH_ERRORS: Record<string, string> = {
  not_authorized: 'Tu cuenta de Discord no está autorizada para acceder. La pertenencia al servidor no otorga acceso: solicita una cuenta a Dirección.',
  access_revoked: 'Tu acceso a la intranet fue revocado o suspendido.',
  oauth_state: 'La sesión de autenticación expiró. Inténtalo de nuevo.',
  discord_api: 'No se pudo verificar tu identidad con Discord. Inténtalo más tarde.',
  discord_disabled: 'El inicio de sesión con Discord no está habilitado.',
  locked: 'Cuenta bloqueada temporalmente por intentos fallidos.',
};

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(params.get('error') ? (OAUTH_ERRORS[params.get('error')!] ?? 'No se pudo iniciar sesión.') : null);
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { username: '', password: '' } });
  const next = params.get('next');
  const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      const r = await api<{ mfaRequired: boolean; mustChangePassword: boolean }>('/auth/login', { method: 'POST', body: values });
      qc.clear();
      if (r.mfaRequired) router.replace(`/login/verificacion?next=${encodeURIComponent(safeNext)}`);
      else if (r.mustChangePassword) router.replace('/primeros-pasos');
      else router.replace(safeNext);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo conectar con el servidor.');
      form.setValue('password', '');
    }
  });

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      {error && <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">{error}</div>}
      <Field label="Usuario" error={form.formState.errors.username?.message}>
        <Input autoComplete="username" autoFocus {...form.register('username')} aria-invalid={Boolean(form.formState.errors.username)} />
      </Field>
      <Field label="Contraseña" htmlFor="login-password" error={form.formState.errors.password?.message}>
        <div className="relative">
          <Input id="login-password" type={show ? 'text' : 'password'} autoComplete="current-password" className="pr-10" {...form.register('password')} aria-invalid={Boolean(form.formState.errors.password)} />
          <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
      </Field>
      <Button type="submit" loading={form.formState.isSubmitting} className="mt-1"><LogIn /> Iniciar sesión</Button>
      <div className="relative my-1 text-center text-xs text-muted-foreground">
        <span className="relative z-10 bg-card px-2">o</span>
        <span className="absolute inset-x-0 top-1/2 h-px bg-border" />
      </div>
      <Button type="button" variant="outline" onClick={() => navigateToApi('/api/auth/discord')}>
        <svg viewBox="0 0 24 24" className="size-4 fill-[#5865F2]" aria-hidden><path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.3 18.3 0 0 0-5.6 0L8.6 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.7.1 18.2a19.9 19.9 0 0 0 6 3l1.3-2a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4a12.8 12.8 0 0 1-2 1l1.3 2a19.8 19.8 0 0 0 6-3c.5-5.2-.9-9.8-3.6-13.8ZM8 15.4c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.6 8 10.6s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z" /></svg>
        Continuar con Discord
      </Button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-10">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,color-mix(in_oklab,var(--primary)_18%,transparent),transparent_60%)]" aria-hidden />
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} className="relative w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <div className="flex size-11 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-secondary text-sm font-bold text-white shadow-lg shadow-primary/30">MR</div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Maleanteo RP - Intranet</h1>
            <p className="mt-1 text-sm text-muted-foreground">Acceso exclusivo para personal autorizado</p>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-6 shadow-xl">
          <Suspense fallback={null}><LoginForm /></Suspense>
        </div>
        <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5" /> No existe registro público. Las cuentas son autorizadas por Dirección.
        </p>
      </motion.div>
    </div>
  );
}
