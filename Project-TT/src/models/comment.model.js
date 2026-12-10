
const pool = require('../config/database');

const COMMENT_COLUMNS = `
  c.id, c.task_id, c.user_id, u.name AS user_name, c.body, c.created_at`;

// Comentarios de una tarea, del más antiguo al más reciente.
async function findByTask(taskId, db = pool) {
  const [rows] = await db.execute(
    `SELECT ${COMMENT_COLUMNS}
     FROM task_comments c
     JOIN users u ON u.id = c.user_id
     WHERE c.task_id = ?
     ORDER BY c.created_at ASC, c.id ASC`,
    [taskId]
  );

  return rows;
}

// Busca el comentario sólo dentro de su tarea.
async function findByIdInTask(commentId, taskId, db = pool) {
  const [rows] = await db.execute(
    `SELECT ${COMMENT_COLUMNS}
     FROM task_comments c
     JOIN users u ON u.id = c.user_id
     WHERE c.id = ? AND c.task_id = ?
     LIMIT 1`,
    [commentId, taskId]
  );

  return rows[0] || null;
}

async function create({ taskId, userId, body }, db = pool) {
  const [result] = await db.execute(
    'INSERT INTO task_comments (task_id, user_id, body) VALUES (?, ?, ?)',
    [taskId, userId, body]
  );

  return findByIdInTask(result.insertId, taskId, db);
}

async function remove(commentId, taskId, db = pool) {
  const [result] = await db.execute(
    'DELETE FROM task_comments WHERE id = ? AND task_id = ?',
    [commentId, taskId]
  );

  return result.affectedRows === 1;
}

module.exports = {
  findByTask,
  findByIdInTask,
  create,
  remove
};
