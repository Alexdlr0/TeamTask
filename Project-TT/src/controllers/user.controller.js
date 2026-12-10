
const bcrypt = require('bcryptjs');
const userModel = require('../models/user.model');
const skillModel = require('../models/skill.model');
const { validateSkills } = require('../validators/skill.validator');
const jwt = require('jsonwebtoken');

const ALLOWED_ROLES = ['admin', 'leader', 'member'];

async function registerUser(req, res) {
  try {
    const { name, email, password, role } = req.body || {};

    // Validar que todos los campos sean cadenas de texto.
    if (
      typeof name !== 'string' ||
      typeof email !== 'string' ||
      typeof password !== 'string' ||
      typeof role !== 'string'
    ) {
      return res.status(400).json({
        message: 'Todos los campos son obligatorios.'
      });
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanRole = role.trim();

    if (!cleanName || !cleanEmail || !password || !cleanRole) {
      return res.status(400).json({
        message: 'Todos los campos son obligatorios.'
      });
    }

    if (cleanName.length > 100) {
      return res.status(400).json({
        message: 'El nombre no puede superar los 100 caracteres.'
      });
    }

    if (cleanEmail.length > 150 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({
        message: 'El correo electrónico no es válido.'
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        message: 'La contraseña debe tener al menos 8 caracteres.'
      });
    }

    if (!ALLOWED_ROLES.includes(cleanRole)) {
      return res.status(400).json({
        message: 'El rol indicado no es válido.'
      });
    }

    // Verificar que el correo no esté registrado.
    const existingUser = await userModel.findByEmail(cleanEmail);

    if (existingUser) {
      return res.status(409).json({
        message: 'Ya existe un usuario con ese correo electrónico.'
      });
    }

    // Nunca guardar la contraseña original en la base de datos.
    const passwordHash = await bcrypt.hash(password, 12);

    const user = await userModel.createUser({
      name: cleanName,
      email: cleanEmail,
      passwordHash,
      role: cleanRole
    });

    // No devolver el hash de la contraseña al cliente.
    return res.status(201).json({
      message: 'Usuario registrado correctamente.',
      user
    });
  } catch (error) {
    // La restricción UNIQUE también protege ante registros simultáneos.
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        message: 'Ya existe un usuario con ese correo electrónico.'
      });
    }

    console.error('Error al registrar usuario:', error.message);

    return res.status(500).json({
      message: 'Ocurrió un error interno al registrar el usuario.'
    });
  }
}


async function loginUser(req, res) {
  try {
    const { email, password } = req.body || {};

    if (
      typeof email !== 'string' ||
      typeof password !== 'string' ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        message: 'El correo y la contraseña son obligatorios.'
      });
    }

    const cleanEmail = email.trim().toLowerCase();

    const user = await userModel.findByEmail(cleanEmail);

    // Usar el mismo mensaje para no revelar si el correo existe.
    if (!user) {
      return res.status(401).json({
        message: 'Correo o contraseña incorrectos.'
      });
    }

    const passwordMatches = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!passwordMatches) {
      return res.status(401).json({
        message: 'Correo o contraseña incorrectos.'
      });
    }

    
    if (!process.env.JWT_SECRET) {
      console.error('JWT_SECRET no está configurada.');

      return res.status(500).json({
        message: 'La autenticación no está configurada correctamente.'
      });
    }

    const token = jwt.sign(
      {
        id: user.id,
        role: user.role
      },
      process.env.JWT_SECRET,
      {
        algorithm: 'HS256',
        expiresIn: '1h'
      }
    );

    return res.status(200).json({
      message: 'Inicio de sesión correcto.',
      token,
      expiresIn: 3600,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role
      }
    });


  } catch (error) {
    console.error('Error al iniciar sesión:', error.message);

    return res.status(500).json({
      message: 'Ocurrió un error interno al iniciar sesión.'
    });
  }
}


