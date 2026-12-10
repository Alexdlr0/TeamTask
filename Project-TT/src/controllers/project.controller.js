
const projectModel = require('../models/project.model');
const memberModel = require('../models/member.model');
const userModel = require('../models/user.model');
const historyModel = require('../models/history.model');
const skillModel = require('../models/skill.model');
const summaryModel = require('../models/summary.model');
const notificationModel = require('../models/notification.model');
const { parseId } = require('../validators/task.validator');
const {
  validateCreateProject,
  validateUpdateProject,
  validateAddMember,
  validateAvailabilityChange
} = require('../validators/project.validator');

const CLOSED_PROJECT_STATUSES = ['Completado', 'Cancelado'];

function serverError(res, context, error) {
  console.error(`Error al ${context}:`, error.message);

  return res.status(500).json({
    message: `Ocurrió un error interno al ${context}.`
  });
}

// POST /api/projects (CU-02): el creador queda como líder y como
// primer integrante del proyecto.
async function createProject(req, res) {
  try {
    const { errors, value } = validateCreateProject(req.body);

    if (errors) {
      return res.status(400).json({
        message: 'Los datos del proyecto no son válidos.',
        errors
      });
    }

    const project = await projectModel.withTransaction(async (db) => {
      const created = await projectModel.create(
        { ...value, leaderId: req.user.id },
        db
      );

      await memberModel.add(
        { userId: req.user.id, projectId: created.id, availability: 100 },
        db
      );

      await historyModel.register(
        {
          entityType: 'Project',
          entityId: created.id,
          userId: req.user.id,
          action: 'CREATE',
          details: {
            name: created.name,
            start_date: created.start_date,
            end_date: created.end_date
          }
        },
        db
      );

      return created;
    });

    return res.status(201).json({
      message: 'Proyecto creado correctamente.',
      project
    });
  } catch (error) {
    return serverError(res, 'crear el proyecto', error);
  }
}

// GET /api/projects: proyectos en los que participa el usuario.
async function listProjects(req, res) {
  try {
    const projects = await projectModel.findVisibleForUser(req.user);

    return res.status(200).json({ projects });
  } catch (error) {
    return serverError(res, 'consultar los proyectos', error);
  }
}

// Carga el proyecto de la URL y comprueba que el usuario participe en él
// (líder, integrante o administrador). Si no puede verlo, responde y
// devuelve null.
async function loadVisibleProject(req, res) {
  const projectId = parseId(req.params.id);

  if (!projectId) {
    res.status(400).json({ message: 'ID de proyecto inválido.' });
    return null;
  }

  const project = await projectModel.findById(projectId);

  if (!project) {
    res.status(404).json({ message: 'El proyecto no existe.' });
    return null;
  }

  const isLeader = Number(project.leader_id) === Number(req.user.id);
  const membership = await memberModel.findByUserAndProject(
    req.user.id,
    project.id
  );

  if (req.user.role !== 'admin' && !isLeader && !membership) {
    res.status(403).json({ message: 'No participas en este proyecto.' });
    return null;
  }

  return { project, isLeader, membership };
}

// GET /api/projects/:id: sólo líder, integrantes o administrador.
async function getProject(req, res) {
  try {
    const visible = await loadVisibleProject(req, res);

    if (!visible) {
      return res;
    }

    const { project, isLeader, membership } = visible;
    const rows = await memberModel.findByProject(project.id);
    const skillsByUser = await skillModel.findByUsers(
      rows.map((member) => member.user_id)
    );
    const members = rows.map((member) => ({
      ...member,
      skills: skillsByUser[member.user_id]
    }));

    return res.status(200).json({
      project,
      members,
      permissions: {
        canManage: isLeader || req.user.role === 'admin',
        memberId: membership ? membership.id : null
      }
    });
  } catch (error) {
    return serverError(res, 'consultar el proyecto', error);
  }
}

// GET /api/projects/:id/history: bitácora del proyecto y de sus tareas,
// visible para quienes participan en él.
async function getHistory(req, res) {
  try {
    const visible = await loadVisibleProject(req, res);

    if (!visible) {
      return res;
    }

    const history = await historyModel.findByProject(visible.project.id);

    return res.status(200).json({ history });
  } catch (error) {
    return serverError(res, 'consultar el historial', error);
  }
}

