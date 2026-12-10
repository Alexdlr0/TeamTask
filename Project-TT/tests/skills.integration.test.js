
// Integración real (Express + JWT + MySQL) de habilidades y disponibilidad
// (CU-04): cada usuario registra sus habilidades y la disponibilidad de un
// integrante la cambia el líder o el propio integrante.

const request = require('supertest');
const bcrypt = require('bcryptjs');
const db = require('../src/config/database');
const app = require('../src/server');
const {
  assertTestDatabase,
  cleanupUsersByDomain,
  dateFromToday
} = require('./helpers/testDb');

const DOMAIN = 'habilidades-it.teamtask.mx';
const PASSWORD = 'Contrasena-Segura-1';

const users = {
  leader: { name: 'Lider Habilidades', email: `lider@${DOMAIN}`, role: 'leader' },
  member: { name: 'Integrante Habilidades', email: `integrante@${DOMAIN}`, role: 'member' },
  helper: { name: 'Apoyo Habilidades', email: `apoyo@${DOMAIN}`, role: 'member' },
  outsider: { name: 'Externo Habilidades', email: `externo@${DOMAIN}`, role: 'member' }
};

const tokens = {};
const ids = {};

function auth(role) {
  return { Authorization: `Bearer ${tokens[role]}` };
}

beforeAll(async () => {
  assertTestDatabase();
  await cleanupUsersByDomain(db, DOMAIN);

  const passwordHash = await bcrypt.hash(PASSWORD, 4);

  for (const [key, user] of Object.entries(users)) {
    const [result] = await db.query(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      [user.name, user.email, passwordHash, user.role]
    );
    user.id = result.insertId;

    const res = await request(app)
      .post('/api/users/login')
      .send({ email: user.email, password: PASSWORD });
    expect(res.status).toBe(200);
    tokens[key] = res.body.token;
  }

  const project = await request(app)
    .post('/api/projects')
    .set(auth('leader'))
    .send({ name: 'Proyecto de habilidades', start_date: dateFromToday(0), end_date: dateFromToday(30) });
  expect(project.status).toBe(201);
  ids.project = project.body.project.id;

  const other = await request(app)
    .post('/api/projects')
    .set(auth('leader'))
    .send({ name: 'Otro proyecto', start_date: dateFromToday(0), end_date: dateFromToday(30) });
  ids.otherProject = other.body.project.id;

  for (const key of ['member', 'helper']) {
    const res = await request(app)
      .post(`/api/projects/${ids.project}/members`)
      .set(auth('leader'))
      .send({ email: users[key].email, availability: 100 });
    expect(res.status).toBe(201);
    ids[key] = res.body.member.id;
  }
});

afterAll(async () => {
  await cleanupUsersByDomain(db, DOMAIN);
  await db.end();
});

describe('Habilidades propias (/api/users/me/skills)', () => {
  test('un usuario nuevo no tiene habilidades', async () => {
    const res = await request(app).get('/api/users/me/skills').set(auth('member'));

    expect(res.status).toBe(200);
    expect(res.body.skills).toEqual([]);
  });

  test('guarda la lista limpia: sin espacios sobrantes ni repetidas', async () => {
    const res = await request(app)
      .put('/api/users/me/skills')
      .set(auth('member'))
      .send({ skills: ['  React ', 'Node.js', 'react', 'C#', 'Diseño   UI/UX', 'C++'] });

    expect(res.status).toBe(200);
    expect(res.body.skills).toEqual(['C#', 'C++', 'Diseño UI/UX', 'Node.js', 'React']);

    const again = await request(app).get('/api/users/me/skills').set(auth('member'));
    expect(again.body.skills).toEqual(res.body.skills);
  });

  test('cada usuario ve sólo las suyas', async () => {
    const res = await request(app).get('/api/users/me/skills').set(auth('helper'));

    expect(res.body.skills).toEqual([]);
  });

  test('las habilidades aparecen junto a cada integrante del proyecto', async () => {
    const res = await request(app)
      .get(`/api/projects/${ids.project}`)
      .set(auth('leader'));

    const member = res.body.members.find((m) => m.id === ids.member);
    const helper = res.body.members.find((m) => m.id === ids.helper);
    expect(member.skills).toContain('React');
    expect(helper.skills).toEqual([]);
  });

  test('una lista vacía borra las habilidades', async () => {
    await request(app)
      .put('/api/users/me/skills')
      .set(auth('helper'))
      .send({ skills: ['SQL'] });

    const res = await request(app)
      .put('/api/users/me/skills')
      .set(auth('helper'))
      .send({ skills: [] });

    expect(res.status).toBe(200);
    expect(res.body.skills).toEqual([]);
  });

  test.each([
    ['sin lista', {}],
    ['lista como texto', { skills: 'React' }],
    ['elemento que no es texto', { skills: [42] }],
    ['muy corta', { skills: ['a'] }],
    ['muy larga', { skills: ['x'.repeat(51)] }],
    ['caracteres no permitidos', { skills: ['<script>alert(1)</script>'] }],
    ['más de 15', { skills: Array.from({ length: 16 }, (_, i) => `Habilidad ${i}`) }]
  ])('datos inválidos (%s) responden 400 sin cambiar nada', async (_caso, body) => {
    const res = await request(app)
      .put('/api/users/me/skills')
      .set(auth('member'))
      .send(body);

    expect(res.status).toBe(400);
    expect(Array.isArray(res.body.errors)).toBe(true);

    const current = await request(app).get('/api/users/me/skills').set(auth('member'));
    expect(current.body.skills).toHaveLength(5);
  });

  test('sin token responde 401', async () => {
    const read = await request(app).get('/api/users/me/skills');
    const write = await request(app).put('/api/users/me/skills').send({ skills: [] });

    expect(read.status).toBe(401);
    expect(write.status).toBe(401);
  });
});

