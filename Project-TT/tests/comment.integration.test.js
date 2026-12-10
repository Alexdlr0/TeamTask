
// Integración real (Express + JWT + MySQL) de los comentarios en tareas
// (CU-14): quién puede leer, publicar y borrar.

const request = require('supertest');
const bcrypt = require('bcryptjs');
const db = require('../src/config/database');
const app = require('../src/server');
const {
  assertTestDatabase,
  cleanupUsersByDomain,
  dateFromToday
} = require('./helpers/testDb');

const DOMAIN = 'comentarios-it.teamtask.mx';
const PASSWORD = 'Contrasena-Segura-1';

const users = {
  leader: { name: 'Lider Comentarios', email: `lider@${DOMAIN}`, role: 'leader' },
  member: { name: 'Integrante Comentarios', email: `integrante@${DOMAIN}`, role: 'member' },
  helper: { name: 'Apoyo Comentarios', email: `apoyo@${DOMAIN}`, role: 'member' },
  outsider: { name: 'Externo Comentarios', email: `externo@${DOMAIN}`, role: 'member' }
};

const tokens = {};
const ids = {};

function auth(role) {
  return { Authorization: `Bearer ${tokens[role]}` };
}

const commentsUrl = (taskId = ids.task, projectId = ids.project) =>
  `/api/projects/${projectId}/tasks/${taskId}/comments`;

async function post(role, body, taskId) {
  return request(app).post(commentsUrl(taskId)).set(auth(role)).send({ body });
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
    .send({ name: 'Proyecto de comentarios', start_date: dateFromToday(0), end_date: dateFromToday(30) });
  ids.project = project.body.project.id;

  for (const key of ['member', 'helper']) {
    await request(app)
      .post(`/api/projects/${ids.project}/members`)
      .set(auth('leader'))
      .send({ email: users[key].email });
  }

  const task = await request(app)
    .post(`/api/projects/${ids.project}/tasks`)
    .set(auth('leader'))
    .send({ name: 'Tarea comentada', description: 'Con comentarios', complexity: 2, deadline: dateFromToday(5) });
  ids.task = task.body.task.id;

  const other = await request(app)
    .post('/api/projects')
    .set(auth('leader'))
    .send({ name: 'Otro proyecto', start_date: dateFromToday(0), end_date: dateFromToday(30) });
  ids.otherProject = other.body.project.id;
});

afterAll(async () => {
  await cleanupUsersByDomain(db, DOMAIN);
  await db.end();
});

describe('Publicar y leer comentarios', () => {
  test('una tarea nueva no tiene comentarios', async () => {
    const res = await request(app).get(commentsUrl()).set(auth('member'));

    expect(res.status).toBe(200);
    expect(res.body.comments).toEqual([]);
  });

  test('un integrante comenta; el texto se limpia y conserva saltos de línea', async () => {
    const res = await post('member', '  Ya empecé.\r\nMañana subo avances.  ');

    expect(res.status).toBe(201);
    expect(res.body.comment).toMatchObject({
      task_id: ids.task,
      user_id: users.member.id,
      user_name: users.member.name,
      body: 'Ya empecé.\nMañana subo avances.'
    });
    ids.memberComment = res.body.comment.id;
  });

  test('el texto con HTML se guarda tal cual (el frontend lo muestra como texto)', async () => {
    const res = await post('helper', '<img src=x onerror=alert(1)>');

    expect(res.status).toBe(201);
    expect(res.body.comment.body).toBe('<img src=x onerror=alert(1)>');
    ids.helperComment = res.body.comment.id;
  });

  test('todos los participantes ven los comentarios en orden', async () => {
    const res = await request(app).get(commentsUrl()).set(auth('leader'));

    expect(res.status).toBe(200);
    expect(res.body.comments.map((c) => c.id)).toEqual([ids.memberComment, ids.helperComment]);
  });

  test('el comentario queda en el historial del proyecto', async () => {
    const res = await request(app)
      .get(`/api/projects/${ids.project}/history`)
      .set(auth('leader'));

    const entry = res.body.history.find(
      (h) => h.action === 'COMMENT' && h.details.commentId === ids.memberComment
    );
    expect(entry.user_name).toBe(users.member.name);
    expect(entry.task_name).toBe('Tarea comentada');
  });

  test.each([
    ['sin texto', undefined],
    ['texto que no es cadena', 123],
    ['sólo espacios', '   \n  '],
    ['más de 1000 caracteres', 'x'.repeat(1001)]
  ])('comentario inválido (%s) responde 400', async (_caso, body) => {
    const res = await post('member', body);

    expect(res.status).toBe(400);
    expect(Array.isArray(res.body.errors)).toBe(true);
  });

  test('exactamente 1000 caracteres sí se acepta', async () => {
    const res = await post('leader', 'y'.repeat(1000));

    expect(res.status).toBe(201);
    ids.leaderComment = res.body.comment.id;
  });

  test('fuera del proyecto 404, sin token 401 y tarea de otro proyecto 404', async () => {
    const outsiderRead = await request(app).get(commentsUrl()).set(auth('outsider'));
    const outsiderWrite = await post('outsider', 'Hola');
    const anonymous = await request(app).get(commentsUrl());
    const foreign = await request(app)
      .get(commentsUrl(ids.task, ids.otherProject))
      .set(auth('leader'));

    expect(outsiderRead.status).toBe(404);
    expect(outsiderWrite.status).toBe(404);
    expect(anonymous.status).toBe(401);
    expect(foreign.status).toBe(404);
  });
});

