// Cambiar la contraseña desde "Mi cuenta" en el navegador.
// Usa al líder E2E y le devuelve su contraseña original al terminar, porque
// las demás pruebas también lo usan.
// Requiere los usuarios creados con `npm run seed:e2e`.

const { test, expect } = require('@playwright/test');

const PASSWORD = process.env.E2E_PASSWORD || 'E2e-Contrasena-1';
const TEMPORARY = 'Temporal-E2E-2026!';
const LEADER = 'lider@e2e.teamtask.mx';

async function login(page, password) {
  await page.goto('/login.html');
  await page.locator('#email').fill(LEADER);
  await page.locator('#password').fill(password);
  await page.locator('#submitBtn').click();
}

async function changePassword(page, current, next, confirm = next) {
  await page.locator('#passwordDetails summary').click();
  await page.locator('#currentPassword').fill(current);
  await page.locator('#newPassword').fill(next);
  await page.locator('#confirmPassword').fill(confirm);
  await page.locator('#changePasswordBtn').click();
}

// Respaldo: si la prueba falla a la mitad, deja la contraseña original.
test.afterAll(async ({ request }) => {
  const res = await request.post('/api/users/login', { data: { email: LEADER, password: TEMPORARY } });
  if (!res.ok()) return;
  const { token } = await res.json();
  await request.put('/api/users/me/password', {
    headers: { Authorization: `Bearer ${token}` },
    data: { currentPassword: TEMPORARY, newPassword: PASSWORD }
  });
});

test('El líder cambia su contraseña y entra con la nueva', async ({ page }) => {
  await login(page, PASSWORD);
  await expect(page).toHaveURL(/\/app\.html$/);
  await expect(page.locator('#accountEmail')).toHaveText('Sesión iniciada como ' + LEADER);
  const message = page.locator('#globalMessage');

  // La confirmación debe coincidir (se revisa antes de enviar).
  await changePassword(page, PASSWORD, TEMPORARY, 'Otra-Distinta-1');
  await expect(message).toHaveText('La confirmación no coincide con la nueva contraseña.');

  // Contraseña actual incorrecta: mensaje claro y la sesión sigue abierta.
  await page.locator('#passwordForm').evaluate((form) => form.reset());
  await page.locator('#currentPassword').fill('No-Es-La-Mia-1');
  await page.locator('#newPassword').fill(TEMPORARY);
  await page.locator('#confirmPassword').fill(TEMPORARY);
  await page.locator('#changePasswordBtn').click();
  await expect(message).toHaveText('La contraseña actual no es correcta.');
  await expect(page).toHaveURL(/\/app\.html$/);

  // Cambio correcto.
  await page.locator('#passwordForm').evaluate((form) => form.reset());
  await page.locator('#currentPassword').fill(PASSWORD);
  await page.locator('#newPassword').fill(TEMPORARY);
  await page.locator('#confirmPassword').fill(TEMPORARY);
  await page.locator('#changePasswordBtn').click();
  await expect(message).toHaveText('Contraseña actualizada. Úsala la próxima vez que inicies sesión.');
  await expect(page.locator('#passwordDetails')).not.toHaveAttribute('open', '');
  await expect(page.locator('#currentPassword')).toHaveValue('');

  // La anterior ya no sirve; la nueva sí.
  await page.locator('#logoutBtn').click();
  await login(page, PASSWORD);
  await expect(page).toHaveURL(/\/login\.html$/);
  await login(page, TEMPORARY);
  await expect(page).toHaveURL(/\/app\.html$/);

  // Regresa la contraseña original para las demás pruebas.
  await changePassword(page, TEMPORARY, PASSWORD);
  await expect(message).toHaveText('Contraseña actualizada. Úsala la próxima vez que inicies sesión.');
});
