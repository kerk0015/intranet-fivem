'use client';
import { useQueryClient } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';

function VerifyForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useSearchParams();
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const next = params.get('next');
  const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true); setError(null);
    try {
      await api('/auth/mfa/verify', { method: 'POST', body: { code: code.trim() } });
      qc.clear();
      const me = await api<{ restriction: string | null }>('/auth/me');
      router.replace(me.restriction ? '/primeros-pasos' : safeNext);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo verificar el código.');
      if (err instanceof ApiError && err.status === 401 && err.code === 'UNAUTHORIZED') router.replace('/login');
      setCode('');
    } finally { setLoading(false); }
  };

  return (
    <form onSubmit={submit} className="grid gap-4">
      {error && <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">{error}</div>}
      <Field label={recovery ? 'Código de recuperación' : 'Código de 6 dígitos'}>
        <Input value={code} onChange={(e) => setCode(recovery ? e.target.value : e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode={recovery ? 'text' : 'numeric'} autoComplete="one-time-code" autoFocus placeholder={recovery ? 'xxxxx-xxxxx' : '000000'} className="text-center font-mono text-lg tracking-[0.4em]" />
      </Field>
      <Button type="submit" loading={loading} disabled={recovery ? code.length < 10 : code.length !== 6}>Verificar</Button>
      <button type="button" className="text-xs text-primary hover:underline" onClick={() => { setRecovery((r) => !r); setCode(''); }}>
        {recovery ? 'Usar la aplicación autenticadora' : 'Usar un código de recuperación'}
      </button>
    </form>
  );
}

export default function VerifyPage() {
  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-xl">
        <div className="mb-5 flex flex-col items-center gap-2 text-center">
          <div className="flex size-10 items-center justify-center rounded-full bg-primary/15 text-primary"><KeyRound className="size-5" /></div>
          <h1 className="text-lg font-semibold">Verificación en dos pasos</h1>
          <p className="text-sm text-muted-foreground">Introduce el código de tu aplicación autenticadora.</p>
        </div>
        <Suspense fallback={null}><VerifyForm /></Suspense>
      </div>
    </div>
  );
}
