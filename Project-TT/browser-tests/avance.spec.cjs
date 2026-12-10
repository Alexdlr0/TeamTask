// Flujo E2E de avance, carga de trabajo y recomendación de responsables
// (CU-06, CU-07, CU-08) en el navegador.
// Requiere los usuarios creados con `npm run seed:e2e`.

const { test, expect } = require('@playwright/test');

const PASSWORD = process.env.E2E_PASSWORD || 'E2e-Contrasena-1';
const LEADER = 'lider@e2e.teamtask.mx';
const MEMBER = 'integrante@e2e.teamtask.mx';

const projectName = `Avance E2E ${Date.now()}`;

function isoDate(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
    '-' + String(d.getDate()).padStart(2, '0');
}

// Las habilidades del integrante se ponen y se quitan por la API para no
// afectar a las demás pruebas.
async function setMemberSkills(request, skills) {
  const login = await request.post('/api/users/login', { data: { email: MEMBER, password: PASSWORD } });
  const { token } = await login.json();
  const res = await request.put('/api/users/me/skills', {
    data: { skills },
    headers: { Authorization: `Bearer ${token}` }
  });
  expect(res.ok()).toBe(true);
}

test.afterAll(async ({ request }) => {
  await setMemberSkills(request, []);
});

test('El líder ve el avance, la carga y asigna con la recomendación', async ({ page, request }) => {
  await setMemberSkills(request, ['Playwright']);

  await page.goto('/login.html');
  await page.locator('#email').fill(LEADER);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#submitBtn').click();
  await expect(page).toHaveURL(/\/app\.html$/);

  await page.locator('#projectName').fill(projectName);
  await page.locator('#projectStart').fill(isoDate(0));
  await page.locator('#projectEnd').fill(isoDate(30));
  await page.locator('#createProjectBtn').click();
  await expect(page.locator('#progressText')).toHaveText('Aún no hay tareas en este proyecto.');

  await page.locator('#memberEmail').fill(MEMBER);
  await page.locator('#addMemberBtn').click();
  await expect(page.locator('#memberList')).toContainText('Integrante E2E');

  await page.locator('#taskName').fill('Pruebas de navegador');
  await page.locator('#taskDescription').fill('Automatizar el flujo con Playwright');
  await page.locator('#taskComplexity').fill('4');
  await page.locator('#taskDeadline').fill(isoDate(5));
  await page.locator('#createTaskBtn').click();

  await expect(page.locator('#progressValue')).toHaveText('0%');
  await expect(page.locator('#progressText')).toContainText('0 de 1 tareas completadas');
  await expect(page.locator('#progressAlerts')).toContainText('1 tarea(s) abierta(s) sin responsable');

  // La recomendación pone primero a quien sabe Playwright.
  await page.getByRole('button', { name: 'Ver detalle de Pruebas de navegador' }).click();
  const best = page.locator('#recommendList > li').first();
  await expect(best).toContainText('⭐ Integrante E2E');
  await expect(best).toContainText('sabe Playwright');

  await best.getByRole('button', { name: 'Asignar a Integrante E2E' }).click();
  await expect(page.locator('#globalMessage')).toHaveText('Tarea asignada a Integrante E2E.');
  await expect(page.locator('#taskDetailFields')).toContainText('Integrante E2E');
  await expect(page.locator('#recommendList')).toContainText('Responsable actual');
  await expect(page.locator('#progressAlerts')).toBeHidden();

  const load = page.locator('#workloadList > li', { hasText: 'Integrante E2E' });
  await expect(load).toContainText('4 pts · 1 abierta(s)');

  // Al completarla, el avance llega a 100% y el integrante suma participación.
  const row = page.locator('#taskRows tr', { hasText: 'Pruebas de navegador' });
  await row.locator('.status-select').selectOption('En progreso');
  await expect(page.locator('#globalMessage')).toHaveText('Estado actualizado.');
  await row.locator('.status-select').selectOption('Completada');
  await expect(page.locator('#progressValue')).toHaveText('100%');
  await expect(page.locator('#progressBar')).toHaveAttribute('aria-valuenow', '100');
  await expect(load).toContainText('0 pts · 0 abierta(s) · 1 completada(s) · participación 100%');

  // Una tarea completada ya no muestra recomendación.
  await expect(page.locator('#taskRecommend')).toBeHidden();
});
