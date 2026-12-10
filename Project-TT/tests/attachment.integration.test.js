
// Integración real (Express + JWT + MySQL) de los archivos adjuntos
// (CU-15): subir, listar, descargar y borrar, con sus permisos y límites.

const request = require('supertest');
const bcrypt = require('bcryptjs');
const db = require('../src/config/database');
const app = require('../src/server');
const {
  assertTestDatabase,
  cleanupUsersByDomain,
  dateFromToday
} = require('./helpers/testDb');

const DOMAIN = 'adjuntos-it.teamtask.mx';
const PASSWORD = 'Contrasena-Segura-1';

const PDF = Buffer.from('%PDF-1.7\nContenido de prueba\n%%EOF');
const EXE = Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'latin1');

const users = {
  leader: { name: 'Lider Adjuntos', email: `lider@${DOMAIN}`, role: 'leader' },
  member: { name: 'Integrante Adjuntos', email: `integrante@${DOMAIN}`, role: 'member' },
  helper: { name: 'Apoyo Adjuntos', email: `apoyo@${DOMAIN}`, role: 'member' },
  outsider: { name: 'Externo Adjuntos', email: `externo@${DOMAIN}`, role: 'member' }
};

const tokens = {};
const ids = {};

function auth(role) {
  return { Authorization: `Bearer ${tokens[role]}` };
}

const url = (taskId = ids.task) =>
  `/api/projects/${ids.project}/tasks/${taskId}/attachments`;

function upload(role, name, data, taskId) {
  const req = request(app)
    .post(url(taskId))
    .set(auth(role))
    .set('Content-Type', 'application/octet-stream');

  if (name !== undefined) req.set('X-File-Name', encodeURIComponent(name));
  return req.send(data);
}

// Supertest guarda las respuestas binarias como Buffer con este parser.
function download(role, attachmentId) {
  return request(app)
    .get(`${url()}/${attachmentId}`)
    .set(auth(role))
    .buffer(true)
    .parse((res, done) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    });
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
    .send({ name: 'Proyecto con archivos', start_date: dateFromToday(0), end_date: dateFromToday(30) });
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
    .send({ name: 'Tarea con archivos', description: 'D', complexity: 2, deadline: dateFromToday(5) });
  ids.task = task.body.task.id;
});

afterAll(async () => {
  await cleanupUsersByDomain(db, DOMAIN);
  await db.end();
});

describe('Subir y listar', () => {
  test('un integrante adjunta un PDF', async () => {
    const res = await upload('member', 'Avance del módulo.pdf', PDF);

    expect(res.status).toBe(201);
    expect(res.body.attachment).toMatchObject({
      task_id: ids.task,
      user_id: users.member.id,
      user_name: users.member.name,
      file_name: 'Avance del módulo.pdf',
      mime_type: 'application/pdf',
      size_bytes: PDF.length
    });
    expect(res.body.attachment.content).toBeUndefined();
    ids.memberFile = res.body.attachment.id;
  });

  test('la lista no incluye el contenido y la ve cualquier participante', async () => {
    const res = await request(app).get(url()).set(auth('helper'));

    expect(res.status).toBe(200);
    expect(res.body.maxPerTask).toBe(10);
    expect(res.body.attachments).toHaveLength(1);
    expect(res.body.attachments[0].content).toBeUndefined();
  });

  test('queda en el historial y avisa al líder', async () => {
    const history = await request(app)
      .get(`/api/projects/${ids.project}/history`)
      .set(auth('leader'));
    const entry = history.body.history.find((h) => h.action === 'ATTACH');
    expect(entry.details).toEqual({ attachmentId: ids.memberFile, fileName: 'Avance del módulo.pdf' });

    const inbox = await request(app).get('/api/notifications').set(auth('leader'));
    expect(inbox.body.notifications[0]).toMatchObject({
      type: 'ATTACHMENT',
      message: 'Integrante Adjuntos adjuntó "Avance del módulo.pdf" en la tarea "Tarea con archivos".'
    });
  });

  test.each([
    ['un .exe', 'programa.exe', EXE],
    ['un .exe renombrado a .pdf', 'factura.pdf', EXE],
    ['un archivo vacío', 'vacio.txt', Buffer.alloc(0)]
  ])('rechaza %s (400)', async (_caso, name, data) => {
    const res = await upload('member', name, data);

    expect(res.status).toBe(400);
    expect(res.body.errors).toHaveLength(1);
  });

  test('sin X-File-Name responde 400', async () => {
    const res = await upload('member', undefined, PDF);

    expect(res.status).toBe(400);
  });

  test('con otro Content-Type (JSON) responde 400', async () => {
    const res = await request(app)
      .post(url())
      .set(auth('member'))
      .set('X-File-Name', 'a.pdf')
      .send({ content: PDF.toString('base64') });

    expect(res.status).toBe(400);
  });

  test('más de 2 MB responde 413 con un mensaje claro', async () => {
    const res = await upload('member', 'grande.txt', Buffer.alloc(2 * 1024 * 1024 + 1, 0x61));

    expect(res.status).toBe(413);
    expect(res.body.message).toBe('El archivo supera el máximo de 2 MB.');
  });

  test('fuera del proyecto 404 y sin token 401', async () => {
    const outsider = await upload('outsider', 'a.pdf', PDF);
    const outsiderList = await request(app).get(url()).set(auth('outsider'));
    const anonymous = await request(app)
      .post(url())
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'a.pdf')
      .send(PDF);

    expect(outsider.status).toBe(404);
    expect(outsiderList.status).toBe(404);
    expect(anonymous.status).toBe(401);
  });
});

