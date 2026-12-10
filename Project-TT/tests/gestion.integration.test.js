
// Integración real (Express + JWT + MySQL) de la gestión de tareas e
// integrantes: editar y borrar tareas, y quitar integrantes de un proyecto.

const request = require('supertest');
const bcrypt = require('bcryptjs');
const db = require('../src/config/database');
const app = require('../src/server');
const {
  assertTestDatabase,
  cleanupUsersByDomain,
  dateFromToday
} = require('./helpers/testDb');

const DOMAIN = 'gestion-it.teamtask.mx';
const PASSWORD = 'Contrasena-Segura-1';

const users = {
  leader: { name: 'Lider Gestion', email: `lider@${DOMAIN}`, role: 'leader' },
  member: { name: 'Integrante Gestion', email: `integrante@${DOMAIN}`, role: 'member' },
  helper: { name: 'Apoyo Gestion', email: `apoyo@${DOMAIN}`, role: 'member' },
  outsider: { name: 'Externo Gestion', email: `externo@${DOMAIN}`, role: 'member' }
};

const tokens = {};
const ids = {};

function auth(role) {
  return { Authorization: `Bearer ${tokens[role]}` };
}

function tasksUrl(projectId = ids.project) {
  return `/api/projects/${projectId}/tasks`;
}

async function createTask(projectId, body) {
  const res = await request(app)
    .post(tasksUrl(projectId))
    .set(auth('leader'))
    .send({
      name: 'Tarea base',
      description: 'Descripción base',
      priority: 'Media',
      complexity: 3,
      deadline: dateFromToday(10),
      ...body
    });

  expect(res.status).toBe(201);
  return res.body.task;
}

async function history(projectId = ids.project) {
  const res = await request(app)
    .get(`/api/projects/${projectId}/history`)
    .set(auth('leader'));

  expect(res.status).toBe(200);
  return res.body.history;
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
    .send({
      name: 'Proyecto de gestión',
      start_date: dateFromToday(-5),
      end_date: dateFromToday(60)
    });
  expect(project.status).toBe(201);
  ids.project = project.body.project.id;

  const other = await request(app)
    .post('/api/projects')
    .set(auth('leader'))
    .send({ name: 'Otro proyecto', start_date: dateFromToday(0), end_date: dateFromToday(30) });
  expect(other.status).toBe(201);
  ids.otherProject = other.body.project.id;

  for (const key of ['member', 'helper']) {
    const res = await request(app)
      .post(`/api/projects/${ids.project}/members`)
      .set(auth('leader'))
      .send({ email: users[key].email, availability: 80 });
    expect(res.status).toBe(201);
    ids[key] = res.body.member.id;
  }

  const detail = await request(app)
    .get(`/api/projects/${ids.project}`)
    .set(auth('leader'));
  ids.leaderMember = detail.body.members.find(
    (m) => m.user_id === users.leader.id
  ).id;
});

afterAll(async () => {
  await cleanupUsersByDomain(db, DOMAIN);
  await db.end();
});