describe('Disponibilidad de integrantes (PATCH /members/:memberId)', () => {
  const url = (memberId, projectId = ids.project) =>
    `/api/projects/${projectId}/members/${memberId}`;

  test('el líder cambia la disponibilidad y queda en el historial', async () => {
    const res = await request(app)
      .patch(url(ids.member))
      .set(auth('leader'))
      .send({ availability: 60 });

    expect(res.status).toBe(200);
    expect(res.body.member.availability).toBe(60);

    const history = await request(app)
      .get(`/api/projects/${ids.project}/history`)
      .set(auth('leader'));
    const entry = history.body.history.find((h) => h.action === 'UPDATE_AVAILABILITY');
    expect(entry.details).toMatchObject({ memberId: ids.member, from: 100, to: 60 });
  });

  test('el mismo valor no registra cambios', async () => {
    const res = await request(app)
      .patch(url(ids.member))
      .set(auth('leader'))
      .send({ availability: 60 });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/no tuvo cambios/);
  });

  test('un integrante cambia la suya pero no la de otro', async () => {
    const own = await request(app)
      .patch(url(ids.member))
      .set(auth('member'))
      .send({ availability: '75' });
    const other = await request(app)
      .patch(url(ids.helper))
      .set(auth('member'))
      .send({ availability: 10 });

    expect(own.status).toBe(200);
    expect(own.body.member.availability).toBe(75);
    expect(other.status).toBe(403);
  });

  test('alguien fuera del proyecto recibe 403 y sin token 401', async () => {
    const outsider = await request(app)
      .patch(url(ids.member))
      .set(auth('outsider'))
      .send({ availability: 10 });
    const anonymous = await request(app)
      .patch(url(ids.member))
      .send({ availability: 10 });

    expect(outsider.status).toBe(403);
    expect(anonymous.status).toBe(401);
  });

  test.each([
    ['sin valor', {}],
    ['texto', { availability: 'mucha' }],
    ['mayor que 100', { availability: 101 }],
    ['negativa', { availability: -1 }],
    ['booleano', { availability: true }],
    ['nula', { availability: null }],
    ['vacía', { availability: '' }]
  ])('disponibilidad inválida (%s) responde 400', async (_caso, body) => {
    const res = await request(app)
      .patch(url(ids.member))
      .set(auth('leader'))
      .send(body);

    expect(res.status).toBe(400);
  });

  test('ids inválidos 400; integrante de otro proyecto o inexistente 404', async () => {
    const badMember = await request(app).patch(url('x')).set(auth('leader')).send({ availability: 5 });
    const badProject = await request(app).patch(url(ids.member, 'x')).set(auth('leader')).send({ availability: 5 });
    const foreign = await request(app)
      .patch(url(ids.member, ids.otherProject))
      .set(auth('leader'))
      .send({ availability: 5 });
    const missing = await request(app).patch(url(4000000000)).set(auth('leader')).send({ availability: 5 });

    expect(badMember.status).toBe(400);
    expect(badProject.status).toBe(400);
    expect(foreign.status).toBe(404);
    expect(missing.status).toBe(404);
  });
});
