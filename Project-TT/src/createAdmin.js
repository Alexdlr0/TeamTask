// Crea el primer administrador de forma interactiva (sólo si no hay
// ningún usuario). Uso: node src/createAdmin.js
// En servidores sin SSH, usar las variables de bootstrapAdmin.js.

require('dotenv').config();

const readline = require('readline/promises');
const pool = require('./config/database');
const { createInitialAdmin } = require('./services/initialAdmin.service');

async function main() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  try {
    const name = await rl.question('Nombre del administrador: ');
    const email = await rl.question('Correo del administrador: ');
    const password = await rl.question('Contraseña inicial (mínimo 8 caracteres): ');

    const result = await createInitialAdmin({ name, email, password });

    if (!result.created) {
      throw new Error('La tabla ya contiene usuarios. No se creará otro administrador inicial.');
    }

    console.log('\nAdministrador creado correctamente.');
    console.log(`ID: ${result.admin.id}`);
    console.log(`Correo: ${result.admin.email}`);
    console.log(`Rol: ${result.admin.role}`);
  } finally {
    rl.close();
    await pool.end();
  }
}

main().catch((error) => {
  console.error('\nNo se pudo crear el administrador:', error.message);
  process.exitCode = 1;
});
