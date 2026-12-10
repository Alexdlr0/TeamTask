
const express = require('express');
const userController = require('../controllers/user.controller');

const {
  authenticateToken,
  requireRole
} = require('../middleware/auth.middleware');

const { rateLimit } = require('express-rate-limit');

const router = express.Router();

// Protección contra fuerza bruta: máximo de intentos de login por IP
// en una ventana de 15 minutos (configurable con LOGIN_RATE_LIMIT).
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.LOGIN_RATE_LIMIT) || 10,
  // Sólo cuentan los intentos fallidos.
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    message: 'Demasiados intentos de inicio de sesión. Inténtalo más tarde.'
  }
});

// Login: acceso público.
router.post('/login', loginLimiter, userController.loginUser);

// Perfil: requiere un token válido.
router.get(
  '/me',
  authenticateToken,
  userController.getCurrentUser
);

// Habilidades propias: cada usuario consulta y edita sólo las suyas.
router.get('/me/skills', authenticateToken, userController.getMySkills);
router.put('/me/skills', authenticateToken, userController.updateMySkills);

// Cambiar la contraseña propia. Con una sesión robada no se puede adivinar
// la actual a fuerza de intentos: máximo de intentos con la contraseña
// actual incorrecta, por usuario (los errores de validación no cuentan).
const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.PASSWORD_RATE_LIMIT) || 5,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => !res.locals.wrongPassword,
  keyGenerator: (req) => `user-${req.user.id}`,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    message: 'Demasiados intentos para cambiar la contraseña. Inténtalo más tarde.'
  }
});

router.put(
  '/me/password',
  authenticateToken,
  passwordLimiter,
  userController.changeMyPassword
);

// Registro: solamente administradores.
router.post(
  '/register',
  authenticateToken,
  requireRole('admin'),
  userController.registerUser
);

module.exports = router;
