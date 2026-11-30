import { expect, test } from '@playwright/test';
import { loginAs } from './helpers';

test('diseño responsive: menú lateral como drawer en móvil', async ({ page }) => {
  await loginAs(page, 'moderator');
  await expect(page.getByRole('navigation', { name: 'Navegación principal' })).toBeHidden();
  await page.getByRole('button', { name: 'Abrir menú' }).click();
  await page.getByRole('link', { name: 'Jugadores', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Jugadores' })).toBeVisible();
  await page.waitForTimeout(600); // espera a que termine la animación de cierre del menú
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
