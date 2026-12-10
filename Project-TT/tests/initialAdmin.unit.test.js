
// Primer administrador: validación, creación sólo con la base vacía y el
// arranque con variables de entorno (bootstrapAdmin.js).

const bcrypt = require('bcryptjs');

jest.mock('../src/config/database', () => ({ getConnection: jest.fn() }));

const pool = require('../src/config/database');
const {
  validateInitialAdmin,
  createInitialAdmin
} = require('../src/services/initialAdmin.service');
const { run } = require('../src/bootstrapAdmin');

beforeEach(() => {
  jest.clearAllMocks();
});

const VALID = { name: ' Admin TT ', email: ' AdminTT@TeamTask.com ', password: 'Segura-123' };

function fakeConnection(totalUsers, { failInsert = false } = {}) {
  const connection = {
    beginTransaction: jest.fn(),
    commit: jest.fn(),
    rollback: jest.fn(),
    release: jest.fn(),
    execute: jest.fn(async (sql) => {
      if (sql.startsWith('SELECT COUNT')) return [[{ total: totalUsers }]];
      if (failInsert) throw new Error('fallo de MySQL');
      return [{ insertId: 7 }];
    })
  };
  pool.getConnection.mockResolvedValueOnce(connection);
  return connection;
}

describe('validateInitialAdmin', () => {
  test('limpia nombre y correo', () => {
    expect(validateInitialAdmin(VALID).value).toEqual({
      name: 'Admin TT',
      email: 'admintt@teamtask.com',
      password: 'Segura-123'
    });
  });

  test.each([
    ['sin datos', undefined, 3],
    ['nombre muy largo', { ...VALID, name: 'x'.repeat(101) }, 1],
    ['correo inválido', { ...VALID, email: 'no-es-correo' }, 1],
    ['contraseña corta', { ...VALID, password: '1234567' }, 1],
    ['contraseña que no es texto', { ...VALID, password: 12345678 }, 1]
  ])('rechaza: %s', (_caso, input, count) => {
    expect(validateInitialAdmin(input).errors).toHaveLength(count);
  });
});

describe('createInitialAdmin', () => {
  test('con la base vacía crea el administrador con la contraseña cifrada', async () => {
    const connection = fakeConnection(0);

    const result = await createInitialAdmin(VALID);

    expect(result).toEqual({
      created: true,
      admin: { id: 7, name: 'Admin TT', email: 'admintt@teamtask.com', role: 'admin' }
    });
    const [, params] = connection.execute.mock.calls[1];
    expect(params.slice(0, 2)).toEqual(['Admin TT', 'admintt@teamtask.com']);
    expect(params[2]).not.toBe('Segura-123');
    expect(await bcrypt.compare('Segura-123', params[2])).toBe(true);
    expect(connection.execute.mock.calls[0][0]).toContain('FOR UPDATE');
    expect(connection.commit).toHaveBeenCalled();
    expect(connection.release).toHaveBeenCalled();
  });

  test('si ya hay usuarios no crea nada', async () => {
    const connection = fakeConnection(3);

    expect(await createInitialAdmin(VALID)).toEqual({ created: false, reason: 'users' });
    expect(connection.execute).toHaveBeenCalledTimes(1);
    expect(connection.rollback).toHaveBeenCalled();
    expect(connection.release).toHaveBeenCalled();
  });

  test('con allowExisting lo crea aunque haya otros usuarios, buscando sólo su correo', async () => {
    const connection = fakeConnection(0);

    const result = await createInitialAdmin(VALID, pool, { allowExisting: true });

    expect(result.created).toBe(true);
    expect(connection.execute.mock.calls[0][0]).toContain('WHERE email = ? FOR UPDATE');
    expect(connection.execute.mock.calls[0][1]).toEqual(['admintt@teamtask.com']);
  });

  test('con allowExisting nunca modifica una cuenta que ya existe', async () => {
    const connection = fakeConnection(1);

    expect(await createInitialAdmin(VALID, pool, { allowExisting: true }))
      .toEqual({ created: false, reason: 'email' });
    expect(connection.execute).toHaveBeenCalledTimes(1);
    expect(connection.rollback).toHaveBeenCalled();
  });

  test('ante un error de MySQL deshace la transacción', async () => {
    const connection = fakeConnection(0, { failInsert: true });

    await expect(createInitialAdmin(VALID)).rejects.toThrow('fallo de MySQL');
    expect(connection.rollback).toHaveBeenCalled();
    expect(connection.commit).not.toHaveBeenCalled();
    expect(connection.release).toHaveBeenCalled();
  });

  test('con datos inválidos no toca la base', async () => {
    await expect(createInitialAdmin({ ...VALID, password: 'corta' }))
      .rejects.toMatchObject({ code: 'INVALID_ADMIN' });
    expect(pool.getConnection).not.toHaveBeenCalled();
  });
});

