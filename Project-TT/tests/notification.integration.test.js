
// Integración real (Express + JWT + MySQL) de las notificaciones (CU-13):
// quién recibe cada aviso, marcar como leídas y recordatorios de fechas.

const request = require('supertest');
const bcrypt = require('bcryptjs');
const db = require('../src/config/database');
const app = require('../src/server');
const notificationModel = require('../src/models/notification.model');
const {
  assertTestDatabase,
  cleanupUsersByDomain,
  dateFromToday
} = require('./helpers/testDb');

const DOMAIN = 'notificaciones-it.teamtask.mx';
const PASSWORD = 'Contrasena-Segura-1';

const users = {
  leader: { name: 'Lider Avisos', email: `lider@${DOMAIN}`, role: 'leader' },
  member: { name: 'Integrante Avisos', email: `integrante@${DOMAIN}`, role: 'member' },
  other: { name: 'Otro Avisos', email: `otro@${DOMAIN}`, role: 'member' }
};

const tokens = {};
const ids = {};

function auth(role) {
  return { Authorization: `Bearer ${tokens[role]}` };
}

async function inbox(role) {
  const res = await request(app).get('/api/notifications').set(auth(role));
  expect(res.status).toBe(200);
  return res.body;
}

async function createTask(name, deadlineOffset) {
  const res = await request(app)
    .post(`/api/projects/${ids.project}/tasks`)
    .set(auth('leader'))
    .send({ name, description: 'D', complexity: 2, deadline: dateFromToday(deadlineOffset) });
  return res.body.task.id;
}

function assign(taskId, memberId) {
  return request(app)
    .patch(`/api/projects/${ids.project}/tasks/${taskId}/assign`)
    .set(auth('leader'))
    .send({ memberId });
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

  const project = await request(app)
    .post('/api/projects')
    .set(auth('leader'))
    .send({ name: 'Proyecto con avisos', start_date: dateFromToday(0), end_date: dateFromToday(30) });
  ids.project = project.body.project.id;
});

afterAll(async () => {
  await cleanupUsersByDomain(db, DOMAIN);
  await db.end();
});

describe('Quién recibe cada aviso', () => {
  test('sin notificaciones al inicio', async () => {
    const body = await inbox('member');

    expect(body).toMatchObject({ notifications: [], unread: 0, reminders: [], reminderDays: 2 });
  });

  test('al agregar a alguien a un proyecto se le avisa (y no al líder)', async () => {
    const res = await request(app)
      .post(`/api/projects/${ids.project}/members`)
      .set(auth('leader'))
      .send({ email: users.member.email });
    ids.member = res.body.member.id;

    const member = await inbox('member');
    expect(member.unread).toBe(1);
    expect(member.notifications[0]).toMatchObject({
      type: 'MEMBER',
      message: 'Lider Avisos te agregó al proyecto "Proyecto con avisos".',
      project_id: ids.project,
      project_name: 'Proyecto con avisos',
      read_at: null
    });
    expect((await inbox('leader')).unread).toBe(0);
  });

  test('al asignar una tarea se avisa al responsable', async () => {
    ids.task = await createTask('Escribir pruebas', 10);
    await assign(ids.task, ids.member);

    const [latest] = (await inbox('member')).notifications;
    expect(latest).toMatchObject({
      type: 'ASSIGNED',
      message: 'Lider Avisos te asignó la tarea "Escribir pruebas".',
      task_id: ids.task
    });
  });

  test('cuando el integrante cambia el estado se avisa al líder, no a él mismo', async () => {
    const before = (await inbox('member')).unread;

    await request(app)
      .patch(`/api/projects/${ids.project}/tasks/${ids.task}/status`)
      .set(auth('member'))
      .send({ status: 'En progreso' });

    const [latest] = (await inbox('leader')).notifications;
    expect(latest).toMatchObject({
      type: 'STATUS',
      message: 'Integrante Avisos cambió la tarea "Escribir pruebas" a "En progreso".'
    });
    expect((await inbox('member')).unread).toBe(before);
  });

  test('un comentario avisa al líder y al responsable, menos a quien comenta', async () => {
    await request(app)
      .post(`/api/projects/${ids.project}/tasks/${ids.task}/comments`)
      .set(auth('leader'))
      .send({ body: '¿Cómo vas?' });

    const [latest] = (await inbox('member')).notifications;
    expect(latest).toMatchObject({
      type: 'COMMENT',
      message: 'Lider Avisos comentó en la tarea "Escribir pruebas".'
    });
    const leaderTypes = (await inbox('leader')).notifications.map((n) => n.type);
    expect(leaderTypes).not.toContain('COMMENT');
  });

  test('quien no participa no recibe nada', async () => {
    expect((await inbox('other')).notifications).toEqual([]);
  });
});

