
const pool = require('../config/database');

const MAX_NOTIFICATIONS = 30;
const MAX_MESSAGE_LENGTH = 255;
const REMINDER_DAYS = 2;

// Crea una notificación para un usuario. Recibe la conexión de la
// transacción en curso para que el aviso se guarde junto con el cambio.
async function create({ userId, type, message, projectId = null, taskId = null }, db = pool) {
  // Array.from cuenta caracteres reales (un emoji no se parte a la mitad).
  const chars = Array.from(message);
  const text = chars.length > MAX_MESSAGE_LENGTH
    ? `${chars.slice(0, MAX_MESSAGE_LENGTH - 1).join('')}…`
    : message;

  await db.execute(
    `INSERT INTO notifications (user_id, type, message, project_id, task_id)
     VALUES (?, ?, ?, ?, ?)`,
    [userId, type, text, projectId, taskId]
  );
}

// Avisa a varios usuarios a la vez, sin repetir y sin avisarle a quien
// hizo el cambio (excludeUserId).
async function notifyUsers(userIds, excludeUserId, notification, db = pool) {
  const targets = [...new Set(userIds.filter(Boolean).map(Number))]
    .filter((id) => id !== Number(excludeUserId));

  for (const userId of targets) {
    await create({ ...notification, userId }, db);
  }

  return targets.length;
}

// Las más recientes primero, con el nombre del proyecto.
async function findByUser(userId, db = pool) {
  const [rows] = await db.execute(
    `SELECT n.id, n.type, n.message, n.project_id, n.task_id,
            n.read_at, n.created_at, p.name AS project_name
     FROM notifications n
     LEFT JOIN projects p ON p.id = n.project_id
     WHERE n.user_id = ?
     ORDER BY n.created_at DESC, n.id DESC
     LIMIT ${MAX_NOTIFICATIONS}`,
    [userId]
  );

  return rows;
}

async function countUnread(userId, db = pool) {
  const [rows] = await db.execute(
    'SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL',
    [userId]
  );

  return Number(rows[0].total);
}

// Sólo marca la notificación si es del usuario; devuelve false si no
// existe o es de otra persona.
async function markRead(notificationId, userId, db = pool) {
  const [result] = await db.execute(
    `UPDATE notifications
     SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
     WHERE id = ? AND user_id = ?`,
    [notificationId, userId]
  );

  return result.affectedRows === 1;
}

async function markAllRead(userId, db = pool) {
  const [result] = await db.execute(
    'UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND read_at IS NULL',
    [userId]
  );

  return result.affectedRows;
}

// Recordatorios: tareas abiertas asignadas al usuario, en proyectos
// activos o en pausa, que vencen en los próximos días o ya vencieron.
async function findReminders(userId, db = pool) {
  const [rows] = await db.execute(
    `SELECT t.id AS task_id, t.name AS task_name, t.project_id,
            p.name AS project_name,
            DATE_FORMAT(t.deadline, '%Y-%m-%d') AS deadline,
            DATEDIFF(t.deadline, CURDATE()) AS days_left
     FROM tasks t
     JOIN project_members pm ON pm.id = t.assigned_to
     JOIN projects p ON p.id = t.project_id
     WHERE pm.user_id = ?
       AND t.status <> 'Completada'
       AND p.status IN ('Activo', 'En pausa')
       AND t.deadline <= DATE_ADD(CURDATE(), INTERVAL ${REMINDER_DAYS} DAY)
     ORDER BY t.deadline ASC, t.id ASC`,
    [userId]
  );

  return rows.map((row) => ({ ...row, days_left: Number(row.days_left) }));
}

module.exports = {
  REMINDER_DAYS,
  create,
  notifyUsers,
  findByUser,
  countUnread,
  markRead,
  markAllRead,
  findReminders
};
