// Flujo E2E de habilidades y disponibilidad (CU-04) en el navegador:
// el integrante registra sus habilidades, el líder las ve en el proyecto y
// cada quien cambia la disponibilidad que le corresponde.
// Requiere los usuarios creados con `npm run seed:e2e`.

const { test, expect } = require('@playwright/test');

const PASSWORD = process.env.E2E_PASSWORD || 'E2e-Contrasena-1';
const LEADER = 'lider@e2e.teamtask.mx';
const MEMBER = 'integrante@e2e.teamtask.mx';

const projectName = `Habilidades E2E ${Date.now()}`;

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

async function addSkill(page, skill) {
  await page.locator('#skillInput').fill(skill);
  await page.locator('#addSkillBtn').click();
  await expect(page.locator('#skillList')).toContainText(skill);
  await expect(page.locator('#addSkillBtn')).toBeEnabled();
}

test.describe.configure({ mode: 'serial' });

test('El integrante registra y quita habilidades', async ({ page }) => {
  await login(page, MEMBER);

  // Empieza sin habilidades (seed:e2e recrea a los usuarios).
  await expect(page.locator('#emptySkills')).toBeVisible();

  await addSkill(page, 'Playwright');
  await addSkill(page, 'SQL');
  await addSkill(page, 'Diseño UI');
  await expect(page.locator('#emptySkills')).toBeHidden();

  // Una repetida (sin importar mayúsculas) no se duplica.
  await page.locator('#skillInput').fill('sql');
  await page.locator('#addSkillBtn').click();
  await expect(page.locator('#globalMessage')).toHaveText('Ya tienes registrada la habilidad "sql".');
  await expect(page.locator('#skillList .chip', { hasText: /^SQL/i })).toHaveCount(1);

  // Un texto inválido muestra el error del servidor.
  await page.locator('#skillInput').fill('<b>');
  await page.locator('#addSkillBtn').click();
  await expect(page.locator('#globalMessage')).toContainText('caracteres no permitidos');

  await page.getByRole('button', { name: 'Quitar habilidad Diseño UI' }).click();
  await expect(page.locator('#skillList')).not.toContainText('Diseño UI');

  await page.reload();
  await expect(page.locator('#skillList .chip')).toHaveCount(2);
});

test('El líder ve las habilidades y cambia la disponibilidad; el integrante sólo la suya', async ({ page }) => {
  await login(page, LEADER);

  await page.locator('#projectName').fill(projectName);
  await page.locator('#projectStart').fill(isoDate(0));
  await page.locator('#projectEnd').fill(isoDate(30));
  await page.locator('#createProjectBtn').click();
  await page.locator('#memberEmail').fill(MEMBER);
  await page.locator('#addMemberBtn').click();

  const memberRow = page.locator('#memberList > li', { hasText: 'Integrante E2E' });
  await expect(memberRow.locator('.chip')).toHaveText(['Playwright', 'SQL']);

  const input = page.getByLabel('Disponibilidad de Integrante E2E (%)');
  await input.fill('40');
  await input.press('Enter');
  await expect(page.locator('#globalMessage')).toHaveText('Disponibilidad actualizada correctamente.');
  await expect(page.locator('#historyList')).toContainText('cambió la disponibilidad de Integrante E2E de 100% a 40%');

  await page.locator('#logoutBtn').click();
  await login(page, MEMBER);
  await page.locator('.project-item', { hasText: projectName }).click();

  // Puede cambiar la suya, pero no la del líder.
  await expect(page.getByLabel('Disponibilidad de Líder E2E (%)')).toHaveCount(0);
  const own = page.getByLabel('Disponibilidad de Integrante E2E (%)');
  await expect(own).toHaveValue('40');
  await own.fill('70');
  await own.press('Enter');
  await expect(page.locator('#globalMessage')).toHaveText('Disponibilidad actualizada correctamente.');
  await expect(own).toHaveValue('70');
});
