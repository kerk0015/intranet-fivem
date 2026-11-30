import { readFileSync } from 'node:fs';
import path from 'node:path';
import { generateTOTP } from '@oslojs/otp';
import { decodeBase32IgnorePadding } from '@oslojs/encoding';
import { expect, type Page } from '@playwright/test';

export const creds = JSON.parse(readFileSync(path.join(import.meta.dirname, '.auth.json'), 'utf8')) as {
  moderator: { username: string; password: string }; ceo: { username: string; password: string; totp: string };
};

let lastWindow = -1;

export async function loginAs(page: Page, who: 'moderator' | 'ceo') {
  const u = creds[who];
  await page.goto('/login');
  await page.getByLabel('Usuario').fill(u.username);
  await page.getByLabel('Contraseña', { exact: true }).fill(u.password);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  if (who === 'ceo') {
    await page.waitForURL('**/login/verificacion**');
    // Un código TOTP no puede reutilizarse (anti-replay): se espera a la siguiente ventana si hace falta.
    const w = Math.floor(Date.now() / 30_000);
    if (w === lastWindow) await page.waitForTimeout(30_000 - (Date.now() % 30_000) + 500);
    lastWindow = Math.floor(Date.now() / 30_000);
    await page.getByLabel('Código de 6 dígitos').fill(generateTOTP(decodeBase32IgnorePadding(creds.ceo.totp), 30, 6));
    await page.getByRole('button', { name: 'Verificar' }).click();
  }
  await page.waitForURL('**/dashboard');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}
