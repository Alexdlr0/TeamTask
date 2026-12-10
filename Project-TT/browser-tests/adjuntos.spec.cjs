// Flujo E2E de archivos adjuntos (CU-15) en el navegador: subir, descargar
// los mismos bytes, rechazar un .exe renombrado y borrar.
// Requiere los usuarios creados con `npm run seed:e2e`.

const { test, expect } = require('@playwright/test');

const PASSWORD = process.env.E2E_PASSWORD || 'E2e-Contrasena-1';
const LEADER = 'lider@e2e.teamtask.mx';
const MEMBER = 'integrante@e2e.teamtask.mx';

const suffix = Date.now();
const projectName = `Adjuntos E2E ${suffix}`;
const taskName = `Tarea con archivos ${suffix}`;
const PDF = Buffer.from('%PDF-1.7\nReporte de avance\n%%EOF');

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

async function openTask(page) {
  await page.locator('.project-item', { hasText: projectName }).click();
  await page.getByRole('button', { name: 'Ver detalle de ' + taskName }).click();
  await expect(page.locator('#attachmentsSection')).toBeVisible();
}

test.describe.configure({ mode: 'serial' });

test('El integrante adjunta un PDF, lo descarga y un .exe renombrado se rechaza', async ({ page }) => {
  await login(page, LEADER);
  await page.locator('#projectName').fill(projectName);
  await page.locator('#projectStart').fill(isoDate(0));
  await page.locator('#projectEnd').fill(isoDate(30));
  await page.locator('#createProjectBtn').click();
  await page.locator('#memberEmail').fill(MEMBER);
  await page.locator('#addMemberBtn').click();
  await expect(page.locator('#memberList')).toContainText('Integrante E2E');
  await page.locator('#taskName').fill(taskName);
  await page.locator('#taskDescription').fill('Con archivos');
  await page.locator('#taskDeadline').fill(isoDate(5));
  await page.locator('#createTaskBtn').click();
  await expect(page.locator('#taskRows')).toContainText(taskName);

  await page.locator('#logoutBtn').click();
  await login(page, MEMBER);
  await openTask(page);
  await expect(page.locator('#emptyAttachments')).toBeVisible();

  // Subir un PDF.
  await page.locator('#attachmentInput').setInputFiles({
    name: 'Reporte de avance.pdf', mimeType: 'application/pdf', buffer: PDF
  });
  await expect(page.locator('#globalMessage')).toHaveText('Archivo adjuntado.');
  const list = page.locator('#attachmentList');
  await expect(list).toContainText('Reporte de avance.pdf');
  await expect(page.locator('#attachmentsTitle')).toHaveText('Archivos (1)');
  await expect(page.locator('#historyList')).toContainText('adjuntó "Reporte de avance.pdf"');

  // Descargarlo devuelve exactamente los mismos bytes.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    list.getByRole('button', { name: 'Descargar Reporte de avance.pdf' }).click()
  ]);
  expect(download.suggestedFilename()).toBe('Reporte de avance.pdf');
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  expect(Buffer.concat(chunks).equals(PDF)).toBe(true);

  // Un ejecutable con extensión .pdf se rechaza por su contenido.
  await page.locator('#attachmentInput').setInputFiles({
    name: 'factura.pdf', mimeType: 'application/pdf', buffer: Buffer.from('MZ\x90\x00\x03\x00', 'latin1')
  });
  await expect(page.locator('#globalMessage')).toHaveText('El contenido del archivo no corresponde a un .pdf válido.');

  // Una extensión no permitida ni siquiera se envía.
  await page.locator('#attachmentInput').setInputFiles({
    name: 'programa.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ')
  });
  await expect(page.locator('#globalMessage')).toHaveText('Sólo se permiten archivos PDF, PNG, JPG o TXT.');
  await expect(list.locator('.attachment')).toHaveCount(1);
});

test('El líder ve el archivo y lo puede borrar', async ({ page }) => {
  page.on('dialog', (dialog) => dialog.accept());
  await login(page, LEADER);
  await openTask(page);

  await page.getByRole('button', { name: 'Borrar archivo Reporte de avance.pdf' }).click();
  await expect(page.locator('#globalMessage')).toHaveText('Archivo borrado.');
  await expect(page.locator('#emptyAttachments')).toBeVisible();
  await expect(page.locator('#historyList')).toContainText('borró el archivo "Reporte de avance.pdf"');
});
