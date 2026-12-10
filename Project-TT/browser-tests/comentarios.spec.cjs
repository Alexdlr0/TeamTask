// Flujo E2E de comentarios en tareas (CU-14) en el navegador, incluido un
// intento de inyección de HTML (XSS).
// Requiere los usuarios creados con `npm run seed:e2e`.

const { test, expect } = require('@playwright/test');

const PASSWORD = process.env.E2E_PASSWORD || 'E2e-Contrasena-1';
const LEADER = 'lider@e2e.teamtask.mx';
const MEMBER = 'integrante@e2e.teamtask.mx';

const suffix = Date.now();
const projectName = `Comentarios E2E ${suffix}`;
const taskName = `Tarea comentada ${suffix}`;
const XSS = '<img src=x onerror="window.__xss=1">';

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

async function comment(page, text) {
  await page.locator('#commentInput').fill(text);
  await page.locator('#commentSubmit').click();
  await expect(page.locator('#globalMessage')).toHaveText('Comentario publicado.');
}

test.describe.configure({ mode: 'serial' });

test('El líder comenta una tarea', async ({ page }) => {
  await login(page, LEADER);

  await page.locator('#projectName').fill(projectName);
  await page.locator('#projectStart').fill(isoDate(0));
  await page.locator('#projectEnd').fill(isoDate(30));
  await page.locator('#createProjectBtn').click();
  await page.locator('#memberEmail').fill(MEMBER);
  await page.locator('#addMemberBtn').click();
  await expect(page.locator('#memberList')).toContainText('Integrante E2E');

  await page.locator('#taskName').fill(taskName);
  await page.locator('#taskDescription').fill('Tarea con comentarios');
  await page.locator('#taskDeadline').fill(isoDate(5));
  await page.locator('#createTaskBtn').click();

  await page.getByRole('button', { name: 'Ver detalle de ' + taskName }).click();
  await expect(page.locator('#emptyComments')).toBeVisible();

  await comment(page, 'Revisen los requisitos antes de empezar.');
  await expect(page.locator('#commentsTitle')).toHaveText('Comentarios (1)');
  await expect(page.locator('#commentList')).toContainText('Líder E2E (tú)');
  await expect(page.locator('#historyList')).toContainText('comentó en la tarea "' + taskName + '"');
});

test('El integrante lee, comenta (con HTML que no se ejecuta) y borra sólo lo suyo', async ({ page }) => {
  page.on('dialog', (dialog) => dialog.accept());
  await login(page, MEMBER);

  await page.locator('.project-item', { hasText: projectName }).click();
  await page.getByRole('button', { name: 'Ver detalle de ' + taskName }).click();

  const list = page.locator('#commentList');
  await expect(list).toContainText('Revisen los requisitos antes de empezar.');
  // No puede borrar el comentario del líder.
  await expect(list.getByRole('button', { name: 'Borrar comentario de Líder E2E' })).toHaveCount(0);

  // El HTML se muestra como texto y no se ejecuta.
  await comment(page, XSS);
  await expect(list.locator('.comment-body', { hasText: XSS })).toBeVisible();
  await expect(list.locator('img')).toHaveCount(0);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();

  // Borra su propio comentario.
  await list.getByRole('button', { name: 'Borrar comentario de Integrante E2E' }).click();
  await expect(page.locator('#globalMessage')).toHaveText('Comentario borrado.');
  await expect(list.locator('.comment')).toHaveCount(1);
  await expect(page.locator('#commentsTitle')).toHaveText('Comentarios (1)');
});

test('Al recargar la tarea se conserva el comentario a medio escribir', async ({ page }) => {
  await login(page, LEADER);
  await page.locator('.project-item', { hasText: projectName }).click();
  await page.getByRole('button', { name: 'Ver detalle de ' + taskName }).click();

  await page.locator('#commentInput').fill('Borrador sin enviar');

  // Asignar la tarea recarga el proyecto y vuelve a dibujar el detalle.
  await page.locator('#taskRows tr', { hasText: taskName }).locator('.assign-select')
    .selectOption({ label: 'Integrante E2E' });
  await expect(page.locator('#globalMessage')).toHaveText('Tarea asignada correctamente.');
  await expect(page.locator('#taskDetailFields')).toContainText('Integrante E2E');

  await expect(page.locator('#commentInput')).toHaveValue('Borrador sin enviar');
  await expect(page.locator('#commentList .comment')).toHaveCount(1);
});