describe('Marcar como leídas', () => {
  test('una notificación propia se marca como leída', async () => {
    const { notifications, unread } = await inbox('member');

    const res = await request(app)
      .patch(`/api/notifications/${notifications[0].id}/read`)
      .set(auth('member'));

    expect(res.status).toBe(200);
    const after = await inbox('member');
    expect(after.unread).toBe(unread - 1);
    expect(after.notifications[0].read_at).not.toBeNull();
  });

  test('la de otra persona responde 404 y no cambia', async () => {
    const { notifications } = await inbox('member');
    const unread = notifications.find((n) => n.read_at === null);

    const res = await request(app)
      .patch(`/api/notifications/${unread.id}/read`)
      .set(auth('other'));

    expect(res.status).toBe(404);
    const again = (await inbox('member')).notifications.find((n) => n.id === unread.id);
    expect(again.read_at).toBeNull();
  });

  test('id inválido 400 y sin token 401', async () => {
    const invalid = await request(app).patch('/api/notifications/abc/read').set(auth('member'));
    const anonymous = await request(app).get('/api/notifications');

    expect(invalid.status).toBe(400);
    expect(anonymous.status).toBe(401);
  });

  test('marcar todas deja el contador en cero', async () => {
    const res = await request(app).post('/api/notifications/read-all').set(auth('member'));

    expect(res.status).toBe(200);
    expect(res.body.updated).toBeGreaterThan(0);
    expect((await inbox('member')).unread).toBe(0);
  });
});

describe('Recordatorios de fechas límite', () => {
  test('incluye las tareas abiertas que vencen en 2 días o ya vencieron', async () => {
    const soon = await createTask('Vence mañana', 1);
    const later = await createTask('Vence en 10 días', 10);
    const late = await createTask('Ya vencida', 3);
    const done = await createTask('Completada pronto', 1);
    for (const taskId of [soon, later, late, done]) {
      await assign(taskId, ids.member);
    }
    // Una fecha pasada no se puede capturar por la API; se ajusta directo.
    await db.query('UPDATE tasks SET deadline = ? WHERE id = ?', [dateFromToday(-2), late]);
    for (const status of ['En progreso', 'Completada']) {
      await request(app)
        .patch(`/api/projects/${ids.project}/tasks/${done}/status`)
        .set(auth('member'))
        .send({ status });
    }

    const { reminders } = await inbox('member');

    expect(reminders.map((r) => [r.task_name, r.days_left])).toEqual([
      ['Ya vencida', -2],
      ['Vence mañana', 1]
    ]);
    expect(reminders[0]).toMatchObject({
      project_id: ids.project,
      project_name: 'Proyecto con avisos',
      deadline: dateFromToday(-2)
    });
  });

  test('en un proyecto cerrado ya no hay recordatorios', async () => {
    await request(app)
      .put(`/api/projects/${ids.project}`)
      .set(auth('leader'))
      .send({ status: 'Cancelado' });

    expect((await inbox('member')).reminders).toEqual([]);
  });
});

describe('Modelo', () => {
  test('recorta los mensajes de más de 255 caracteres sin partir emojis', async () => {
    const long = '🚀'.repeat(300);
    await notificationModel.create({ userId: users.other.id, type: 'TEST', message: long });

    const [latest] = (await inbox('other')).notifications;
    expect(Array.from(latest.message)).toHaveLength(255);
    expect(latest.message.endsWith('🚀…')).toBe(true);
  });
});
