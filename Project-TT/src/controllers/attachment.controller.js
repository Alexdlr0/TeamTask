
const attachmentModel = require('../models/attachment.model');
const historyModel = require('../models/history.model');
const taskModel = require('../models/task.model');
const { notifyTaskWatchers } = require('./task.controller');
const { parseId } = require('../validators/task.validator');
const {
  MAX_ATTACHMENTS_PER_TASK,
  validateAttachment
} = require('../validators/attachment.validator');

// Las rutas pasan antes por loadProjectAccess y loadTask
// (task.controller), que dejan req.project, req.access y req.task, y
// responden 404 a quien no participa en el proyecto.

const CLOSED_PROJECT_STATUSES = ['Completado', 'Cancelado'];

function serverError(res, context, error) {
  console.error(`Error al ${context}:`, error.message);

  return res.status(500).json({
    message: `Ocurrió un error interno al ${context}.`
  });
}

async function findAttachment(req, res, options) {
  const attachmentId = parseId(req.params.attachmentId);

  if (!attachmentId) {
    res.status(400).json({ message: 'El identificador del archivo no es válido.' });
    return null;
  }

  const attachment = await attachmentModel.findByIdInTask(attachmentId, req.task.id, options);

  if (!attachment) {
    res.status(404).json({ message: 'El archivo no existe en esta tarea.' });
    return null;
  }

  return attachment;
}

// GET .../attachments: cualquier participante (sin el contenido).
async function listAttachments(req, res) {
  try {
    const attachments = await attachmentModel.findByTask(req.task.id);

    return res.status(200).json({
      attachments,
      maxPerTask: MAX_ATTACHMENTS_PER_TASK
    });
  } catch (error) {
    return serverError(res, 'consultar los archivos', error);
  }
}

// POST .../attachments: el cuerpo son los bytes del archivo
// (application/octet-stream) y el nombre va en X-File-Name, codificado
// con encodeURIComponent.
async function uploadAttachment(req, res) {
  try {
    if (CLOSED_PROJECT_STATUSES.includes(req.project.status)) {
      return res.status(409).json({
        message: 'No se pueden adjuntar archivos en un proyecto cerrado.'
      });
    }

    const { errors, value } = validateAttachment(
      req.get('X-File-Name'),
      Buffer.isBuffer(req.body) ? req.body : null
    );

    if (errors) {
      return res.status(400).json({ message: 'El archivo no es válido.', errors });
    }

    const attachment = await taskModel.withTransaction(async (db) => {
      const total = await attachmentModel.countByTask(req.task.id, db);

      if (total >= MAX_ATTACHMENTS_PER_TASK) {
        return null;
      }

      const created = await attachmentModel.create(
        { taskId: req.task.id, userId: req.user.id, ...value },
        db
      );

      await historyModel.register(
        {
          entityType: 'Task',
          entityId: req.task.id,
          userId: req.user.id,
          action: 'ATTACH',
          details: { attachmentId: created.id, fileName: created.file_name }
        },
        db
      );

      await notifyTaskWatchers(
        req,
        req.task,
        {
          type: 'ATTACHMENT',
          message: `${req.user.name} adjuntó "${created.file_name}" en la tarea "${req.task.name}".`
        },
        db
      );

      return created;
    });

    if (!attachment) {
      return res.status(409).json({
        message: `La tarea ya tiene el máximo de ${MAX_ATTACHMENTS_PER_TASK} archivos.`
      });
    }

    return res.status(201).json({ message: 'Archivo adjuntado.', attachment });
  } catch (error) {
    return serverError(res, 'adjuntar el archivo', error);
  }
}

// GET .../attachments/:attachmentId: descarga. Siempre como descarga
// (Content-Disposition: attachment), nunca se muestra dentro de la app.
async function downloadAttachment(req, res) {
  try {
    const attachment = await findAttachment(req, res, { withContent: true });

    if (!attachment) return undefined;

    res.attachment(attachment.file_name);
    res.set({
      'Content-Type': attachment.mime_type,
      'Content-Length': String(attachment.content.length),
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': "default-src 'none'; sandbox"
    });

    return res.status(200).send(attachment.content);
  } catch (error) {
    return serverError(res, 'descargar el archivo', error);
  }
}

// DELETE .../attachments/:attachmentId: quien lo subió o el líder.
async function deleteAttachment(req, res) {
  try {
    const attachment = await findAttachment(req, res);

    if (!attachment) return undefined;

    if (!req.access.isManager && attachment.user_id !== req.user.id) {
      return res.status(403).json({
        message: 'Sólo quien subió el archivo o el líder del proyecto pueden borrarlo.'
      });
    }

    const deleted = await taskModel.withTransaction(async (db) => {
      const removed = await attachmentModel.remove(attachment.id, req.task.id, db);

      if (!removed) return false;

      await historyModel.register(
        {
          entityType: 'Task',
          entityId: req.task.id,
          userId: req.user.id,
          action: 'DELETE_ATTACHMENT',
          details: { attachmentId: attachment.id, fileName: attachment.file_name }
        },
        db
      );

      return true;
    });

    if (!deleted) {
      return res.status(404).json({ message: 'El archivo no existe en esta tarea.' });
    }

    return res.status(200).json({ message: 'Archivo borrado.' });
  } catch (error) {
    return serverError(res, 'borrar el archivo', error);
  }
}

module.exports = {
  listAttachments,
  uploadAttachment,
  downloadAttachment,
  deleteAttachment
};