describe('Editar tareas (PUT)', () => {
  let task;

  beforeAll(async () => {
    task = await createTask(ids.project, { name: 'Diseñar pantalla' });
  });

  test('el líder edita sólo los campos enviados y queda en el historial', async () => {
    const res = await request(app)
      .put(`${tasksUrl()}/${task.id}`)
      .set(auth('leader'))
      .send({ name: '  Diseñar pantalla de inicio  ', priority: 'Alta', complexity: 5 });

    expect(res.status).toBe(200);
    expect(res.body.task).toMatchObject({
      name: 'Diseñar pantalla de inicio',
      priority: 'Alta',
      complexity: 5,
      description: task.description,
      deadline: task.deadline
    });

    const entry = (await history()).find(
      (h) => h.action === 'UPDATE' && h.entity_type === 'Task' && h.entity_id === task.id
    );
    expect(entry.details.changes).toEqual({
      name: 'Diseñar pantalla de inicio',
      priority: 'Alta',
      complexity: 5
    });
  });

  test('enviar los mismos valores no registra cambios', async () => {
    const before = (await history()).length;
    const res = await request(app)
      .put(`${tasksUrl()}/${task.id}`)
      .set(auth('leader'))
      .send({ priority: 'Alta' });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/no tuvo cambios/);
    expect((await history()).length).toBe(before);
  });

  test.each([
    ['sin campos', {}],
    ['nombre vacío', { name: '   ' }],
    ['complejidad fuera de rango', { complexity: 11 }],
    ['complejidad como texto', { complexity: '4' }],
    ['prioridad desconocida', { priority: 'Urgente' }],
    ['fecha inválida', { deadline: '2026-02-30' }],
    ['fecha en el pasado', { deadline: dateFromToday(-1) }],
    ['fecha fuera del proyecto', { deadline: dateFromToday(90) }]
  ])('datos inválidos (%s) responden 400', async (_caso, body) => {
    const res = await request(app)
      .put(`${tasksUrl()}/${task.id}`)
      .set(auth('leader'))
      .send(body);

    expect(res.status).toBe(400);
    expect(Array.isArray(res.body.errors)).toBe(true);
  });

  test('una tarea vencida se puede editar sin cambiarle la fecha', async () => {
    const [result] = await db.query(
      `INSERT INTO tasks (project_id, name, description, deadline, created_by)
       VALUES (?, 'Tarea vencida', 'Se pasó la fecha', ?, ?)`,
      [ids.project, dateFromToday(-2), users.leader.id]
    );

    const res = await request(app)
      .put(`${tasksUrl()}/${result.insertId}`)
      .set(auth('leader'))
      .send({ description: 'Se pasó la fecha; se reprograma después' });

    expect(res.status).toBe(200);
    expect(res.body.task.deadline).toBe(dateFromToday(-2));
  });

  test('un integrante no puede editar (403)', async () => {
    const res = await request(app)
      .put(`${tasksUrl()}/${task.id}`)
      .set(auth('member'))
      .send({ name: 'Cambio no autorizado' });

    expect(res.status).toBe(403);
  });

  test('alguien fuera del proyecto recibe 404 y sin token 401', async () => {
    const outsider = await request(app)
      .put(`${tasksUrl()}/${task.id}`)
      .set(auth('outsider'))
      .send({ name: 'X' });
    const anonymous = await request(app)
      .put(`${tasksUrl()}/${task.id}`)
      .send({ name: 'X' });

    expect(outsider.status).toBe(404);
    expect(anonymous.status).toBe(401);
  });

  test('una tarea de otro proyecto o un id inválido no se editan', async () => {
    const foreign = await request(app)
      .put(`${tasksUrl(ids.otherProject)}/${task.id}`)
      .set(auth('leader'))
      .send({ name: 'X' });
    const invalid = await request(app)
      .put(`${tasksUrl()}/abc`)
      .set(auth('leader'))
      .send({ name: 'X' });

    expect(foreign.status).toBe(404);
    expect(invalid.status).toBe(400);
  });

  test('no se editan tareas de un proyecto cerrado (409)', async () => {
    const closed = await request(app)
      .post('/api/projects')
      .set(auth('leader'))
      .send({ name: 'Proyecto que se cancela', start_date: dateFromToday(0), end_date: dateFromToday(20) });
    const closedTask = await createTask(closed.body.project.id, { deadline: dateFromToday(5) });

    const cancel = await request(app)
      .put(`/api/projects/${closed.body.project.id}`)
      .set(auth('leader'))
      .send({ status: 'Cancelado' });
    expect(cancel.status).toBe(200);

    const res = await request(app)
      .put(`${tasksUrl(closed.body.project.id)}/${closedTask.id}`)
      .set(auth('leader'))
      .send({ name: 'Ya no se puede' });

    expect(res.status).toBe(409);
  });
});

