
const pool = require('../config/database');

// Conteo de tareas del proyecto por estado, más las vencidas (abiertas
// con fecha límite pasada) y las abiertas sin responsable.
async function countTasks(projectId, db = pool) {
  const [rows] = await db.execute(
    `SELECT
       COUNT(*) AS total,
       COALESCE(SUM(status = 'Pendiente'), 0) AS pending,
       COALESCE(SUM(status = 'En progreso'), 0) AS in_progress,
       COALESCE(SUM(status = 'Bloqueada'), 0) AS blocked,
       COALESCE(SUM(status = 'Completada'), 0) AS completed,
       COALESCE(SUM(status <> 'Completada' AND deadline < CURDATE()), 0) AS overdue,
       COALESCE(SUM(status <> 'Completada' AND assigned_to IS NULL), 0) AS unassigned,
       COALESCE(SUM(complexity), 0) AS total_complexity,
       COALESCE(SUM(CASE WHEN status = 'Completada' THEN complexity ELSE 0 END), 0)
         AS completed_complexity
     FROM tasks
     WHERE project_id = ?`,
    [projectId]
  );

  const row = rows[0];
  const toNumber = (value) => Number(value) || 0;

  return {
    total: toNumber(row.total),
    pending: toNumber(row.pending),
    inProgress: toNumber(row.in_progress),
    blocked: toNumber(row.blocked),
    completed: toNumber(row.completed),
    overdue: toNumber(row.overdue),
    unassigned: toNumber(row.unassigned),
    totalComplexity: toNumber(row.total_complexity),
    completedComplexity: toNumber(row.completed_complexity)
  };
}

// Carga de cada integrante: tareas abiertas, la suma de su complejidad
// (la "carga") y las tareas que ya completó.
async function memberWorkloads(projectId, db = pool) {
  const [rows] = await db.execute(
    `SELECT
       pm.id AS member_id,
       pm.user_id,
       u.name,
       pm.availability,
       COALESCE(SUM(t.status <> 'Completada'), 0) AS open_tasks,
       COALESCE(SUM(CASE WHEN t.status <> 'Completada' THEN t.complexity ELSE 0 END), 0)
         AS workload,
       COALESCE(SUM(t.status = 'Completada'), 0) AS completed_tasks,
       COALESCE(SUM(CASE WHEN t.status = 'Completada' THEN t.complexity ELSE 0 END), 0)
         AS completed_complexity
     FROM project_members pm
     JOIN users u ON u.id = pm.user_id
     LEFT JOIN tasks t ON t.assigned_to = pm.id
     WHERE pm.project_id = ?
     GROUP BY pm.id, pm.user_id, u.name, pm.availability, pm.joined_at
     ORDER BY pm.joined_at ASC, pm.id ASC`,
    [projectId]
  );

  return rows.map((row) => ({
    memberId: row.member_id,
    userId: row.user_id,
    name: row.name,
    availability: Math.round(Number(row.availability)),
    openTasks: Number(row.open_tasks),
    workload: Number(row.workload),
    completedTasks: Number(row.completed_tasks),
    completedComplexity: Number(row.completed_complexity)
  }));
}

module.exports = {
  countTasks,
  memberWorkloads
};