describe('Descargar', () => {
  test('descarga los mismos bytes, como archivo adjunto y sin caché', async () => {
    const res = await download('helper', ids.memberFile);

    expect(res.status).toBe(200);
    expect(Buffer.compare(res.body, PDF)).toBe(0);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toContain('attachment;');
    expect(res.headers['content-disposition']).toContain("filename*=UTF-8''Avance%20del%20m%C3%B3dulo.pdf");
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain('sandbox');
  });

  test('id inválido 400, inexistente 404 y fuera del proyecto 404', async () => {
    const invalid = await download('member', 'abc');
    const missing = await download('member', 999999999);
    const outsider = await download('outsider', ids.memberFile);

    expect(invalid.status).toBe(400);
    expect(missing.status).toBe(404);
    expect(outsider.status).toBe(404);
  });
});

describe('Borrar y límites', () => {
  test('otro integrante no puede borrar el archivo (403); el autor sí', async () => {
    const forbidden = await request(app).delete(`${url()}/${ids.memberFile}`).set(auth('helper'));
    const own = await request(app).delete(`${url()}/${ids.memberFile}`).set(auth('member'));
    const again = await request(app).delete(`${url()}/${ids.memberFile}`).set(auth('member'));

    expect(forbidden.status).toBe(403);
    expect(own.status).toBe(200);
    expect(again.status).toBe(404);
  });

  test('máximo 10 archivos por tarea (409); el líder borra el de cualquiera', async () => {
    for (let i = 1; i <= 10; i += 1) {
      const res = await upload('helper', `parte-${i}.txt`, Buffer.from(`Parte ${i}`));
      expect(res.status).toBe(201);
    }

    const extra = await upload('helper', 'parte-11.txt', Buffer.from('Parte 11'));
    expect(extra.status).toBe(409);

    const list = await request(app).get(url()).set(auth('leader'));
    const removed = await request(app)
      .delete(`${url()}/${list.body.attachments[0].id}`)
      .set(auth('leader'));
    expect(removed.status).toBe(200);

    const history = await request(app)
      .get(`/api/projects/${ids.project}/history`)
      .set(auth('leader'));
    expect(history.body.history[0]).toMatchObject({
      action: 'DELETE_ATTACHMENT',
      details: { fileName: 'parte-1.txt' }
    });
  });

  test('al borrar la tarea se borran sus archivos', async () => {
    await request(app)
      .delete(`/api/projects/${ids.project}/tasks/${ids.task}`)
      .set(auth('leader'));

    const [rows] = await db.query(
      'SELECT COUNT(*) AS total FROM task_attachments WHERE task_id = ?',
      [ids.task]
    );
    expect(rows[0].total).toBe(0);
  });

  test('en un proyecto cerrado no se adjuntan archivos (409)', async () => {
    const task = await request(app)
      .post(`/api/projects/${ids.project}/tasks`)
      .set(auth('leader'))
      .send({ name: 'Última', description: 'D', complexity: 1, deadline: dateFromToday(5) });
    await request(app)
      .put(`/api/projects/${ids.project}`)
      .set(auth('leader'))
      .send({ status: 'Completado' });

    const res = await upload('member', 'tarde.pdf', PDF, task.body.task.id);
    expect(res.status).toBe(409);
  });
});
