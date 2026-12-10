
const pool = require('../config/database');

const MEMBER_COLUMNS = `
  pm.id, pm.user_id, pm.project_id, pm.availability,
  pm.current_workload, pm.joined_at,
  u.name, u.email, u.role`;

async function findById(memberId, db = pool) {
  const [rows] = await db.execute(
    `SELECT ${MEMBER_COLUMNS}
     FROM project_members pm
     JOIN users u ON u.id = pm.user_id
     WHERE pm.id = ?
     LIMIT 1`,
    [memberId]
  );

  return rows[0] || null;
}

async function findByUserAndProject(userId, projectId, db = pool) {
  const [rows] = await db.execute(
    `SELECT ${MEMBER_COLUMNS}
     FROM project_members pm
     JOIN users u ON u.id = pm.user_id
     WHERE pm.user_id = ? AND pm.project_id = ?
     LIMIT 1`,
    [userId, projectId]
  );

  return rows[0] || null;
}

async function findByProject(projectId, db = pool) {
  const [rows] = await db.execute(
    `SELECT ${MEMBER_COLUMNS}
     FROM project_members pm
     JOIN users u ON u.id = pm.user_id
     WHERE pm.project_id = ?
     ORDER BY pm.joined_at ASC, pm.id ASC`,
    [projectId]
  );

  return rows;
}

async function add({ userId, projectId, availability }, db = pool) {
  const [result] = await db.execute(
    `INSERT INTO project_members (user_id, project_id, availability)
     VALUES (?, ?, ?)`,
    [userId, projectId, availability]
  );

  return findById(result.insertId, db);
}

// Tareas abiertas (no completadas) asignadas al integrante.
async function countOpenTasks(memberId, db = pool) {
  const [rows] = await db.execute(
    `SELECT COUNT(*) AS total
     FROM tasks
     WHERE assigned_to = ? AND status <> 'Completada'`,
    [memberId]
  );

  return Number(rows[0].total);
}

// Al quitar al integrante, sus tareas quedan sin responsable
// (ON DELETE SET NULL en tasks.assigned_to).
async function remove(memberId, projectId, db = pool) {
  const [result] = await db.execute(
    'DELETE FROM project_members WHERE id = ? AND project_id = ?',
    [memberId, projectId]
  );

  return result.affectedRows === 1;
}

async function updateAvailability(memberId, availability, db = pool) {
  await db.execute(
    'UPDATE project_members SET availability = ? WHERE id = ?',
    [availability, memberId]
  );

  return findById(memberId, db);
}

module.exports = {
  findById,
  findByUserAndProject,
  findByProject,
  add,
  countOpenTasks,
  remove,
  updateAvailability
};
