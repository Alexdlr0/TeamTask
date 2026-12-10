
const express = require('express');
const notificationController = require('../controllers/notification.controller');
const { authenticateToken } = require('../middleware/auth.middleware');

// Cada usuario sólo ve y marca sus propias notificaciones.
const router = express.Router();

router.use(authenticateToken);

router.get('/', notificationController.listNotifications);
router.post('/read-all', notificationController.markAllRead);
router.patch('/:id/read', notificationController.markRead);

module.exports = router;