describe('Borrar comentarios', () => {
  test('un integrante no puede borrar el comentario de otro (403)', async () => {
    const res = await request(app)
      .delete(`${commentsUrl()}/${ids.helperComment}`)
      .set(auth('member'));

    expect(res.status).toBe(403);
  });

  test('el autor borra el suyo', async () => {
    const res = await request(app)
      .delete(`${commentsUrl()}/${ids.memberComment}`)
      .set(auth('member'));

    expect(res.status).toBe(200);

    const history = await request(app)
      .get(`/api/projects/${ids.project}/history`)
      .set(auth('leader'));
    expect(history.body.history.find((h) => h.action === 'DELETE_COMMENT').details)
      .toEqual({ commentId: ids.memberComment, author: users.member.name });
  });

  test('el líder borra el de cualquiera', async () => {
    const res = await request(app)
      .delete(`${commentsUrl()}/${ids.helperComment}`)
      .set(auth('leader'));

    expect(res.status).toBe(200);

    const list = await request(app).get(commentsUrl()).set(auth('leader'));
    expect(list.body.comments.map((c) => c.id)).toEqual([ids.leaderComment]);
  });

  test('id inválido 400; inexistente o ya borrado 404', async () => {
    const invalid = await request(app).delete(`${commentsUrl()}/abc`).set(auth('leader'));
    const gone = await request(app)
      .delete(`${commentsUrl()}/${ids.memberComment}`)
      .set(auth('leader'));

    expect(invalid.status).toBe(400);
    expect(gone.status).toBe(404);
  });

  test('al borrar la tarea se borran sus comentarios', async () => {
    const res = await request(app)
      .delete(`/api/projects/${ids.project}/tasks/${ids.task}`)
      .set(auth('leader'));
    expect(res.status).toBe(200);

    const [rows] = await db.query('SELECT COUNT(*) AS total FROM task_comments WHERE task_id = ?', [ids.task]);
    expect(rows[0].total).toBe(0);
  });
});

describe('Proyecto cerrado', () => {
  test('se pueden leer los comentarios pero no publicar nuevos (409)', async () => {
    const task = await request(app)
      .post(`/api/projects/${ids.project}/tasks`)
      .set(auth('leader'))
      .send({ name: 'Antes de cerrar', description: 'D', complexity: 1, deadline: dateFromToday(5) });
    await post('member', 'Último comentario', task.body.task.id);

    await request(app)
      .put(`/api/projects/${ids.project}`)
      .set(auth('leader'))
      .send({ status: 'Completado' });

    const read = await request(app).get(commentsUrl(task.body.task.id)).set(auth('member'));
    const write = await post('member', 'Ya no', task.body.task.id);

    expect(read.status).toBe(200);
    expect(read.body.comments).toHaveLength(1);
    expect(write.status).toBe(409);
  });
});