function percent(part, total) {
  return total > 0 ? Math.round((part * 100) / total) : 0;
}

// GET /api/projects/:id/summary (CU-07 y CU-08): avance del proyecto y
// carga de trabajo y participación de cada integrante. Visible para
// quienes participan en el proyecto.
//   - progress: % de tareas completadas.
//   - weightedProgress: % de la complejidad total ya completada.
//   - workload: suma de la complejidad de las tareas abiertas del integrante.
//   - participation: % de la complejidad completada que aportó el integrante.
async function getSummary(req, res) {
  try {
    const visible = await loadVisibleProject(req, res);

    if (!visible) {
      return res;
    }

    const projectId = visible.project.id;
    const [tasks, workloads] = await Promise.all([
      summaryModel.countTasks(projectId),
      summaryModel.memberWorkloads(projectId)
    ]);

    return res.status(200).json({
      summary: {
        tasks,
        progress: percent(tasks.completed, tasks.total),
        weightedProgress: percent(tasks.completedComplexity, tasks.totalComplexity),
        members: workloads.map((member) => ({
          ...member,
          participation: percent(member.completedComplexity, tasks.completedComplexity)
        }))
      }
    });
  } catch (error) {
    return serverError(res, 'calcular el avance del proyecto', error);
  }
}

// PUT /api/projects/:id (RF-26): req.project lo carga el middleware
// isAuthorizedProjectLeader.
async function updateProject(req, res) {
  try {
    const { errors, value } = validateUpdateProject(req.body, req.project);

    if (errors) {
      return res.status(400).json({
        message: 'Los datos del proyecto no son válidos.',
        errors
      });
    }

    if (value.startDate !== undefined) {
      const outside = await projectModel.countTasksOutsideRange(
        req.project.id,
        value.startDate,
        value.endDate
      );

      if (outside > 0) {
        return res.status(409).json({
          message: `Hay ${outside} tarea(s) con fecha límite fuera del nuevo periodo del proyecto.`
        });
      }
    }

    const project = await projectModel.withTransaction(async (db) => {
      const updated = await projectModel.update(req.project.id, value, db);

      await historyModel.register(
        {
          entityType: 'Project',
          entityId: req.project.id,
          userId: req.user.id,
          action: 'UPDATE',
          details: { changes: value }
        },
        db
      );

      return updated;
    });

    return res.status(200).json({
      message: 'Proyecto actualizado correctamente.',
      project
    });
  } catch (error) {
    return serverError(res, 'actualizar el proyecto', error);
  }
}

// POST /api/projects/:id/members (RF-27).
async function addMember(req, res) {
  try {
    if (CLOSED_PROJECT_STATUSES.includes(req.project.status)) {
      return res.status(409).json({
        message: 'No se pueden agregar integrantes a un proyecto cerrado.'
      });
    }

    const { errors, value } = validateAddMember(req.body);

    if (errors) {
      return res.status(400).json({
        message: 'Los datos del integrante no son válidos.',
        errors
      });
    }

    const user = value.userId
      ? await userModel.findById(value.userId)
      : await userModel.findByEmail(value.email);

    if (!user) {
      return res.status(404).json({ message: 'El usuario no existe.' });
    }

    const existing = await memberModel.findByUserAndProject(
      user.id,
      req.project.id
    );

    if (existing) {
      return res.status(409).json({
        message: 'El usuario ya es integrante del proyecto.'
      });
    }

    const member = await projectModel.withTransaction(async (db) => {
      const added = await memberModel.add(
        {
          userId: user.id,
          projectId: req.project.id,
          availability: value.availability
        },
        db
      );

      await historyModel.register(
        {
          entityType: 'Project',
          entityId: req.project.id,
          userId: req.user.id,
          action: 'ADD_MEMBER',
          details: { memberId: added.id, userId: user.id }
        },
        db
      );

      await notificationModel.notifyUsers(
        [user.id],
        req.user.id,
        {
          type: 'MEMBER',
          message: `${req.user.name} te agregó al proyecto "${req.project.name}".`,
          projectId: req.project.id
        },
        db
      );

      return added;
    });

    return res.status(201).json({
      message: 'Integrante agregado correctamente.',
      member
    });
  } catch (error) {
    // La restricción UNIQUE protege ante altas simultáneas.
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        message: 'El usuario ya es integrante del proyecto.'
      });
    }

    return serverError(res, 'agregar el integrante', error);
  }
}

