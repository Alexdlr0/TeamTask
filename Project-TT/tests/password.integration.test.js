
// Integración real (Express + JWT + MySQL): cambiar la contraseña propia.

const request = require('supertest');
const bcrypt = require('bcryptjs');
const db = require('../src/config/database');
const app = require('../src/server');
const { assertTestDatabase, cleanupUsersByDomain } = require('./helpers/testDb');

const DOMAIN = 'contrasena-it.teamtask.mx';
const ORIGINAL = 'Contrasena-Original-1';

const users = {
  ana: { name: 'Ana Contrasena', email: `ana@${DOMAIN}` },
  beto: { name: 'Beto Contrasena', email: `beto@${DOMAIN}` },
  carla: { name: 'Carla Contrasena', email: `carla@${DOMAIN}` }
};

const tokens = {};

function login(email, password) {
  return request(app).post('/api/users/login').send({ email, password });
}

function change(key, body) {
  return request(app)
    .put('/api/users/me/password')
    .set({ Authorization: `Bearer ${tokens[key]}` })
    .send(body);
}

beforeAll(async () => {
  assertTestDatabase();
  await cleanupUsersByDomain(db, DOMAIN);

  const passwordHash = await bcrypt.hash(ORIGINAL, 4);

  for (const [key, user] of Object.entries(users)) {
    await db.query(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      [user.name, user.email, passwordHash, 'member']
    );
    tokens[key] = (await login(user.email, ORIGINAL)).body.token;
  }
});

afterAll(async () => {
  await cleanupUsersByDomain(db, DOMAIN);
  await db.end();
});

describe('Cambiar mi contraseña', () => {
  test('cambia la contraseña: la anterior deja de servir y la nueva sí', async () => {
    const res = await change('ana', { currentPassword: ORIGINAL, newPassword: 'Nueva-Segura-2026' });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Contraseña actualizada.');
    expect((await login(users.ana.email, ORIGINAL)).status).toBe(401);
    expect((await login(users.ana.email, 'Nueva-Segura-2026')).status).toBe(200);

    const [rows] = await db.query('SELECT password_hash FROM users WHERE email = ?', [users.ana.email]);
    expect(rows[0].password_hash).toMatch(/^\$2[aby]\$12\$/);
  });

  test('sólo cambia la del usuario de la sesión', async () => {
    expect((await login(users.beto.email, ORIGINAL)).status).toBe(200);
  });

  test.each([
    ['sin datos', {}, 'Escribe tu contraseña actual'],
    ['actual vacía', { currentPassword: '', newPassword: 'Otra-Segura-1' }, 'Escribe tu contraseña actual'],
    ['nueva que no es texto', { currentPassword: ORIGINAL, newPassword: 12345678 }, 'Escribe tu contraseña actual'],
    ['nueva muy corta', { currentPassword: ORIGINAL, newPassword: 'Corta1' }, 'al menos 8'],
    ['nueva de más de 72 bytes', { currentPassword: ORIGINAL, newPassword: 'ñ'.repeat(37) }, '72 bytes'],
    ['nueva igual a la actual', { currentPassword: ORIGINAL, newPassword: ORIGINAL }, 'distinta de la actual'],
    ['nueva igual al correo', { currentPassword: ORIGINAL, newPassword: ` BETO@${DOMAIN.toUpperCase()} ` }, 'tu correo']
  ])('rechaza: %s (400)', async (_caso, body, message) => {
    const res = await change('beto', body);

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain(message);
  });

  test('con la contraseña actual incorrecta responde 400 y la sesión sigue válida', async () => {
    const res = await change('beto', { currentPassword: 'No-Es-La-Mia-1', newPassword: 'Otra-Segura-1' });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('La contraseña actual no es correcta.');

    const me = await request(app).get('/api/users/me').set({ Authorization: `Bearer ${tokens.beto}` });
    expect(me.status).toBe(200);
    expect((await login(users.beto.email, ORIGINAL)).status).toBe(200);
  });

  test('sin token responde 401', async () => {
    const res = await request(app)
      .put('/api/users/me/password')
      .send({ currentPassword: ORIGINAL, newPassword: 'Otra-Segura-1' });

    expect(res.status).toBe(401);
  });

  test('tras 5 intentos fallidos bloquea a ese usuario (429), no a los demás', async () => {
    for (let i = 0; i < 5; i += 1) {
      const res = await change('carla', { currentPassword: `Incorrecta-${i}x`, newPassword: 'Otra-Segura-1' });
      expect(res.status).toBe(400);
    }

    const blocked = await change('carla', { currentPassword: ORIGINAL, newPassword: 'Otra-Segura-1' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toContain('Demasiados intentos');

    const other = await change('beto', { currentPassword: ORIGINAL, newPassword: 'Beto-Nueva-2026' });
    expect(other.status).toBe(200);
  });
});
