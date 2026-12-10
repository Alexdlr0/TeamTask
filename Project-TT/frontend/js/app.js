(function () {
  'use strict';

  const SESSION_KEY = 'teamtask.session';
  const LOGIN_PAGE = '/login.html';
  const TASK_STATUSES = ['Pendiente', 'En progreso', 'Bloqueada', 'Completada'];

  // ---- Sesión -------------------------------------------------------------

  function readSession() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
      return saved && saved.token && saved.expiresAt > Date.now() ? saved : null;
    } catch (err) {
      return null;
    }
  }

  function logout() {
    sessionStorage.removeItem(SESSION_KEY);
    window.location.replace(LOGIN_PAGE);
  }

  const session = readSession();

  if (!session) {
    logout();
    return;
  }

  // ---- Utilidades ---------------------------------------------------------

  const $ = (id) => document.getElementById(id);

  // Crea elementos con textContent (nunca innerHTML con datos del usuario).
  function el(tag, props, children) {
    const node = document.createElement(tag);
    Object.entries(props || {}).forEach(([key, value]) => {
      if (key === 'text') node.textContent = value;
      else if (key === 'class') node.className = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else node.setAttribute(key, value);
    });
    (children || []).forEach((child) => node.appendChild(child));
    return node;
  }

  let toastTimer;
  function notify(message, isError) {
    const box = $('globalMessage');
    box.textContent = message;
    box.classList.toggle('toast--error', Boolean(isError));
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { box.hidden = true; }, 5000);
  }

  function errorText(data, fallback) {
    if (data && Array.isArray(data.errors) && data.errors.length) {
      return data.errors.join(' ');
    }
    return (data && data.message) || fallback;
  }

  // Cliente de la API: agrega el token y cierra la sesión si expira.
  // Opciones: body (JSON), file + headers (subir bytes de un archivo) y
  // blob: true (descargar un archivo; devuelve un Blob).
  // quiet: true para consultas en segundo plano (sin barra de carga).
  async function api(path, options) {
    if (options && options.quiet) return request(path, options);

    startLoading();
    try {
      return await request(path, options);
    } finally {
      stopLoading();
    }
  }

  // Barra de carga: sólo aparece si alguna consulta tarda más de 250 ms,
  // para que no parpadee en conexiones rápidas.
  let pending = 0;
  let loadingTimer = null;
  function startLoading() {
    pending += 1;
    if (pending === 1) {
      loadingTimer = setTimeout(() => {
        $('loadingBar').hidden = false;
        document.querySelector('main').setAttribute('aria-busy', 'true');
      }, 250);
    }
  }
  function stopLoading() {
    pending -= 1;
    if (pending === 0) {
      clearTimeout(loadingTimer);
      $('loadingBar').hidden = true;
      document.querySelector('main').removeAttribute('aria-busy');
    }
  }

  async function request(path, options) {
    const opts = options || {};
    const response = await fetch(path, {
      method: opts.method || 'GET',
      headers: Object.assign(
        { Accept: opts.blob ? '*/*' : 'application/json', Authorization: 'Bearer ' + session.token },
        opts.body ? { 'Content-Type': 'application/json' } : {},
        opts.file ? { 'Content-Type': 'application/octet-stream' } : {},
        opts.headers || {}
      ),
      body: opts.file || (opts.body ? JSON.stringify(opts.body) : undefined)
    });

    if (opts.blob && response.ok) return response.blob();

    let data = {};
    try { data = await response.json(); } catch (err) { data = {}; }

    if (response.status === 401) {
      logout();
      throw new Error('Sesión expirada');
    }

    if (!response.ok) {
      const error = new Error(errorText(data, 'Ocurrió un error.'));
      error.status = response.status;
      throw error;
    }

    return data;
  }

  function formToObject(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  function todayISO(offsetDays) {
    const d = new Date();
    d.setDate(d.getDate() + (offsetDays || 0));
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
      '-' + String(d.getDate()).padStart(2, '0');
  }

  // ---- Estado -------------------------------------------------------------

  const user = session.user;
  const canCreateProjects = user.role === 'leader' || user.role === 'admin';
  let current = null; // { project, members, permissions }
  let currentTasks = [];
  let openTaskId = null; // tarea abierta en el panel de detalle

  $('currentUser').textContent = user.name;
  $('currentRole').textContent = { admin: 'Administrador', leader: 'Líder', member: 'Integrante' }[user.role] || user.role;
  $('logoutBtn').addEventListener('click', logout);
  $('newProjectPanel').hidden = !canCreateProjects;
  $('emptyProjects').textContent = canCreateProjects
    ? 'Aún no tienes proyectos. Crea el primero con el formulario "Nuevo proyecto".'
    : 'Aún no participas en ningún proyecto. Cuando un líder te agregue, aparecerá aquí.';
  $('registerPanel').hidden = user.role !== 'admin';
  $('projectStart').value = todayISO(0);
  $('projectEnd').value = todayISO(30);
  $('welcomeTitle').textContent = 'Hola, ' + user.name.split(' ')[0];
  // En pantallas angostas el contenido queda debajo de la barra lateral:
  // al abrir algo se desplaza hasta ahí para que se note el cambio.
  function revealOnMobile(id) {
    if (window.matchMedia('(max-width: 900px)').matches) {
      $(id).scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  $('homeBtn').addEventListener('click', () => {
    showHome()
      .then(() => revealOnMobile('homeView'))
      .catch((err) => notify(err.message, true));
  });

  // ---- Inicio -------------------------------------------------------------

  // Pantalla de inicio: resumen y tareas asignadas al usuario.
  async function showHome() {
    current = null;
    closeTask();
    $('projectDetail').hidden = true;
    $('homeView').hidden = false;
    document.querySelectorAll('.project-item').forEach((item) => {
      item.classList.remove('is-active');
    });

    const { tasks } = await api('/api/tasks/mine');
    const done = tasks.filter((t) => t.status === 'Completada').length;

    $('statAssigned').textContent = String(tasks.length);
    $('statOpen').textContent = String(tasks.length - done);
    $('statDone').textContent = String(done);

    const list = $('myTasks');
    list.replaceChildren();
    $('emptyMyTasks').hidden = tasks.length > 0;

    tasks.forEach((task) => {
      const item = el('button', {
        type: 'button',
        class: 'my-task' + (task.status === 'Completada' ? ' is-done' : ''),
        dataset: { taskId: String(task.id) }
      }, [
        el('span', { class: 'my-task-main' }, [
          el('strong', { text: task.name }),
          el('span', { class: 'muted small', text: task.project_name + ' · vence ' + task.deadline })
        ]),
        el('span', { class: 'my-task-tags' }, [
          el('span', { class: 'badge priority-' + task.priority.toLowerCase(), text: task.priority }),
          el('span', { class: 'badge', text: task.status })
        ])
      ]);
      item.addEventListener('click', () => {
        openProject(task.project_id)
          .then(() => openTask(task.id))
          .catch((err) => notify(err.message, true));
      });
      list.appendChild(el('li', {}, [item]));
    });
  }

  // ---- Proyectos ----------------------------------------------------------

  async function loadProjects(selectId) {
    const { projects } = await api('/api/projects');
    const list = $('projectList');
    list.replaceChildren();
    $('emptyProjects').hidden = projects.length > 0;
    $('statProjects').textContent = String(projects.length);

    projects.forEach((project) => {
      const button = el('button', {
        type: 'button',
        class: 'project-item',
        dataset: { projectId: String(project.id) }
      }, [
        el('strong', { text: project.name }),
        el('span', { class: 'muted', text: project.status })
      ]);
      button.addEventListener('click', () => {
        openProject(project.id)
          .then(() => revealOnMobile('projectDetail'))
          .catch((err) => notify(err.message, true));
      });
      list.appendChild(el('li', {}, [button]));
    });

    if (selectId) await openProject(selectId);
  }

  async function openProject(projectId) {
    const [detail, tasksResponse, historyResponse, summaryResponse] = await Promise.all([
      api('/api/projects/' + projectId),
      api('/api/projects/' + projectId + '/tasks'),
      api('/api/projects/' + projectId + '/history'),
      api('/api/projects/' + projectId + '/summary')
    ]);

    // Al cambiar de proyecto se cierran el detalle y los formularios.
    if (!current || current.project.id !== detail.project.id) {
      openTaskId = null;
      $('projectEditForm').hidden = true;
    }
    current = detail;

    document.querySelectorAll('.project-item').forEach((item) => {
      item.classList.toggle('is-active', item.dataset.projectId === String(projectId));
    });

    const { project, members, permissions } = detail;
    $('homeView').hidden = true;
    $('projectDetail').hidden = false;
    $('detailName').textContent = project.name;
    $('detailDescription').textContent = project.description || '';
    $('detailStatus').textContent = project.status;
    $('detailDates').textContent = 'Del ' + project.start_date + ' al ' + project.end_date;
    $('memberForm').hidden = !permissions.canManage;
    $('newTaskPanel').hidden = !permissions.canManage;
    $('editProjectBtn').hidden = !permissions.canManage;
    $('taskDeadline').min = project.start_date;
    $('taskDeadline').max = project.end_date;
    $('editTaskDeadline').max = project.end_date;

    renderMembers(members, project, permissions);
    renderSummary(summaryResponse.summary);
    renderTasks(tasksResponse.tasks);
    renderHistory(historyResponse.history);

    // Tras recargar, el detalle abierto se actualiza (o se cierra si la
    // tarea ya no existe).
    if (openTaskId !== null) openTask(openTaskId, { keepForm: true });
  }

  function renderMembers(members, project, permissions) {
    const memberList = $('memberList');
    memberList.replaceChildren();

    members.forEach((member) => {
      const isLeader = member.user_id === project.leader_id;
      const canEditAvailability = permissions.canManage || member.id === permissions.memberId;
      const availability = Math.round(Number(member.availability));

      let availabilityNode;
      if (canEditAvailability) {
        const input = el('input', {
          type: 'number',
          min: '0',
          max: '100',
          step: '5',
          value: String(availability),
          class: 'availability-input',
          'aria-label': 'Disponibilidad de ' + member.name + ' (%)'
        });
        input.addEventListener('change', () => changeAvailability(member, input));
        availabilityNode = el('label', { class: 'availability' }, [
          input,
          el('span', { class: 'muted small', text: '% disponible' })
        ]);
      } else {
        availabilityNode = el('span', { class: 'muted small', text: availability + '% disponible' });
      }

      const skills = el('ul', { class: 'chips chips--small', 'aria-label': 'Habilidades de ' + member.name },
        (member.skills || []).map((skill) => el('li', { class: 'chip', text: skill })));

      const info = el('div', { class: 'member-info' }, [
        el('span', { class: 'member-name', text: member.name + (isLeader ? ' (líder)' : '') }),
        el('span', { class: 'muted small', text: member.email }),
        skills
      ]);
      const actions = el('div', { class: 'member-actions' }, [availabilityNode]);
      const item = el('li', { dataset: { memberId: String(member.id) } }, [info, actions]);

      if (permissions.canManage && !isLeader) {
        const remove = el('button', {
          type: 'button',
          class: 'btn btn-ghost btn-small',
          text: 'Quitar',
          'aria-label': 'Quitar a ' + member.name + ' del proyecto'
        });
        remove.addEventListener('click', () => removeMember(member));
        actions.appendChild(remove);
      }

      memberList.appendChild(item);
    });
  }

  // ---- Avance y carga de trabajo -----------------------------------------

  function renderSummary(summary) {
    const { tasks } = summary;

    $('progressValue').textContent = summary.progress + '%';
    $('progressText').textContent = tasks.total === 0
      ? 'Aún no hay tareas en este proyecto.'
      : tasks.completed + ' de ' + tasks.total + ' tareas completadas · ' +
        summary.weightedProgress + '% de la complejidad total';
    $('progressFill').style.width = summary.progress + '%';
    $('progressBar').setAttribute('aria-valuenow', String(summary.progress));

    const counts = $('statusCounts');
    counts.replaceChildren();
    [
      ['Pendiente', tasks.pending, 'pending'],
      ['En progreso', tasks.inProgress, 'progress'],
      ['Bloqueada', tasks.blocked, 'blocked'],
      ['Completada', tasks.completed, 'done']
    ].forEach(([label, value, key]) => {
      counts.appendChild(el('li', { class: 'status-count status-count--' + key }, [
        el('strong', { text: String(value) }),
        el('span', { text: label })
      ]));
    });

    const alerts = [];
    if (tasks.overdue > 0) alerts.push(tasks.overdue + ' tarea(s) vencida(s)');
    if (tasks.unassigned > 0) alerts.push(tasks.unassigned + ' tarea(s) abierta(s) sin responsable');
    $('progressAlerts').hidden = alerts.length === 0;
    $('progressAlerts').textContent = alerts.length ? '⚠ ' + alerts.join(' · ') : '';

    const list = $('workloadList');
    list.replaceChildren();
    const maxWorkload = Math.max(10, ...summary.members.map((m) => m.workload));

    summary.members.forEach((member) => {
      const fill = el('div', { class: 'workload-fill' + (member.workload > member.availability / 10 ? ' is-high' : '') });
      fill.style.width = Math.round((member.workload * 100) / maxWorkload) + '%';

      list.appendChild(el('li', { dataset: { memberId: String(member.memberId) } }, [
        el('div', { class: 'workload-head' }, [
          el('strong', { text: member.name }),
          el('span', {
            class: 'muted small',
            text: member.workload + ' pts · ' + member.openTasks + ' abierta(s) · ' +
              member.completedTasks + ' completada(s) · participación ' + member.participation + '%'
          })
        ]),
        el('div', {
          class: 'workload-bar',
          role: 'img',
          'aria-label': 'Carga de ' + member.name + ': ' + member.workload + ' puntos'
        }, [fill])
      ]));
    });
  }

  async function changeAvailability(member, input) {
    const value = Number(input.value);
    if (input.value === '' || !Number.isFinite(value) || value < 0 || value > 100) {
      notify('La disponibilidad debe ser un número entre 0 y 100.', true);
      input.value = String(Math.round(Number(member.availability)));
      return;
    }

    try {
      const result = await api('/api/projects/' + current.project.id + '/members/' + member.id, {
        method: 'PATCH',
        body: { availability: value }
      });
      notify(result.message || 'Disponibilidad actualizada correctamente.');
    } catch (err) {
      notify(err.message, true);
    }
    await refresh();
  }

  // ---- Mis habilidades ----------------------------------------------------

  let mySkills = [];

  function renderMySkills() {
    const list = $('skillList');
    list.replaceChildren();
    $('emptySkills').hidden = mySkills.length > 0;

    mySkills.forEach((skill) => {
      const remove = el('button', {
        type: 'button',
        class: 'chip-remove',
        text: '×',
        'aria-label': 'Quitar habilidad ' + skill
      });
      remove.addEventListener('click', () => {
        saveSkills(mySkills.filter((s) => s !== skill)).catch((err) => notify(err.message, true));
      });
      list.appendChild(el('li', { class: 'chip' }, [el('span', { text: skill }), remove]));
    });
  }

  async function loadMySkills() {
    const { skills } = await api('/api/users/me/skills');
    mySkills = skills;
    renderMySkills();
  }

  async function saveSkills(skills) {
    const result = await api('/api/users/me/skills', { method: 'PUT', body: { skills: skills } });
    mySkills = result.skills;
    renderMySkills();
    // Las habilidades se ven también en la lista de integrantes.
    if (current) await refresh();
  }

  async function removeMember(member) {
    const ok = window.confirm(
      '¿Quitar a ' + member.name + ' del proyecto? Sus tareas abiertas quedarán sin asignar.'
    );
    if (!ok) return;

    try {
      const result = await api('/api/projects/' + current.project.id + '/members/' + member.id, {
        method: 'DELETE'
      });
      notify(result.unassignedTasks > 0
        ? member.name + ' ya no está en el proyecto. ' + result.unassignedTasks + ' tarea(s) quedaron sin asignar.'
        : member.name + ' ya no está en el proyecto.');
    } catch (err) {
      notify(err.message, true);
    }
    await refresh();
  }

  // Texto legible para cada acción registrada en la bitácora.
  function describeChange(entry) {
    const details = entry.details || {};
    const task = entry.task_name ? '"' + entry.task_name + '"' : 'una tarea';

    switch (entry.action) {
      case 'CREATE':
        return entry.entity_type === 'Task'
          ? 'creó la tarea ' + task
          : 'creó el proyecto';
      case 'UPDATE':
        return entry.entity_type === 'Task'
          ? 'editó la tarea ' + task + changedFields(details.changes)
          : 'actualizó los datos del proyecto';
      case 'COMMENT':
        return 'comentó en la tarea ' + task;
      case 'ATTACH':
        return 'adjuntó "' + details.fileName + '" en la tarea ' + task;
      case 'DELETE_ATTACHMENT':
        return 'borró el archivo "' + details.fileName + '" de la tarea ' + task;
      case 'DELETE_COMMENT':
        return 'borró un comentario' + (details.author ? ' de ' + details.author : '') + ' en la tarea ' + task;
      case 'DELETE_TASK':
        return 'borró la tarea "' + (details.name || '') + '"';
      case 'ADD_MEMBER': {
        const added = current.members.find((m) => m.user_id === details.userId);
        return added
          ? 'agregó a ' + added.name + ' al proyecto'
          : 'agregó un integrante al proyecto';
      }
      case 'UPDATE_AVAILABILITY':
        return 'cambió la disponibilidad de ' + (details.name || 'un integrante') +
          ' de ' + Math.round(details.from) + '% a ' + Math.round(details.to) + '%';
      case 'REMOVE_MEMBER':
        return 'quitó a ' + (details.name || 'un integrante') + ' del proyecto' +
          (details.unassignedTasks ? ' (' + details.unassignedTasks + ' tarea(s) sin asignar)' : '');
      case 'ASSIGN':
        return 'asignó la tarea ' + task + ' a ' + memberName(details.to);
      case 'UPDATE_STATUS':
        return 'cambió ' + task + ' de "' + details.from + '" a "' + details.to + '"' +
          (details.reason ? ' (' + details.reason + ')' : '');
      default:
        return entry.action;
    }
  }

  function renderHistory(history) {
    const list = $('historyList');
    list.replaceChildren();
    $('emptyHistory').hidden = history.length > 0;

    history.forEach((entry) => {
      const when = new Date(entry.change_date).toLocaleString('es-MX');
      list.appendChild(el('li', { dataset: { action: entry.action } }, [
        el('span', {}, [
          el('strong', { text: entry.user_name }),
          document.createTextNode(' ' + describeChange(entry))
        ]),
        el('span', { class: 'muted small', text: when })
      ]));
    });
  }

  const FIELD_LABELS = {
    name: 'nombre',
    description: 'descripción',
    priority: 'prioridad',
    complexity: 'complejidad',
    deadline: 'fecha límite'
  };

  function changedFields(changes) {
    const fields = Object.keys(changes || {}).map((key) => FIELD_LABELS[key] || key);
    return fields.length ? ' (' + fields.join(', ') + ')' : '';
  }

  function memberName(memberId) {
    if (memberId === null || memberId === undefined) return 'Sin asignar';
    const member = current.members.find((m) => m.id === memberId);
    return member ? member.name : 'un integrante que ya no está';
  }

  function renderTasks(tasks) {
    currentTasks = tasks;
    const rows = $('taskRows');
    rows.replaceChildren();
    $('emptyTasks').hidden = tasks.length > 0;

    const { canManage, memberId } = current.permissions;
    $('emptyTasks').textContent = canManage
      ? 'Este proyecto aún no tiene tareas. Crea la primera con el formulario "Nueva tarea".'
      : 'Este proyecto aún no tiene tareas. Cuando el líder las cree aparecerán aquí.';

    tasks.forEach((task) => {
      // Responsable: el líder puede asignar; los demás sólo lo ven.
      let assigneeCell;
      if (canManage && task.status !== 'Completada') {
        const select = el('select', { 'aria-label': 'Responsable de ' + task.name, class: 'assign-select' });
        select.appendChild(el('option', { value: '', text: 'Sin asignar' }));
        current.members.forEach((m) => {
          const option = el('option', { value: String(m.id), text: m.name });
          if (m.id === task.assigned_to) option.selected = true;
          select.appendChild(option);
        });
        select.addEventListener('change', () => assignTask(task, select));
        assigneeCell = el('td', {}, [select]);
      } else {
        assigneeCell = el('td', { text: memberName(task.assigned_to) });
      }

      // Estado: lo cambian el líder o el integrante asignado.
      let statusCell;
      if (canManage || (memberId !== null && task.assigned_to === memberId)) {
        const select = el('select', { 'aria-label': 'Estado de ' + task.name, class: 'status-select' });
        TASK_STATUSES.forEach((status) => {
          const option = el('option', { value: status, text: status });
          if (status === task.status) option.selected = true;
          select.appendChild(option);
        });
        select.addEventListener('change', () => changeStatus(task, select));
        statusCell = el('td', {}, [select]);
      } else {
        statusCell = el('td', {}, [el('span', { class: 'badge', text: task.status })]);
      }

      const openButton = el('button', {
        type: 'button',
        class: 'task-link',
        text: task.name,
        'aria-label': 'Ver detalle de ' + task.name
      });
      openButton.addEventListener('click', () => openTask(task.id));

      const nameCell = el('td', {}, [
        openButton,
        el('div', { class: 'muted small clamp', text: task.description })
      ]);
      if (task.status === 'Bloqueada' && task.blocked_reason) {
        nameCell.appendChild(el('div', { class: 'blocked small', text: 'Bloqueada: ' + task.blocked_reason }));
      }

      const row = el('tr', {
        class: task.id === openTaskId ? 'is-open' : '',
        dataset: { taskId: String(task.id) }
      }, [
        nameCell,
        el('td', {}, [el('span', { class: 'badge priority-' + task.priority.toLowerCase(), text: task.priority })]),
        el('td', { text: String(task.complexity) }),
        el('td', { text: task.deadline }),
        assigneeCell,
        statusCell
      ]);
      // En celular la tabla se muestra como tarjetas; cada dato lleva su
      // etiqueta (ver table.tasks en app.css).
      ['Tarea', 'Prioridad', 'Complejidad', 'Fecha límite', 'Responsable', 'Estado']
        .forEach((label, index) => row.children[index].setAttribute('data-label', label));
      rows.appendChild(row);
    });
  }

  // ---- Detalle de tarea ---------------------------------------------------

  function openTask(taskId, options) {
    const task = currentTasks.find((t) => t.id === taskId);
    if (!task) {
      closeTask();
      return;
    }

    const isNew = openTaskId !== taskId;
    openTaskId = taskId;
    document.querySelectorAll('#taskRows tr').forEach((row) => {
      row.classList.toggle('is-open', row.dataset.taskId === String(taskId));
    });

    renderTaskDetail(task, Boolean(options && options.keepForm) && !isNew);
    if (isNew) $('taskDetail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function closeTask() {
    openTaskId = null;
    $('taskDetail').hidden = true;
    $('taskEditForm').hidden = true;
    $('taskExtras').replaceChildren();
    document.querySelectorAll('#taskRows tr.is-open').forEach((row) => row.classList.remove('is-open'));
  }

  function renderTaskDetail(task, keepForm) {
    const { canManage } = current.permissions;
    const closed = ['Completado', 'Cancelado'].includes(current.project.status);

    $('taskDetail').hidden = false;
    $('taskDetailName').textContent = task.name;
    $('taskDetailDescription').textContent = task.description;
    $('editTaskBtn').hidden = !canManage || closed;
    $('deleteTaskBtn').hidden = !canManage;
    if (!keepForm) $('taskEditForm').hidden = true;

    const fields = [
      ['Estado', task.status],
      ['Prioridad', task.priority],
      ['Complejidad', String(task.complexity) + ' / 10'],
      ['Fecha límite', task.deadline],
      ['Responsable', memberName(task.assigned_to)]
    ];
    if (task.status === 'Bloqueada' && task.blocked_reason) {
      fields.push(['Motivo del bloqueo', task.blocked_reason]);
    }

    const list = $('taskDetailFields');
    list.replaceChildren();
    fields.forEach(([label, value]) => {
      list.appendChild(el('div', {}, [el('dt', { text: label }), el('dd', { text: value })]));
    });

    const canRecommend = canManage && !closed && task.status !== 'Completada';
    $('taskRecommend').hidden = !canRecommend;
    if (canRecommend) {
      loadRecommendations(task).catch((err) => notify(err.message, true));
    }

    // Punto de extensión: otros módulos (comentarios, notificaciones,
    // adjuntos) dibujan su contenido en #taskExtras al recibir este evento.
    document.dispatchEvent(new CustomEvent('tt:task-open', {
      detail: { projectId: current.project.id, task: task, permissions: current.permissions }
    }));
  }

  async function loadRecommendations(task) {
    const list = $('recommendList');
    list.replaceChildren(el('li', { class: 'muted small', text: 'Calculando…' }));

    const result = await api('/api/projects/' + current.project.id + '/tasks/' + task.id + '/recommendations');
    if (openTaskId !== task.id) return; // el usuario ya abrió otra tarea

    list.replaceChildren();
    result.recommendations.slice(0, 3).forEach((rec, index) => {
      const isCurrent = rec.memberId === task.assigned_to;
      const action = isCurrent
        ? el('span', { class: 'badge', text: 'Responsable actual' })
        : el('button', {
          type: 'button',
          class: index === 0 ? 'btn btn-primary btn-small' : 'btn btn-ghost btn-small',
          text: 'Asignar',
          'aria-label': 'Asignar a ' + rec.name
        });

      if (!isCurrent) {
        action.addEventListener('click', async () => {
          action.disabled = true;
          try {
            await api('/api/projects/' + current.project.id + '/tasks/' + task.id + '/assign', {
              method: 'PATCH',
              body: { memberId: rec.memberId }
            });
            notify('Tarea asignada a ' + rec.name + '.');
          } catch (err) {
            notify(err.message, true);
          }
          await refresh();
        });
      }

      list.appendChild(el('li', { class: index === 0 ? 'is-best' : '' }, [
        el('div', { class: 'recommend-info' }, [
          el('strong', { text: (index === 0 ? '⭐ ' : '') + rec.name }),
          el('span', { class: 'muted small', text: rec.available ? rec.reason : 'Sin disponibilidad · ' + rec.reason })
        ]),
        action
      ]));
    });

    if (result.recommendations.length === 0) {
      list.appendChild(el('li', { class: 'muted small', text: 'Agrega integrantes al proyecto para recibir recomendaciones.' }));
    }
  }

  function startTaskEdit() {
    const task = currentTasks.find((t) => t.id === openTaskId);
    if (!task) return;
    $('editTaskName').value = task.name;
    $('editTaskDescription').value = task.description;
    $('editTaskPriority').value = task.priority;
    $('editTaskComplexity').value = String(task.complexity);
    $('editTaskDeadline').value = task.deadline;
    $('taskEditForm').hidden = false;
    $('editTaskName').focus();
  }

  async function deleteOpenTask() {
    const task = currentTasks.find((t) => t.id === openTaskId);
    if (!task) return;
    if (!window.confirm('¿Borrar la tarea "' + task.name + '"? Esta acción no se puede deshacer.')) return;

    try {
      await api('/api/projects/' + current.project.id + '/tasks/' + task.id, { method: 'DELETE' });
      closeTask();
      notify('Tarea borrada.');
    } catch (err) {
      notify(err.message, true);
    }
    await refresh();
  }

  $('closeTaskBtn').addEventListener('click', closeTask);
  $('editTaskBtn').addEventListener('click', startTaskEdit);
  $('cancelTaskEditBtn').addEventListener('click', () => { $('taskEditForm').hidden = true; });
  $('deleteTaskBtn').addEventListener('click', () => { deleteOpenTask(); });

  // ---- Editar proyecto ----------------------------------------------------

  $('editProjectBtn').addEventListener('click', () => {
    const { project } = current;
    $('editProjectName').value = project.name;
    $('editProjectDescription').value = project.description || '';
    $('editProjectStart').value = project.start_date;
    $('editProjectEnd').value = project.end_date;
    $('editProjectStatus').value = project.status;
    $('projectEditForm').hidden = false;
    $('editProjectName').focus();
  });
  $('cancelProjectEditBtn').addEventListener('click', () => { $('projectEditForm').hidden = true; });

  async function refresh() {
    if (!current) return;
    try {
      await openProject(current.project.id);
    } catch (err) {
      notify(err.message, true);
    }
  }

  async function assignTask(task, select) {
    if (!select.value) {
      select.value = task.assigned_to ? String(task.assigned_to) : '';
      return;
    }
    try {
      await api('/api/projects/' + current.project.id + '/tasks/' + task.id + '/assign', {
        method: 'PATCH',
        body: { memberId: Number(select.value) }
      });
      notify('Tarea asignada correctamente.');
    } catch (err) {
      notify(err.message, true);
    }
    await refresh();
  }

  async function changeStatus(task, select) {
    const body = { status: select.value };
    if (select.value === 'Bloqueada') {
      const reason = window.prompt('¿Por qué está bloqueada la tarea?');
      if (!reason) { select.value = task.status; return; }
      body.reason = reason;
    }
    try {
      await api('/api/projects/' + current.project.id + '/tasks/' + task.id + '/status', {
        method: 'PATCH',
        body: body
      });
      notify('Estado actualizado.');
    } catch (err) {
      notify(err.message, true);
    }
    await refresh();
  }

  // ---- Formularios --------------------------------------------------------

  function handleSubmit(form, action) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await action(formToObject(form));
      } catch (err) {
        notify(err.message, true);
      } finally {
        button.disabled = false;
      }
    });
  }

  handleSubmit($('projectForm'), async (data) => {
    const { project } = await api('/api/projects', { method: 'POST', body: data });
    $('projectForm').reset();
    $('projectStart').value = todayISO(0);
    $('projectEnd').value = todayISO(30);
    notify('Proyecto creado correctamente.');
    await loadProjects(project.id);
  });

  handleSubmit($('memberForm'), async (data) => {
    await api('/api/projects/' + current.project.id + '/members', {
      method: 'POST',
      body: { email: data.email, availability: Number(data.availability) }
    });
    $('memberForm').reset();
    notify('Integrante agregado correctamente.');
    await refresh();
  });

  handleSubmit($('taskForm'), async (data) => {
    await api('/api/projects/' + current.project.id + '/tasks', {
      method: 'POST',
      body: {
        name: data.name,
        description: data.description,
        priority: data.priority,
        complexity: Number(data.complexity),
        deadline: data.deadline
      }
    });
    $('taskForm').reset();
    notify('Tarea creada correctamente.');
    await refresh();
  });

  handleSubmit($('taskEditForm'), async (data) => {
    const result = await api('/api/projects/' + current.project.id + '/tasks/' + openTaskId, {
      method: 'PUT',
      body: {
        name: data.name,
        description: data.description,
        priority: data.priority,
        complexity: Number(data.complexity),
        deadline: data.deadline
      }
    });
    $('taskEditForm').hidden = true;
    notify(result.message || 'Tarea actualizada correctamente.');
    await refresh();
  });

  handleSubmit($('projectEditForm'), async (data) => {
    await api('/api/projects/' + current.project.id, {
      method: 'PUT',
      body: {
        name: data.name,
        description: data.description,
        start_date: data.start_date,
        end_date: data.end_date,
        status: data.status
      }
    });
    $('projectEditForm').hidden = true;
    notify('Proyecto actualizado correctamente.');
    await loadProjects(current.project.id);
  });

  handleSubmit($('skillForm'), async (data) => {
    const skill = (data.skill || '').trim().replace(/\s+/g, ' ');
    if (!skill) return;
    const repeated = mySkills.some((s) => s.toLocaleLowerCase('es') === skill.toLocaleLowerCase('es'));
    if (repeated) {
      $('skillForm').reset();
      notify('Ya tienes registrada la habilidad "' + skill + '".');
      return;
    }
    await saveSkills(mySkills.concat(skill));
    $('skillForm').reset();
    notify('Habilidad agregada.');
  });

  // ---- Mi cuenta: cambiar contraseña ---------------------------------------

  $('accountEmail').textContent = 'Sesión iniciada como ' + user.email;

  handleSubmit($('passwordForm'), async (data) => {
    if (!data.currentPassword || !data.newPassword) {
      notify('Escribe tu contraseña actual y la nueva.', true);
      return;
    }
    if (data.newPassword.length < 8) {
      notify('La nueva contraseña debe tener al menos 8 caracteres.', true);
      return;
    }
    if (data.newPassword !== data.confirmPassword) {
      notify('La confirmación no coincide con la nueva contraseña.', true);
      $('confirmPassword').focus();
      return;
    }
    await api('/api/users/me/password', {
      method: 'PUT',
      body: { currentPassword: data.currentPassword, newPassword: data.newPassword }
    });
    $('passwordForm').reset();
    $('passwordDetails').open = false;
    notify('Contraseña actualizada. Úsala la próxima vez que inicies sesión.');
  });

  handleSubmit($('registerForm'), async (data) => {
    await api('/api/users/register', { method: 'POST', body: data });
    $('registerForm').reset();
    notify('Usuario registrado correctamente.');
  });

  // Utilidades compartidas con los demás módulos del panel
  // (comments.js, notifications.js, ...).
  window.TeamTask = Object.freeze({
    api: api,
    el: el,
    notify: notify,
    session: session,
    $: $,
    refresh: refresh,
    getCurrent: () => current,
    // Abre un proyecto y, si se indica, una de sus tareas.
    goTo: async (projectId, taskId) => {
      await openProject(projectId);
      if (taskId) openTask(taskId);
      else revealOnMobile('projectDetail');
    }
  });

  // ---- Inicio -------------------------------------------------------------

  loadProjects()
    .then(showHome)
    .catch((err) => notify(err.message, true));
  loadMySkills().catch((err) => notify(err.message, true));
})();