describe('Borrar tareas (DELETE)', () => {
  let task;

  beforeAll(async () => {
    task = await createTask(ids.project, { name: 'Tarea que sobra' });
  });

  test('un integrante no puede borrar (403)', async () => {
    const res = await request(app)
      .delete(`${tasksUrl()}/${task.id}`)
      .set(auth('member'));

    expect(res.status).toBe(403);
  });

  test('el líder la borra y queda registrado en el historial del proyecto', async () => {
    const res = await request(app)
      .delete(`${tasksUrl()}/${task.id}`)
      .set(auth('leader'));

    expect(res.status).toBe(200);

    const gone = await request(app)
      .get(`${tasksUrl()}/${task.id}`)
      .set(auth('leader'));
    expect(gone.status).toBe(404);

    const entry = (await history()).find((h) => h.action === 'DELETE_TASK');
    expect(entry.details).toEqual({ taskId: task.id, name: 'Tarea que sobra' });
    expect(entry.user_name).toBe(users.leader.name);
  });

  test('borrarla otra vez responde 404', async () => {
    const res = await request(app)
      .delete(`${tasksUrl()}/${task.id}`)
      .set(auth('leader'));

    expect(res.status).toBe(404);
  });
});

describe('Quitar integrantes (DELETE /members/:memberId)', () => {
  const url = (memberId, projectId = ids.project) =>
    `/api/projects/${projectId}/members/${memberId}`;

  test('sólo el líder puede quitar integrantes', async () => {
    const member = await request(app).delete(url(ids.helper)).set(auth('member'));
    const outsider = await request(app).delete(url(ids.helper)).set(auth('outsider'));
    const anonymous = await request(app).delete(url(ids.helper));

    expect(member.status).toBe(403);
    expect(outsider.status).toBe(403);
    expect(anonymous.status).toBe(401);
  });

  test('id inválido 400; inexistente o de otro proyecto 404', async () => {
    const invalid = await request(app).delete(url('x')).set(auth('leader'));
    const missing = await request(app).delete(url(4000000000)).set(auth('leader'));
    const foreign = await request(app)
      .delete(url(ids.helper, ids.otherProject))
      .set(auth('leader'));

    expect(invalid.status).toBe(400);
    expect(missing.status).toBe(404);
    expect(foreign.status).toBe(404);
  });

  test('no se puede quitar al líder del proyecto (409)', async () => {
    const res = await request(app)
      .delete(url(ids.leaderMember))
      .set(auth('leader'));

    expect(res.status).toBe(409);
  });

  test('al quitar a un integrante sus tareas abiertas quedan sin asignar', async () => {
    const open = await createTask(ids.project, { name: 'Tarea del apoyo' });
    const assign = await request(app)
      .patch(`${tasksUrl()}/${open.id}/assign`)
      .set(auth('leader'))
      .send({ memberId: ids.helper });
    expect(assign.status).toBe(200);

    const res = await request(app).delete(url(ids.helper)).set(auth('leader'));

    expect(res.status).toBe(200);
    expect(res.body.unassignedTasks).toBe(1);

    const task = await request(app)
      .get(`${tasksUrl()}/${open.id}`)
      .set(auth('leader'));
    expect(task.body.task.assigned_to).toBeNull();

    const detail = await request(app)
      .get(`/api/projects/${ids.project}`)
      .set(auth('leader'));
    expect(detail.body.members.map((m) => m.id)).not.toContain(ids.helper);

    const entry = (await history()).find((h) => h.action === 'REMOVE_MEMBER');
    expect(entry.details).toMatchObject({
      memberId: ids.helper,
      name: users.helper.name,
      unassignedTasks: 1
    });
  });

  test('el integrante quitado ya no ve el proyecto', async () => {
    const res = await request(app)
      .get(`/api/projects/${ids.project}`)
      .set(auth('helper'));

    expect(res.status).toBe(403);
  });
});
