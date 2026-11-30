'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Section } from '@/components/common';
import { ChangePasswordForm, MfaSetup } from '@/components/security-forms';
import { useMe } from '@/lib/hooks';

/** Pasos obligatorios antes de usar la intranet: cambio de contraseña inicial y activación de 2FA. */
export default function FirstStepsPage() {
  const me = useMe();
  const router = useRouter();
  const r = me.data?.restriction;
  useEffect(() => { if (me.data && !r) router.replace('/dashboard'); }, [me.data, r, router]);
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-xl font-semibold">Configuración de seguridad obligatoria</h1>
      <p className="mt-1 text-sm text-muted-foreground">Antes de continuar debes completar los siguientes pasos.</p>
      <div className="mt-6 grid gap-4">
        {r === 'password_change' && (
          <Section title="1. Cambia tu contraseña inicial" description="La contraseña temporal entregada por un administrador debe reemplazarse.">
            <ChangePasswordForm requireCurrent />
          </Section>
        )}
        {r === 'mfa_setup' && (
          <Section title="Activa la verificación en dos pasos" description="Tu rango requiere 2FA para acceder a la intranet.">
            <MfaSetup onDone={() => router.replace('/dashboard')} />
          </Section>
        )}
      </div>
    </div>
  );
}
