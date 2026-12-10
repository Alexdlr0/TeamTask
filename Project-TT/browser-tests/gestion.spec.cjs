// Flujo E2E de gestión en el navegador: el líder abre el detalle de una
// tarea, la edita, borra otra, edita el proyecto y quita a un integrante.
// Requiere los usuarios creados con `npm run seed:e2e`.

const { test, expect } = require('@playwright/test');

const PASSWORD = process.env.E2E_PASSWORD || 'E2e-Contrasena-1';
const LEADER = 'lider@e2e.teamtask.mx';
const MEMBER = 'integrante@e2e.teamtask.mx';

const suffix = Date.now();
const projectName = `Gestión E2E ${suffix}`;

function isoDate(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
    '-' + String(d.getDate()).padStart(2, '0');
}

async function createTask(page, name) {
  await page.locator('#taskName').fill(name);
  await page.locator('#taskDescription').fill('Descripción de ' + name);
  await page.locator('#taskComplexity').fill('3');
  await page.locator('#taskDeadline').fill(isoDate(5));
  await page.locator('#createTaskBtn').click();
  await expect(page.locator('#taskRows tr', { hasText: name })).toBeVisible();
}

test('El líder edita y borra tareas, edita el proyecto y quita a un integrante', async ({ page }) => {
  // Las confirmaciones (borrar, quitar) se aceptan.
  page.on('dialog', (dialog) => dialog.accept());

  await page.goto('/login.html');
  await page.locator('#email').fill(LEADER);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#submitBtn').click();
  await expect(page).toHaveURL(/\/app\.html$/);

  await page.locator('#projectName').fill(projectName);
  await page.locator('#projectStart').fill(isoDate(0));
  await page.locator('#projectEnd').fill(isoDate(30));
  await page.locator('#createProjectBtn').click();
  await expect(page.locator('#detailName')).toHaveText(projectName);

  await page.locator('#memberEmail').fill(MEMBER);
  await page.locator('#addMemberBtn').click();
  await expect(page.locator('#memberList')).toContainText('Integrante E2E');

  await createTask(page, 'Tarea para editar');
  await createTask(page, 'Tarea para borrar');

  // Detalle y edición
  await page.getByRole('button', { name: 'Ver detalle de Tarea para editar' }).click();
  const detail = page.locator('#taskDetail');
  await expect(detail).toBeVisible();
  await expect(page.locator('#taskDetailName')).toHaveText('Tarea para editar');
  await expect(page.locator('#taskDetailFields')).toContainText('Sin asignar');

  await page.locator('#editTaskBtn').click();
  await page.locator('#editTaskName').fill('Tarea editada');
  await page.locator('#editTaskPriority').selectOption('Crítica');
  await page.locator('#saveTaskBtn').click();
  await expect(page.locator('#globalMessage')).toHaveText('Tarea actualizada correctamente.');
  await expect(page.locator('#taskDetailName')).toHaveText('Tarea editada');
  await expect(page.locator('#taskDetailFields')).toContainText('Crítica');
  await expect(page.locator('#taskRows tr', { hasText: 'Tarea editada' })).toBeVisible();
  await expect(page.locator('#historyList')).toContainText('editó la tarea "Tarea editada" (nombre, prioridad)');

  // Borrar otra tarea
  await page.getByRole('button', { name: 'Ver detalle de Tarea para borrar' }).click();
  await page.locator('#deleteTaskBtn').click();
  await expect(page.locator('#globalMessage')).toHaveText('Tarea borrada.');
  await expect(detail).toBeHidden();
  await expect(page.locator('#taskRows tr', { hasText: 'Tarea para borrar' })).toHaveCount(0);
  await expect(page.locator('#historyList')).toContainText('borró la tarea "Tarea para borrar"');

  // Editar el proyecto
  await page.locator('#editProjectBtn').click();
  await page.locator('#editProjectName').fill(projectName + ' (editado)');
  await page.locator('#editProjectStatus').selectOption('En pausa');
  await page.locator('#saveProjectBtn').click();
  await expect(page.locator('#detailName')).toHaveText(projectName + ' (editado)');
  await expect(page.locator('#detailStatus')).toHaveText('En pausa');
  await expect(page.locator('.project-item.is-active')).toContainText(projectName + ' (editado)');

  // Quitar al integrante (el líder no tiene botón para quitarse)
  await expect(page.locator('#memberList li', { hasText: 'Líder E2E' }).getByRole('button')).toHaveCount(0);
  await page.getByRole('button', { name: 'Quitar a Integrante E2E del proyecto' }).click();
  await expect(page.locator('#globalMessage')).toHaveText('Integrante E2E ya no está en el proyecto.');
  await expect(page.locator('#memberList')).not.toContainText('Integrante E2E');
  await expect(page.locator('#historyList')).toContainText('quitó a Integrante E2E del proyecto');
});

test('Un integrante ve el detalle de una tarea pero no puede editarla ni borrarla', async ({ page }) => {
  await page.goto('/login.html');
  await page.locator('#email').fill(LEADER);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#submitBtn').click();
  await expect(page).toHaveURL(/\/app\.html$/);

  const name = `Solo lectura ${suffix}`;
  await page.locator('#projectName').fill(name);
  await page.locator('#projectStart').fill(isoDate(0));
  await page.locator('#projectEnd').fill(isoDate(30));
  await page.locator('#createProjectBtn').click();
  await page.locator('#memberEmail').fill(MEMBER);
  await page.locator('#addMemberBtn').click();
  await expect(page.locator('#memberList')).toContainText('Integrante E2E');
  await createTask(page, 'Tarea visible');
  await page.locator('#logoutBtn').click();

  await page.locator('#email').fill(MEMBER);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#submitBtn').click();
  await expect(page).toHaveURL(/\/app\.html$/);

  await page.locator('.project-item', { hasText: name }).click();
  await expect(page.locator('#editProjectBtn')).toBeHidden();
  await expect(page.locator('#memberList').getByRole('button', { name: /Quitar/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Ver detalle de Tarea visible' }).click();
  await expect(page.locator('#taskDetail')).toBeVisible();
  await expect(page.locator('#editTaskBtn')).toBeHidden();
  await expect(page.locator('#deleteTaskBtn')).toBeHidden();

  await page.locator('#closeTaskBtn').click();
  await expect(page.locator('#taskDetail')).toBeHidden();
});
