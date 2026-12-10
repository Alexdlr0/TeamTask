
// Integración real (Express + JWT + MySQL) del avance del proyecto, la
// carga de trabajo por integrante (CU-07, CU-08) y la recomendación de
// responsables (CU-06).

const request = require('supertest');
const bcrypt = require('bcryptjs');
const db = require('../src/config/database');
const app = require('../src/server');
const {
  assertTestDatabase,
  cleanupUsersByDomain,
  dateFromToday
} = require('./helpers/testDb');

const DOMAIN = 'avance-it.teamtask.mx';
const PASSWORD = 'Contrasena-Segura-1';

const users = {
  leader: { name: 'Lider Avance', email: `lider@${DOMAIN}`, role: 'leader' },
  ana: { name: 'Ana Avance', email: `ana@${DOMAIN}`, role: 'member' },
  beto: { name: 'Beto Avance', email: `beto@${DOMAIN}`, role: 'member' },
  outsider: { name: 'Externo Avance', email: `externo@${DOMAIN}`, role: 'member' }
};

const tokens = {};
const ids = {};

function auth(role) {
  return { Authorization: `Bearer ${tokens[role]}` };
}

async function createTask(body) {
  const res = await request(app)
    .post(`/api/projects/${ids.project}/tasks`)
    .set(auth('leader'))
    .send({ description: 'Descripción', deadline: dateFromToday(10), ...body });
  expect(res.status).toBe(201);
  return res.body.task.id;
}

async function assign(taskId, memberId) {
  const res = await request(app)
    .patch(`/api/projects/${ids.project}/tasks/${taskId}/assign`)
    .set(auth('leader'))
    .send({ memberId });
  expect(res.status).toBe(200);
}

async function setStatus(taskId, status, role = 'leader') {
  const res = await request(app)
    .patch(`/api/projects/${ids.project}/tasks/${taskId}/status`)
    .set(auth(role))
    .send({ status, reason: status === 'Bloqueada' ? 'Falta información' : undefined });
  expect(res.status).toBe(200);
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
    tokens[key] = res.body.token;
  }

  await request(app).put('/api/users/me/skills').set(auth('beto')).send({ skills: ['React', 'SQL'] });

  const project = await request(app)
    .post('/api/projects')
    .set(auth('leader'))
    .send({ name: 'Proyecto de avance', start_date: dateFromToday(-10), end_date: dateFromToday(60) });
  ids.project = project.body.project.id;

  for (const key of ['ana', 'beto']) {
    const res = await request(app)
      .post(`/api/projects/${ids.project}/members`)
      .set(auth('leader'))
      .send({ email: users[key].email, availability: key === 'ana' ? 100 : 80 });
    ids[key] = res.body.member.id;
  }
});

afterAll(async () => {
  await cleanupUsersByDomain(db, DOMAIN);
  await db.end();
});

describe('Avance y carga (GET /api/projects/:id/summary)', () => {
  test('un proyecto sin tareas tiene 0% de avance', async () => {
    const res = await request(app)
      .get(`/api/projects/${ids.project}/summary`)
      .set(auth('ana'));

    expect(res.status).toBe(200);
    expect(res.body.summary).toMatchObject({ progress: 0, weightedProgress: 0 });
    expect(res.body.summary.tasks.total).toBe(0);
    expect(res.body.summary.members).toHaveLength(3);
    res.body.summary.members.forEach((m) => {
      expect(m).toMatchObject({ workload: 0, openTasks: 0, participation: 0 });
    });
  });

  test('calcula avance, vencidas, sin asignar, carga y participación', async () => {
    const t1 = await createTask({ name: 'Login', complexity: 2 });
    const t2 = await createTask({ name: 'Reportes', complexity: 3 });
    const t3 = await createTask({ name: 'API', complexity: 5 });
    const t4 = await createTask({ name: 'Diseño', complexity: 4 });
    await createTask({ name: 'Sin responsable', complexity: 6 });

    await assign(t1, ids.ana);
    await assign(t2, ids.ana);
    await assign(t3, ids.beto);
    await assign(t4, ids.beto);

    await setStatus(t1, 'En progreso', 'ana');
    await setStatus(t1, 'Completada', 'ana');
    await setStatus(t3, 'En progreso', 'beto');
    await setStatus(t3, 'Completada', 'beto');
    await setStatus(t4, 'Bloqueada', 'beto');

    // Una tarea abierta y vencida (sólo se puede crear así desde la base).
    await db.query(
      `INSERT INTO tasks (project_id, name, description, deadline, complexity, created_by)
       VALUES (?, 'Vencida', 'Se pasó la fecha', ?, 1, ?)`,
      [ids.project, dateFromToday(-3), users.leader.id]
    );

    const res = await request(app)
      .get(`/api/projects/${ids.project}/summary`)
      .set(auth('leader'));

    expect(res.status).toBe(200);
    const { summary } = res.body;

    expect(summary.tasks).toEqual({
      total: 6,
      pending: 3,
      inProgress: 0,
      blocked: 1,
      completed: 2,
      overdue: 1,
      unassigned: 2,
      totalComplexity: 21,
      completedComplexity: 7
    });
    expect(summary.progress).toBe(33); // 2 de 6 tareas
    expect(summary.weightedProgress).toBe(33); // 7 de 21 puntos

    const ana = summary.members.find((m) => m.memberId === ids.ana);
    const beto = summary.members.find((m) => m.memberId === ids.beto);

    expect(ana).toMatchObject({
      name: users.ana.name,
      availability: 100,
      openTasks: 1,
      workload: 3,
      completedTasks: 1,
      participation: 29 // 2 de 7 puntos completados
    });
    expect(beto).toMatchObject({
      availability: 80,
      openTasks: 1,
      workload: 4,
      completedTasks: 1,
      participation: 71 // 5 de 7
    });
  });

  test('alguien fuera del proyecto recibe 403 y sin token 401', async () => {
    const outsider = await request(app)
      .get(`/api/projects/${ids.project}/summary`)
      .set(auth('outsider'));
    const anonymous = await request(app).get(`/api/projects/${ids.project}/summary`);

    expect(outsider.status).toBe(403);
    expect(anonymous.status).toBe(401);
  });

  test('un id inválido responde 400 y uno inexistente 404', async () => {
    const invalid = await request(app).get('/api/projects/abc/summary').set(auth('leader'));
    const missing = await request(app).get('/api/projects/4000000000/summary').set(auth('leader'));

    expect(invalid.status).toBe(400);
    expect(missing.status).toBe(404);
  });
});

