
const express = require('express');
const commentController = require('../controllers/comment.controller');
const taskController = require('../controllers/task.controller');
const { authenticateToken } = require('../middleware/auth.middleware');

// Montado en /api/projects/:projectId/tasks/:taskId/comments: el
// comentario siempre se consulta dentro de su tarea y su proyecto.
const router = express.Router({ mergeParams: true });

router.use(
  authenticateToken,
  taskController.loadProjectAccess,
  taskController.loadTask
);

router.get('/', commentController.listComments);
router.post('/', commentController.createComment);
router.delete('/:commentId', commentController.deleteComment);

module.exports = router;
