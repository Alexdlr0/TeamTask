
const pool = require('../config/database');

async function findByUser(userId, db = pool) {
  const [rows] = await db.execute(
    `SELECT skill
     FROM user_skills
     WHERE user_id = ?
     ORDER BY skill ASC`,
    [userId]
  );

  return rows.map((row) => row.skill);
}

// Habilidades de varios usuarios a la vez: { [userId]: [habilidades] }.
async function findByUsers(userIds, db = pool) {
  const result = {};
  userIds.forEach((id) => { result[id] = []; });

  if (userIds.length === 0) {
    return result;
  }

  const placeholders = userIds.map(() => '?').join(', ');
  const [rows] = await db.execute(
    `SELECT user_id, skill
     FROM user_skills
     WHERE user_id IN (${placeholders})
     ORDER BY skill ASC`,
    userIds
  );

  rows.forEach((row) => {
    result[row.user_id].push(row.skill);
  });

  return result;
}

// Reemplaza la lista completa de habilidades del usuario en una sola
// transacción: o se guardan todas o ninguna.
async function replaceForUser(userId, skills) {
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    await connection.execute('DELETE FROM user_skills WHERE user_id = ?', [userId]);

    for (const skill of skills) {
      await connection.execute(
        'INSERT INTO user_skills (user_id, skill) VALUES (?, ?)',
        [userId, skill]
      );
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  return findByUser(userId);
}

module.exports = {
  findByUser,
  findByUsers,
  replaceForUser
};
