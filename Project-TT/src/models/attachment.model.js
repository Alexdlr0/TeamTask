
const pool = require('../config/database');

// Datos del adjunto sin el contenido (para listar).
const META_COLUMNS = `
  a.id, a.task_id, a.user_id, u.name AS user_name,
  a.file_name, a.mime_type, a.size_bytes, a.created_at`;

async function findByTask(taskId, db = pool) {
  const [rows] = await db.execute(
    `SELECT ${META_COLUMNS}
     FROM task_attachments a
     JOIN users u ON u.id = a.user_id
     WHERE a.task_id = ?
     ORDER BY a.created_at ASC, a.id ASC`,
    [taskId]
  );

  return rows;
}

// Dentro de una transacción, FOR UPDATE bloquea los adjuntos de la tarea:
// dos subidas simultáneas no pueden rebasar el límite por tarea.
async function countByTask(taskId, db = pool) {
  const [rows] = await db.execute(
    'SELECT COUNT(*) AS total FROM task_attachments WHERE task_id = ? FOR UPDATE',
    [taskId]
  );

  return Number(rows[0].total);
}

// Busca el adjunto sólo dentro de su tarea. Con withContent también
// devuelve los bytes (sólo para la descarga).
async function findByIdInTask(attachmentId, taskId, { withContent = false } = {}, db = pool) {
  const [rows] = await db.execute(
    `SELECT ${META_COLUMNS}${withContent ? ', a.content' : ''}
     FROM task_attachments a
     JOIN users u ON u.id = a.user_id
     WHERE a.id = ? AND a.task_id = ?
     LIMIT 1`,
    [attachmentId, taskId]
  );

  return rows[0] || null;
}

async function create({ taskId, userId, fileName, mimeType, size, content }, db = pool) {
  const [result] = await db.execute(
    `INSERT INTO task_attachments (task_id, user_id, file_name, mime_type, size_bytes, content)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [taskId, userId, fileName, mimeType, size, content]
  );

  return findByIdInTask(result.insertId, taskId, {}, db);
}

async function remove(attachmentId, taskId, db = pool) {
  const [result] = await db.execute(
    'DELETE FROM task_attachments WHERE id = ? AND task_id = ?',
    [attachmentId, taskId]
  );

  return result.affectedRows === 1;
}

module.exports = {
  findByTask,
  countByTask,
  findByIdInTask,
  create,
  remove
};
