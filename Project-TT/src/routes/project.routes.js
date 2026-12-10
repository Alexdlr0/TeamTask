
const express = require('express');
const projectController = require('../controllers/project.controller');
const { authenticateToken } = require('../middleware/auth.middleware');
const {
  canCreateProject,
  isAuthorizedProjectLeader
} = require('../middleware/projectAuth.middleware');

const router = express.Router();

router.use(authenticateToken);

router.get('/', projectController.listProjects);

router.post('/', canCreateProject, projectController.createProject);

router.get('/:id', projectController.getProject);

router.get('/:id/history', projectController.getHistory);

router.get('/:id/summary', projectController.getSummary);

router.put(
  '/:id',
  isAuthorizedProjectLeader,
  projectController.updateProject
);

router.post(
  '/:id/members',
  isAuthorizedProjectLeader,
  projectController.addMember
);

// Disponibilidad: el permiso (líder o el propio integrante) se revisa
// en el controlador.
router.patch(
  '/:id/members/:memberId',
  projectController.updateMemberAvailability
);

router.delete(
  '/:id/members/:memberId',
  isAuthorizedProjectLeader,
  projectController.removeMember
);

module.exports = router;
