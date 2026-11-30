import { expect, test } from '@playwright/test';
import { loginAs } from './helpers';

test.describe.configure({ mode: 'serial' });
test.setTimeout(90_000);

test('login rechaza credenciales inválidas con mensaje genérico', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Usuario').fill('nadie');
  await page.getByLabel('Contraseña', { exact: true }).fill('incorrecta');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page.getByText('Usuario o contraseña incorrectos.')).toBeVisible();
});

test('rutas protegidas redirigen al login sin sesión', async ({ page }) => {
  await page.goto('/staff');
  await page.waitForURL('**/login**');
});

test('moderador: navegación filtrada por permisos y acceso denegado a Dirección', async ({ page }) => {
  await loginAs(page, 'moderator');
  const nav = page.getByRole('navigation', { name: 'Navegación principal' });
  await expect(nav.getByRole('link', { name: 'Jugadores', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Panel CEO' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Auditoría' })).toHaveCount(0);
  await page.goto('/direccion');
  await expect(page.getByText('No tienes permisos para realizar esta acción.').first()).toBeVisible();
});

test('CEO: 2FA, dashboard con datos reales, ficha de jugador y jefes de mafias', async ({ page }) => {
  await loginAs(page, 'ceo');
  await expect(page.getByText('Jugadores registrados')).toBeVisible();
  await expect(page.getByText('FiveM desconectado')).toBeVisible();
  await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: 'Jugadores', exact: true }).click();
  await page.getByRole('textbox', { name: 'Buscar en la tabla' }).fill('Prueba Uno');
  await page.getByRole('cell', { name: /Prueba Uno/ }).click();
  await expect(page.getByRole('heading', { name: 'Prueba Uno' })).toBeVisible();
  await page.getByRole('tab', { name: 'Inventario y armas' }).click();
  await expect(page.getByText('TEST000001')).toBeVisible();
  await page.goto('/mafias/jefes');
  await expect(page.getByText('Sin jefe registrado')).toBeVisible();
  await expect(page.getByText(/jefe_id .* no coincide/)).toBeVisible();
});

test('buscador global con Ctrl+K y tema claro/oscuro', async ({ page }) => {
  await loginAs(page, 'ceo');
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Buscar jugadores/).fill('Prueba Dos');
  await page.getByRole('option', { name: /Prueba Dos/ }).click();
  await expect(page.getByRole('heading', { name: 'Prueba Dos' })).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('button', { name: 'Cambiar tema' }).click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await page.getByRole('button', { name: 'Cambiar tema' }).click();
});

test('Staff: acción importante exige motivo y confirmación', async ({ page }) => {
  await loginAs(page, 'ceo');
  await page.goto('/staff');
  await page.getByRole('cell', { name: /Moderador de pruebas/ }).click();
  await page.waitForURL('**/staff/*');
  await expect(page.getByRole('heading', { name: 'Moderador de pruebas' })).toBeVisible();
  await page.getByRole('button', { name: 'Advertir' }).click();
  const confirm = page.getByRole('button', { name: 'Confirmar' });
  await expect(confirm).toBeDisabled();
  await page.getByRole('textbox', { name: /Motivo/ }).fill('Advertencia de prueba E2E');
  await confirm.click();
  await expect(page.getByText('Advertencia interna registrada')).toBeVisible();
  await page.getByRole('tab', { name: 'Historial' }).click();
  await expect(page.getByText('Advertencia de prueba E2E')).toBeVisible();
});