describe('Recomendación de responsables', () => {
  let taskId;

  beforeAll(async () => {
    taskId = await createTask({
      name: 'Formulario en React',
      description: 'Validar los campos y guardar en SQL',
      complexity: 3
    });
  });

  test('el líder recibe a los integrantes ordenados con el motivo', async () => {
    const res = await request(app)
      .get(`/api/projects/${ids.project}/tasks/${taskId}/recommendations`)
      .set(auth('leader'));

    expect(res.status).toBe(200);
    expect(res.body.taskId).toBe(taskId);
    expect(res.body.currentAssignee).toBeNull();

    const [first] = res.body.recommendations;
    // Beto: 80 - 4*5 + 2*25 = 110; Ana: 100 - 3*5 = 85; líder: 100.
    expect(first).toMatchObject({
      memberId: ids.beto,
      name: users.beto.name,
      matchedSkills: ['React', 'SQL'],
      score: 110
    });
    expect(first.reason).toContain('sabe React, SQL');
    expect(res.body.recommendations).toHaveLength(3);
  });

  test('la tarea evaluada no cuenta como carga de su responsable actual', async () => {
    await assign(taskId, ids.beto);

    const res = await request(app)
      .get(`/api/projects/${ids.project}/tasks/${taskId}/recommendations`)
      .set(auth('leader'));

    expect(res.body.currentAssignee).toBe(ids.beto);
    expect(res.body.recommendations[0]).toMatchObject({
      memberId: ids.beto,
      workload: 4, // sólo "Diseño"; sin contar esta tarea (3 pts)
      openTasks: 1,
      score: 110
    });

    // Ya completada, la tarea no suma carga y no se descuenta nada.
    await setStatus(taskId, 'En progreso', 'beto');
    await setStatus(taskId, 'Completada', 'beto');
    const done = await request(app)
      .get(`/api/projects/${ids.project}/tasks/${taskId}/recommendations`)
      .set(auth('leader'));
    const beto = done.body.recommendations.find((r) => r.memberId === ids.beto);
    expect(beto).toMatchObject({ workload: 4, openTasks: 1 });
  });

  test('un integrante no puede pedir recomendaciones (403)', async () => {
    const res = await request(app)
      .get(`/api/projects/${ids.project}/tasks/${taskId}/recommendations`)
      .set(auth('ana'));

    expect(res.status).toBe(403);
  });

  test('fuera del proyecto 404, tarea inexistente 404 y sin token 401', async () => {
    const outsider = await request(app)
      .get(`/api/projects/${ids.project}/tasks/${taskId}/recommendations`)
      .set(auth('outsider'));
    const missing = await request(app)
      .get(`/api/projects/${ids.project}/tasks/4000000000/recommendations`)
      .set(auth('leader'));
    const anonymous = await request(app)
      .get(`/api/projects/${ids.project}/tasks/${taskId}/recommendations`);

    expect(outsider.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(anonymous.status).toBe(401);
  });
});