describe('bootstrapAdmin.run', () => {
  const env = { ADMIN_EMAIL: 'admintt@teamtask.com', ADMIN_PASSWORD: 'Segura-123' };

  function logger() {
    return { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
  }

  function allOutput(log) {
    return [...log.log.mock.calls, ...log.warn.mock.calls, ...log.error.mock.calls].flat().join(' ');
  }

  test('sin variables no hace nada', async () => {
    const service = { createInitialAdmin: jest.fn() };

    expect(await run({}, service, logger())).toBe('skipped');
    expect(service.createInitialAdmin).not.toHaveBeenCalled();
  });

  test('con una sola variable avisa y no crea', async () => {
    const service = { createInitialAdmin: jest.fn() };
    const log = logger();

    expect(await run({ ADMIN_EMAIL: env.ADMIN_EMAIL }, service, log)).toBe('incomplete');
    expect(log.warn).toHaveBeenCalled();
    expect(service.createInitialAdmin).not.toHaveBeenCalled();
  });

  test('crea el administrador con nombre por omisión y nunca imprime la contraseña', async () => {
    const service = {
      createInitialAdmin: jest.fn().mockResolvedValue({
        created: true,
        admin: { id: 1, email: env.ADMIN_EMAIL, role: 'admin' }
      })
    };
    const log = logger();

    expect(await run(env, service, log)).toBe('created');
    expect(service.createInitialAdmin).toHaveBeenCalledWith(
      { name: 'Administrador', email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD },
      undefined,
      { allowExisting: false }
    );
    expect(allOutput(log)).toContain(env.ADMIN_EMAIL);
    expect(allOutput(log)).not.toContain(env.ADMIN_PASSWORD);
  });

  test('usa ADMIN_NAME si existe', async () => {
    const service = { createInitialAdmin: jest.fn().mockResolvedValue({ created: false }) };

    await run({ ...env, ADMIN_NAME: 'Admin TT' }, service, logger());
    expect(service.createInitialAdmin.mock.calls[0][0].name).toBe('Admin TT');
  });

  test('si ya hay usuarios lo informa', async () => {
    const service = { createInitialAdmin: jest.fn().mockResolvedValue({ created: false, reason: 'users' }) };
    const log = logger();

    expect(await run(env, service, log)).toBe('exists');
    expect(allOutput(log)).toContain('ADMIN_ALLOW_EXISTING');
  });

  test('ADMIN_ALLOW_EXISTING=true se pasa al servicio; si el correo existe no lo modifica', async () => {
    const service = { createInitialAdmin: jest.fn().mockResolvedValue({ created: false, reason: 'email' }) };
    const log = logger();

    expect(await run({ ...env, ADMIN_ALLOW_EXISTING: 'true' }, service, log)).toBe('exists');
    expect(service.createInitialAdmin.mock.calls[0][2]).toEqual({ allowExisting: true });
    expect(allOutput(log)).toContain('ya está registrado');
  });

  test('cualquier otro valor de ADMIN_ALLOW_EXISTING no lo activa', async () => {
    const service = { createInitialAdmin: jest.fn().mockResolvedValue({ created: false, reason: 'users' }) };

    await run({ ...env, ADMIN_ALLOW_EXISTING: 'yes' }, service, logger());
    expect(service.createInitialAdmin.mock.calls[0][2]).toEqual({ allowExisting: false });
  });

  test('un error no detiene el arranque ni revela la contraseña', async () => {
    const service = { createInitialAdmin: jest.fn().mockRejectedValue(new Error('sin conexión')) };
    const log = logger();

    expect(await run(env, service, log)).toBe('error');
    expect(allOutput(log)).toContain('sin conexión');
    expect(allOutput(log)).not.toContain(env.ADMIN_PASSWORD);
  });
});
