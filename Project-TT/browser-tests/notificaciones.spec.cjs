// Flujo E2E de notificaciones y recordatorios (CU-13) en el navegador.
// Requiere los usuarios creados con `npm run seed:e2e`.

const { test, expect } = require('@playwright/test');

const PASSWORD = process.env.E2E_PASSWORD || 'E2e-Contrasena-1';
const LEADER = 'lider@e2e.teamtask.mx';
const MEMBER = 'integrante@e2e.teamtask.mx';

const suffix = Date.now();
const projectName = `Avisos E2E ${suffix}`;
const taskName = `Entrega urgente ${suffix}`;

function isoDate(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
    '-' + String(d.getDate()).padStart(2, '0');
}

async function login(page, email) {
  await page.goto('/login.html');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#submitBtn').click();
  await expect(page).toHaveURL(/\/app\.html$/);
}

test.describe.configure({ mode: 'serial' });

test('El líder agrega al integrante y le asigna una tarea que vence mañana', async ({ page }) => {
  await login(page, LEADER);

  await page.locator('#projectName').fill(projectName);
  await page.locator('#projectStart').fill(isoDate(0));
  await page.locator('#projectEnd').fill(isoDate(30));
  await page.locator('#createProjectBtn').click();
  await page.locator('#memberEmail').fill(MEMBER);
  await page.locator('#addMemberBtn').click();
  await expect(page.locator('#memberList')).toContainText('Integrante E2E');

  await page.locator('#taskName').fill(taskName);
  await page.locator('#taskDescription').fill('Con recordatorio');
  await page.locator('#taskDeadline').fill(isoDate(1));
  await page.locator('#createTaskBtn').click();

  await page.locator('#taskRows tr', { hasText: taskName }).locator('.assign-select')
    .selectOption({ label: 'Integrante E2E' });
  await expect(page.locator('#globalMessage')).toHaveText('Tarea asignada correctamente.');
});

test('El integrante ve la campana, el recordatorio y abre la tarea desde el aviso', async ({ page }) => {
  await login(page, MEMBER);

  const bell = page.locator('#notifBtn');
  await expect(page.locator('#notifCount')).toBeVisible();
  await expect(bell).toHaveAttribute('aria-label', /sin leer/);

  await bell.click();
  const panel = page.locator('#notifPanel');
  await expect(panel).toBeVisible();
  await expect(bell).toHaveAttribute('aria-expanded', 'true');

  await expect(page.locator('#notifReminders')).toContainText(taskName + ' — vence mañana');
  await expect(page.locator('#notifList')).toContainText('Líder E2E te agregó al proyecto "' + projectName + '"');

  // Escape cierra el panel.
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // Clic en el aviso: lo marca como leído y abre la tarea.
  await bell.click();
  const assigned = page.locator('#notifList .notif-item', { hasText: 'te asignó la tarea "' + taskName + '"' });
  await expect(assigned).toHaveClass(/is-unread/);
  await assigned.click();
  await expect(panel).toBeHidden();
  await expect(page.locator('#taskDetail')).toBeVisible();
  await expect(page.locator('#taskDetail')).toContainText(taskName);

  await bell.click();
  await expect(assigned).not.toHaveClass(/is-unread/);

  // Marcar todas como leídas.
  await page.locator('#notifReadAll').click();
  await expect(page.locator('#notifList .is-unread')).toHaveCount(0);
  await expect(page.locator('#notifReadAll')).toBeHidden();
  await page.keyboard.press('Escape');

  // Cambia el estado: el aviso le llega al líder.
  await page.locator('#taskRows tr', { hasText: taskName }).locator('.status-select').selectOption('En progreso');
  await expect(page.locator('#globalMessage')).toHaveText('Estado actualizado.');
});

test('El líder recibe el aviso del cambio de estado', async ({ page }) => {
  await login(page, LEADER);

  await page.locator('#notifBtn').click();
  await expect(page.locator('#notifList')).toContainText(
    'Integrante E2E cambió la tarea "' + taskName + '" a "En progreso".'
  );
  // Clic fuera cierra el panel.
  await page.locator('main').click({ position: { x: 5, y: 5 } });
  await expect(page.locator('#notifPanel')).toBeHidden();
});
