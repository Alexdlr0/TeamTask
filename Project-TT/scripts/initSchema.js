// Crea las tablas de TeamTask en la base de datos indicada por DB_NAME.
//
// Docker Compose las crea con docker-entrypoint-initdb.d, pero un MySQL
// administrado (Railway) no ejecuta esos scripts. Este programa carga los
// mismos archivos de db/ en el mismo orden. Todas las tablas usan
// CREATE TABLE IF NOT EXISTS, así que puede ejecutarse en cada despliegue
// sin tocar los datos existentes.
//
// Uso: node scripts/initSchema.js

require('dotenv').config();

const fs = require('node:fs/promises');
const path = require('node:path');
const mysql = require('mysql2/promise');

// El orden importa por las llaves foráneas.
const SCHEMA_FILES = [
  'createUsersTable.sql',
  'createProjectsAndMembersTables.sql',
  'createTasksTable.sql',
  'createHistoryTable.sql',
  'createUserSkillsTable.sql',
  'createTaskCommentsTable.sql',
  'createNotificationsTable.sql',
  'createTaskAttachmentsTable.sql'
];

// Los scripts empiezan con "USE teamtask;"; se quitan para usar DB_NAME.
function withoutUseStatements(sql) {
  return sql.replace(/^\s*USE\s+[^;]+;\s*$/gim, '');
}

async function main() {
  const missing = ['DB_HOST', 'DB_USER', 'DB_NAME'].filter(
    (name) => !process.env[name]
  );

  if (missing.length > 0) {
    throw new Error(`Faltan variables de entorno: ${missing.join(', ')}`);
  }

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    charset: 'utf8mb4',
    multipleStatements: true
  });

  try {
    for (const file of SCHEMA_FILES) {
      const sql = await fs.readFile(
        path.join(__dirname, '..', 'db', file),
        'utf8'
      );
      await connection.query(withoutUseStatements(sql));
      console.log(`Esquema aplicado: ${file}`);
    }
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error('No se pudo crear el esquema:', error.message);
  process.exitCode = 1;
});