// DELETE /api/projects/:id/members/:memberId: el líder quita a un
// integrante; sus tareas quedan sin asignar.
async function removeMember(req, res) {
  try {
    const memberId = parseId(req.params.memberId);

    if (!memberId) {
      return res.status(400).json({
        message: 'El identificador del integrante no es válido.'
      });
    }

    const member = await memberModel.findById(memberId);

    if (!member || Number(member.project_id) !== Number(req.project.id)) {
      return res.status(404).json({
        message: 'El integrante no pertenece a este proyecto.'
      });
    }

    if (Number(member.user_id) === Number(req.project.leader_id)) {
      return res.status(409).json({
        message: 'No se puede quitar al líder del proyecto.'
      });
    }

    const unassignedTasks = await projectModel.withTransaction(async (db) => {
      const openTasks = await memberModel.countOpenTasks(member.id, db);
      const removed = await memberModel.remove(member.id, req.project.id, db);

      if (!removed) {
        return null;
      }

      await historyModel.register(
        {
          entityType: 'Project',
          entityId: req.project.id,
          userId: req.user.id,
          action: 'REMOVE_MEMBER',
          details: {
            memberId: member.id,
            userId: member.user_id,
            name: member.name,
            unassignedTasks: openTasks
          }
        },
        db
      );

      return openTasks;
    });

    if (unassignedTasks === null) {
      return res.status(404).json({
        message: 'El integrante no pertenece a este proyecto.'
      });
    }

    return res.status(200).json({
      message: 'Integrante quitado del proyecto.',
      unassignedTasks
    });
  } catch (error) {
    return serverError(res, 'quitar al integrante', error);
  }
}

// PATCH /api/projects/:id/members/:memberId: cambia la disponibilidad
// de un integrante. Puede hacerlo el líder (o un administrador) con
// cualquiera, y cada integrante con la suya.
async function updateMemberAvailability(req, res) {
  try {
    const memberId = parseId(req.params.memberId);

    if (!memberId) {
      return res.status(400).json({
        message: 'El identificador del integrante no es válido.'
      });
    }

    const visible = await loadVisibleProject(req, res);

    if (!visible) {
      return res;
    }

    const { project, isLeader, membership } = visible;
    const member = await memberModel.findById(memberId);

    if (!member || Number(member.project_id) !== Number(project.id)) {
      return res.status(404).json({
        message: 'El integrante no pertenece a este proyecto.'
      });
    }

    const canManage = isLeader || req.user.role === 'admin';
    const isSelf = membership !== null && membership.id === member.id;

    if (!canManage && !isSelf) {
      return res.status(403).json({
        message: 'Sólo el líder o el propio integrante pueden cambiar su disponibilidad.'
      });
    }

    const { errors, value } = validateAvailabilityChange(req.body);

    if (errors) {
      return res.status(400).json({
        message: 'La disponibilidad no es válida.',
        errors
      });
    }

    if (Number(member.availability) === value.availability) {
      return res.status(200).json({
        message: 'La disponibilidad no tuvo cambios.',
        member
      });
    }

    const updated = await projectModel.withTransaction(async (db) => {
      const changed = await memberModel.updateAvailability(
        member.id,
        value.availability,
        db
      );

      await historyModel.register(
        {
          entityType: 'Project',
          entityId: project.id,
          userId: req.user.id,
          action: 'UPDATE_AVAILABILITY',
          details: {
            memberId: member.id,
            name: member.name,
            from: Number(member.availability),
            to: value.availability
          }
        },
        db
      );

      return changed;
    });

    return res.status(200).json({
      message: 'Disponibilidad actualizada correctamente.',
      member: updated
    });
  } catch (error) {
    return serverError(res, 'actualizar la disponibilidad', error);
  }
}

module.exports = {
  createProject,
  listProjects,
  getProject,
  getHistory,
  getSummary,
  updateProject,
  addMember,
  updateMemberAvailability,
  removeMember
};
