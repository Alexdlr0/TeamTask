
const express = require('express');
const attachmentController = require('../controllers/attachment.controller');
const taskController = require('../controllers/task.controller');
const { authenticateToken } = require('../middleware/auth.middleware');
const { MAX_FILE_BYTES } = require('../validators/attachment.validator');

// Montado en /api/projects/:projectId/tasks/:taskId/attachments.
const router = express.Router({ mergeParams: true });

router.use(
  authenticateToken,
  taskController.loadProjectAccess,
  taskController.loadTask
);

router.get('/', attachmentController.listAttachments);
// El archivo llega como bytes; cualquier otro Content-Type deja el cuerpo
// vacío y la validación responde 400. Se lee después de autenticar, así
// que nadie sin sesión puede mandar 2 MB al servidor.
router.post(
  '/',
  express.raw({ type: 'application/octet-stream', limit: MAX_FILE_BYTES }),
  attachmentController.uploadAttachment
);
router.get('/:attachmentId', attachmentController.downloadAttachment);
router.delete('/:attachmentId', attachmentController.deleteAttachment);

// Archivo de más de 2 MB: mensaje claro en lugar del genérico.
// eslint-disable-next-line no-unused-vars
router.use((error, req, res, next) => {
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ message: 'El archivo supera el máximo de 2 MB.' });
  }

  return next(error);
});

module.exports = router;
