
// Crea el primer administrador de TeamTask, sólo si todavía no existe
// ningún usuario. Lo usan createAdmin.js (interactivo) y bootstrapAdmin.js
// (al arrancar, con variables de entorno).

const bcrypt = require('bcryptjs');
const pool = require('../config/database');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

// Devuelve { errors } o { value: { name, email, password } }.
function validateInitialAdmin({ name, email, password } = {}) {
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const errors = [];

  if (!cleanName || cleanName.length > 100) {
    errors.push('El nombre es obligatorio y no debe superar 100 caracteres.');
  }

  if (cleanEmail.length > 150 || !EMAIL_PATTERN.test(cleanEmail)) {
    errors.push('El correo electrónico no es válido.');
  }

  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    errors.push(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  }

  if (errors.length) return { errors };

  return { value: { name: cleanName, email: cleanEmail, password } };
}

// Devuelve { created: true, admin } o { created: false, reason }.
// Por omisión sólo crea el administrador con la base vacía
// (reason: 'users'). Con allowExisting también lo crea si ya hay otros
// usuarios, pero nunca toca una cuenta existente: si el correo ya está
// registrado no hace nada (reason: 'email').
// Lanza un error si los datos no son válidos.
async function createInitialAdmin(input, db = pool, { allowExisting = false } = {}) {
  const { errors, value } = validateInitialAdmin(input);

  if (errors) {
    const error = new Error(errors.join(' '));
    error.code = 'INVALID_ADMIN';
    throw error;
  }

  const passwordHash = await bcrypt.hash(value.password, 12);
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    // FOR UPDATE: si dos instancias arrancan a la vez, sólo una crea el
    // administrador; la otra espera y lo encuentra ya creado.
    const [rows] = allowExisting
      ? await connection.execute(
        'SELECT COUNT(*) AS total FROM users WHERE email = ? FOR UPDATE',
        [value.email]
      )
      : await connection.execute('SELECT COUNT(*) AS total FROM users FOR UPDATE');

    if (Number(rows[0].total) > 0) {
      await connection.rollback();
      return { created: false, reason: allowExisting ? 'email' : 'users' };
    }

    const [result] = await connection.execute(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES (?, ?, ?, 'admin')`,
      [value.name, value.email, passwordHash]
    );

    await connection.commit();

    return {
      created: true,
      admin: { id: result.insertId, name: value.name, email: value.email, role: 'admin' }
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = {
  validateInitialAdmin,
  createInitialAdmin
};
