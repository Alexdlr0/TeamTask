// Crea el primer administrador al arrancar el contenedor, a partir de
// variables de entorno, para servidores donde no se puede entrar por SSH
// a correr createAdmin.js.
//
//   ADMIN_EMAIL     correo del administrador
//   ADMIN_PASSWORD  contraseña inicial (mínimo 8 caracteres)
//   ADMIN_NAME      nombre (opcional, "Administrador" por omisión)
//   ADMIN_ALLOW_EXISTING=true  crearlo aunque ya haya otros usuarios
//
// Por omisión sólo actúa si la base no tiene ningún usuario. Nunca modifica
// una cuenta existente ni imprime la contraseña. Un error aquí no impide que el
// servidor arranque. Después del primer despliegue, borrar las variables.

require('dotenv').config();

const { createInitialAdmin } = require('./services/initialAdmin.service');

async function run(env = process.env, service = { createInitialAdmin }, log = console) {
  const email = env.ADMIN_EMAIL;
  const password = env.ADMIN_PASSWORD;

  if (!email && !password) {
    return 'skipped';
  }

  if (!email || !password) {
    log.warn('Administrador inicial: faltan ADMIN_EMAIL o ADMIN_PASSWORD; no se creó.');
    return 'incomplete';
  }

  try {
    const allowExisting = env.ADMIN_ALLOW_EXISTING === 'true';
    const result = await service.createInitialAdmin(
      { name: env.ADMIN_NAME || 'Administrador', email, password },
      undefined,
      { allowExisting }
    );

    if (!result.created) {
      log.log(result.reason === 'email'
        ? 'Administrador inicial: ese correo ya está registrado; no se modificó. Borra las variables ADMIN_*.'
        : 'Administrador inicial: ya hay usuarios; no se creó otro (ver ADMIN_ALLOW_EXISTING). Borra las variables ADMIN_*.');
      return 'exists';
    }

    log.log(`Administrador inicial creado: ${result.admin.email}. Borra las variables ADMIN_*.`);
    return 'created';
  } catch (error) {
    log.error('Administrador inicial: no se pudo crear:', error.message);
    return 'error';
  }
}

/* istanbul ignore next -- sólo al ejecutarse como programa */
if (require.main === module) {
  run().finally(() => require('./config/database').end());
}

module.exports = { run };
