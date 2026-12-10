
const pool = require('../config/database');

async function findByEmail(email) {
  const [rows] = await pool.execute(
    `SELECT id, name, email, password_hash, role, created_at, updated_at
     FROM users
     WHERE email = ?
     LIMIT 1`,
    [email]
  );

  return rows[0] || null;
}

async function findById(id) {
  const [rows] = await pool.execute(
    `SELECT id, name, email, role, created_at, updated_at
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [id]
  );

  return rows[0] || null;
}

async function createUser({ name, email, passwordHash, role }) {
  const [result] = await pool.execute(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES (?, ?, ?, ?)`,
    [name, email, passwordHash, role]
  );

  return findById(result.insertId);
}

async function findPasswordHash(id) {
  const [rows] = await pool.execute(
    'SELECT password_hash FROM users WHERE id = ? LIMIT 1',
    [id]
  );

  return rows[0] ? rows[0].password_hash : null;
}

// Sólo cambia la contraseña si sigue siendo la que se verificó
// (previousHash): si dos cambios llegan a la vez, sólo uno gana.
async function updatePassword(id, passwordHash, previousHash) {
  const [result] = await pool.execute(
    'UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?',
    [passwordHash, id, previousHash]
  );

  return result.affectedRows === 1;
}

module.exports = {
  findByEmail,
  findById,
  createUser,
  findPasswordHash,
  updatePassword
};