async function getCurrentUser(req, res) {
  try {
    const user = await userModel.findById(req.user.id);

    if (!user) {
      return res.status(404).json({
        message: 'Usuario no encontrado.'
      });
    }

    return res.status(200).json({
      message: 'Perfil obtenido correctamente.',
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        created_at: user.created_at
      }
    });
  } catch (error) {
    console.error('Error al consultar perfil:', error.message);

    return res.status(500).json({
      message: 'Ocurrió un error al consultar el perfil.'
    });
  }
}


// GET /api/users/me/skills: habilidades del usuario autenticado.
const MIN_PASSWORD_LENGTH = 8;
// bcrypt sólo usa los primeros 72 bytes: más largo daría una falsa
// sensación de seguridad.
const MAX_PASSWORD_BYTES = 72;

// PUT /api/users/me/password: cada usuario cambia sólo la suya y debe
// confirmar la actual. Una contraseña actual incorrecta responde 400 (no
// 401), porque la sesión sí es válida.
async function changeMyPassword(req, res) {
  try {
    const { currentPassword, newPassword } = req.body || {};

    if (typeof currentPassword !== 'string' || !currentPassword ||
        typeof newPassword !== 'string') {
      return res.status(400).json({
        message: 'Escribe tu contraseña actual y la nueva.'
      });
    }

    const errors = [];

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      errors.push(`La nueva contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`);
    }
    if (Buffer.byteLength(newPassword, 'utf8') > MAX_PASSWORD_BYTES) {
      errors.push(`La nueva contraseña no puede superar los ${MAX_PASSWORD_BYTES} bytes.`);
    }
    if (newPassword === currentPassword) {
      errors.push('La nueva contraseña debe ser distinta de la actual.');
    }
    if (newPassword.trim().toLowerCase() === req.user.email.toLowerCase()) {
      errors.push('La contraseña no puede ser tu correo.');
    }

    if (errors.length) {
      return res.status(400).json({ message: 'La nueva contraseña no es válida.', errors });
    }

    const currentHash = await userModel.findPasswordHash(req.user.id);
    const matches = currentHash && await bcrypt.compare(currentPassword, currentHash);

    if (!matches) {
      // Sólo estos intentos cuentan para el límite (ver user.routes.js).
      res.locals.wrongPassword = true;

      return res.status(400).json({
        message: 'La contraseña actual no es correcta.'
      });
    }

    const newHash = await bcrypt.hash(newPassword, 12);
    const updated = await userModel.updatePassword(req.user.id, newHash, currentHash);

    if (!updated) {
      return res.status(409).json({
        message: 'Tu contraseña cambió mientras tanto. Vuelve a intentarlo.'
      });
    }

    return res.status(200).json({ message: 'Contraseña actualizada.' });
  } catch (error) {
    console.error('Error al cambiar la contraseña:', error.message);

    return res.status(500).json({
      message: 'Ocurrió un error al cambiar la contraseña.'
    });
  }
}

async function getMySkills(req, res) {
  try {
    const skills = await skillModel.findByUser(req.user.id);

    return res.status(200).json({ skills });
  } catch (error) {
    console.error('Error al consultar habilidades:', error.message);

    return res.status(500).json({
      message: 'Ocurrió un error al consultar tus habilidades.'
    });
  }
}

// PUT /api/users/me/skills: reemplaza la lista completa. Cada usuario
// sólo puede cambiar las suyas (el id sale del token, no de la URL).
async function updateMySkills(req, res) {
  try {
    const { errors, value } = validateSkills(req.body);

    if (errors) {
      return res.status(400).json({
        message: 'Las habilidades no son válidas.',
        errors
      });
    }

    const skills = await skillModel.replaceForUser(req.user.id, value);

    return res.status(200).json({
      message: 'Habilidades guardadas correctamente.',
      skills
    });
  } catch (error) {
    console.error('Error al guardar habilidades:', error.message);

    return res.status(500).json({
      message: 'Ocurrió un error al guardar tus habilidades.'
    });
  }
}

module.exports = {
  registerUser,
  loginUser,
  getCurrentUser,
  getMySkills,
  updateMySkills,
  changeMyPassword
};
