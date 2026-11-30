'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { passwordSchema } from '@intranet/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { api, ApiError } from '@/lib/api';
import { Button } from './ui/button';
import { Field, Input } from './ui/input';

const pwSchema = (requireCurrent: boolean) => z.object({
  currentPassword: requireCurrent ? z.string().min(1, 'Introduce tu contraseña actual') : z.string().optional(),
  newPassword: passwordSchema,
  confirm: z.string(),
}).refine((d) => d.newPassword === d.confirm, { path: ['confirm'], message: 'Las contraseñas no coinciden' });

export function ChangePasswordForm({ requireCurrent, onDone }: { requireCurrent: boolean; onDone?: () => void }) {
  const qc = useQueryClient();
  const schema = pwSchema(requireCurrent);
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { currentPassword: '', newPassword: '', confirm: '' } });
  const onSubmit = form.handleSubmit(async (v) => {
    try {
      const r = await api<{ otherSessionsRevoked: number }>('/auth/password', { method: 'POST', body: { currentPassword: v.currentPassword || undefined, newPassword: v.newPassword } });
      toast.success(`Contraseña actualizada${r.otherSessionsRevoked ? `. Se cerraron ${r.otherSessionsRevoked} sesiones.` : '.'}`);
      form.reset();
      await qc.invalidateQueries({ queryKey: ['me'] });
      onDone?.();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : 'No se pudo cambiar la contraseña.'); }
  });
  return (
    <form onSubmit={onSubmit} className="grid max-w-md gap-3">
      {requireCurrent && <Field label="Contraseña actual" error={form.formState.errors.currentPassword?.message}><Input type="password" autoComplete="current-password" {...form.register('currentPassword')} /></Field>}
      <Field label="Nueva contraseña" error={form.formState.errors.newPassword?.message} hint="Mínimo 12 caracteres con mayúsculas, minúsculas y números.">
        <Input type="password" autoComplete="new-password" {...form.register('newPassword')} />
      </Field>
      <Field label="Confirmar nueva contraseña" error={form.formState.errors.confirm?.message}><Input type="password" autoComplete="new-password" {...form.register('confirm')} /></Field>
      <Button type="submit" loading={form.formState.isSubmitting} className="w-fit">Guardar contraseña</Button>
    </form>
  );
}

export function MfaSetup({ onDone }: { onDone?: () => void }) {
  const qc = useQueryClient();
  const [setup, setSetup] = useState<{ qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);
  const start = async () => {
    setLoading(true);
    try { setSetup(await api<{ qr: string; secret: string }>('/auth/mfa/setup', { method: 'POST' })); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : 'No se pudo iniciar la configuración.'); }
    finally { setLoading(false); }
  };
  const enable = async () => {
    setLoading(true);
    try {
      const r = await api<{ recoveryCodes: string[] }>('/auth/mfa/enable', { method: 'POST', body: { code } });
      setCodes(r.recoveryCodes);
      toast.success('Verificación en dos pasos activada.');
    } catch (e) { toast.error(e instanceof ApiError ? e.message : 'Código incorrecto.'); }
    finally { setLoading(false); }
  };
  if (codes) return (
    <div className="grid max-w-md gap-3">
      <p className="text-sm">Guarda estos <strong>códigos de recuperación</strong> en un lugar seguro. Cada uno sirve una sola vez y no volverán a mostrarse.</p>
      <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-muted/40 p-3 font-mono text-sm">{codes.map((c) => <span key={c}>{c}</span>)}</div>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => { void navigator.clipboard.writeText(codes.join('\n')); toast.success('Copiados al portapapeles'); }}><Copy /> Copiar</Button>
        <Button onClick={async () => { await qc.invalidateQueries({ queryKey: ['me'] }); onDone?.(); }}>He guardado los códigos</Button>
      </div>
    </div>
  );
  if (!setup) return <Button onClick={() => void start()} loading={loading} className="w-fit"><ShieldCheck /> Configurar verificación en dos pasos</Button>;
  return (
    <div className="grid max-w-md gap-3">
      <p className="text-sm text-muted-foreground">Escanea el código con tu aplicación autenticadora (Google Authenticator, Aegis, 1Password…) e introduce el código generado.</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={setup.qr} alt="Código QR de configuración TOTP" width={180} height={180} className="rounded-lg border border-border bg-white p-2" />
      <p className="text-xs text-muted-foreground">Clave manual: <span className="break-all font-mono">{setup.secret}</span></p>
      <Field label="Código de verificación">
        <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" className="w-40 font-mono tracking-widest" />
      </Field>
      <Button onClick={() => void enable()} loading={loading} disabled={code.length !== 6} className="w-fit">Activar</Button>
    </div>
  );
}
