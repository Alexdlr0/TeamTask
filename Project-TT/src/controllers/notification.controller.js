
const notificationModel = require('../models/notification.model');
const { parseId } = require('../validators/task.validator');

function serverError(res, context, error) {
  console.error(`Error al ${context}:`, error.message);

  return res.status(500).json({
    message: `Ocurrió un error interno al ${context}.`
  });
}

// GET /api/notifications: las notificaciones del usuario, cuántas no ha
// leído y los recordatorios de sus tareas que vencen pronto o ya vencieron.
async function listNotifications(req, res) {
  try {
    const [notifications, unread, reminders] = await Promise.all([
      notificationModel.findByUser(req.user.id),
      notificationModel.countUnread(req.user.id),
      notificationModel.findReminders(req.user.id)
    ]);

    return res.status(200).json({
      notifications,
      unread,
      reminders,
      reminderDays: notificationModel.REMINDER_DAYS
    });
  } catch (error) {
    return serverError(res, 'consultar las notificaciones', error);
  }
}

// PATCH /api/notifications/:id/read: sólo las propias; las de otra
// persona responden 404 para no revelar que existen.
async function markRead(req, res) {
  try {
    const notificationId = parseId(req.params.id);

    if (!notificationId) {
      return res.status(400).json({
        message: 'El identificador de la notificación no es válido.'
      });
    }

    const marked = await notificationModel.markRead(notificationId, req.user.id);

    if (!marked) {
      return res.status(404).json({ message: 'La notificación no existe.' });
    }

    return res.status(200).json({ message: 'Notificación marcada como leída.' });
  } catch (error) {
    return serverError(res, 'marcar la notificación', error);
  }
}

// POST /api/notifications/read-all
async function markAllRead(req, res) {
  try {
    const updated = await notificationModel.markAllRead(req.user.id);

    return res.status(200).json({
      message: 'Todas las notificaciones quedaron como leídas.',
      updated
    });
  } catch (error) {
    return serverError(res, 'marcar las notificaciones', error);
  }
}

module.exports = {
  listNotifications,
  markRead,
  markAllRead
};
