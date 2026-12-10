// La app en un celular (375 px de ancho): sin desplazamiento lateral,
// encabezado completo y tareas en formato de tarjeta. También revisa el
// favicon y la vista previa al compartir (Open Graph).
// Requiere los usuarios creados con `npm run seed:e2e`.

const { test, expect } = require('@playwright/test');

const PASSWORD = process.env.E2E_PASSWORD || 'E2e-Contrasena-1';
const LEADER = 'lider@e2e.teamtask.mx';

test.use({ viewport: { width: 375, height: 740 } });

async function expectNoHorizontalScroll(page) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(375);
}

test('La página principal y el login caben en un celular', async ({ page }) => {
  await page.goto('/');
  await expectNoHorizontalScroll(page);
  await page.goto('/login.html');
  await expectNoHorizontalScroll(page);
});

test('El panel cabe en un celular y abrir un proyecto lleva a su detalle', async ({ page }) => {
  await page.goto('/login.html');
  await page.locator('#email').fill(LEADER);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#submitBtn').click();
  await expect(page).toHaveURL(/\/app\.html$/);

  await expect(page.locator('#logoutBtn')).toBeInViewport();
  await expect(page.locator('#notifBtn')).toBeInViewport();
  await expectNoHorizontalScroll(page);

  // Proyecto con tareas, creado por las pruebas anteriores.
  await page.locator('.project-item', { hasText: 'Proyecto E2E' }).first().click();
  await expect(page.locator('#projectDetail')).toBeInViewport();
  await expectNoHorizontalScroll(page);

  // Tareas como tarjetas: sin encabezado de tabla y con etiquetas.
  await expect(page.locator('table.tasks thead')).toBeHidden();
  await expect(page.locator('#taskRows td[data-label="Prioridad"]').first()).toBeVisible();
});

test('Favicon y vista previa al compartir', async ({ page, request }) => {
  await page.goto('/');

  const icon = await page.locator('link[rel="icon"]').getAttribute('href');
  expect((await request.get('/' + icon)).ok()).toBe(true);

  const image = await page.locator('meta[property="og:image"]').getAttribute('content');
  expect(image).toMatch(/^https:\/\/.+\/assets\/og-image\.png$/);
  expect((await request.get(new URL(image).pathname)).ok()).toBe(true);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /TeamTask/);

  await page.goto('/app.html');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
});
