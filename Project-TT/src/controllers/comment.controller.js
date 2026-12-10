
const commentModel = require('../models/comment.model');
const historyModel = require('../models/history.model');
const taskModel = require('../models/task.model');
const { notifyTaskWatchers } = require('./task.controller');
const { parseId } = require('../validators/task.validator');
const { validateComment } = require('../validators/comment.validator');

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

// GET .../tasks/:taskId/comments: cualquier participante del proyecto.
async function listComments(req, res) {
  try {
    const comments = await commentModel.findByTask(req.task.id);

    return res.status(200).json({ comments });
  } catch (error) {
    return serverError(res, 'consultar los comentarios', error);
  }
}

// POST .../tasks/:taskId/comments: cualquier participante, mientras el
// proyecto no esté cerrado.
async function createComment(req, res) {
  try {
    if (CLOSED_PROJECT_STATUSES.includes(req.project.status)) {
      return res.status(409).json({
        message: 'No se puede comentar en un proyecto cerrado.'
      });
    }

    const { errors, value } = validateComment(req.body);

    if (errors) {
      return res.status(400).json({
        message: 'El comentario no es válido.',
        errors
      });
    }

    const comment = await taskModel.withTransaction(async (db) => {
      const created = await commentModel.create(
        { taskId: req.task.id, userId: req.user.id, body: value.body },
        db
      );

      await historyModel.register(
        {
          entityType: 'Task',
          entityId: req.task.id,
          userId: req.user.id,
          action: 'COMMENT',
          details: { commentId: created.id }
        },
        db
      );

      await notifyTaskWatchers(
        req,
        req.task,
        {
          type: 'COMMENT',
          message: `${req.user.name} comentó en la tarea "${req.task.name}".`
        },
        db
      );

      return created;
    });

    return res.status(201).json({
      message: 'Comentario publicado.',
      comment
    });
  } catch (error) {
    return serverError(res, 'publicar el comentario', error);
  }
}

// DELETE .../tasks/:taskId/comments/:commentId: el autor o el líder.
async function deleteComment(req, res) {
  try {
    const commentId = parseId(req.params.commentId);

    if (!commentId) {
      return res.status(400).json({
        message: 'El identificador del comentario no es válido.'
      });
    }

    const comment = await commentModel.findByIdInTask(commentId, req.task.id);

    if (!comment) {
      return res.status(404).json({
        message: 'El comentario no existe en esta tarea.'
      });
    }

    if (!req.access.isManager && comment.user_id !== req.user.id) {
      return res.status(403).json({
        message: 'Sólo el autor o el líder del proyecto pueden borrar el comentario.'
      });
    }

    const deleted = await taskModel.withTransaction(async (db) => {
      const removed = await commentModel.remove(comment.id, req.task.id, db);

      if (!removed) {
        return false;
      }

      await historyModel.register(
        {
          entityType: 'Task',
          entityId: req.task.id,
          userId: req.user.id,
          action: 'DELETE_COMMENT',
          details: { commentId: comment.id, author: comment.user_name }
        },
        db
      );

      return true;
    });

    if (!deleted) {
      return res.status(404).json({
        message: 'El comentario no existe en esta tarea.'
      });
    }

    return res.status(200).json({ message: 'Comentario borrado.' });
  } catch (error) {
    return serverError(res, 'borrar el comentario', error);
  }
}

module.exports = {
  listComments,
  createComment,
  deleteComment
};
