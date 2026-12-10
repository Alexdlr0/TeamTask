// Comentarios en las tareas (CU-14).
// Se dibujan dentro del detalle de la tarea (#taskExtras) cada vez que
// app.js lanza el evento `tt:task-open`. Usa las utilidades que app.js
// comparte en window.TeamTask; nunca usa innerHTML con datos del usuario.
(function () {
  'use strict';

  const MAX_LENGTH = 1000;
  const CLOSED_PROJECT_STATUSES = ['Completado', 'Cancelado'];

  if (!window.TeamTask) return; // sin sesión, app.js ya redirigió al login

  const { api, el, notify, session } = window.TeamTask;
  let state = null; // { projectId, taskId, permissions, closed }

  function commentsUrl() {
    return '/api/projects/' + state.projectId + '/tasks/' + state.taskId + '/comments';
  }

  function formatDate(value) {
    return new Date(value).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
  }

  // Crea la sección la primera vez que se abre una tarea; si sólo se
  // recarga la misma tarea, conserva lo que la persona estaba escribiendo.
  function ensureSection(isSameTask) {
    const extras = document.getElementById('taskExtras');
    let section = document.getElementById('commentsSection');

    if (section && isSameTask) return section;
    if (section) section.remove();

    const textarea = el('textarea', {
      id: 'commentInput',
      rows: '3',
      maxlength: String(MAX_LENGTH),
      placeholder: 'Escribe un comentario…',
      'aria-label': 'Nuevo comentario'
    });
    const counter = el('span', { class: 'muted small', id: 'commentCounter', text: '0 / ' + MAX_LENGTH });
    const submit = el('button', { type: 'submit', class: 'btn btn-primary btn-small', id: 'commentSubmit', text: 'Comentar' });
    const form = el('form', { id: 'commentForm', class: 'comment-form', novalidate: '' }, [
      textarea,
      el('div', { class: 'comment-form-foot' }, [counter, submit])
    ]);

    textarea.addEventListener('input', () => {
      counter.textContent = textarea.value.length + ' / ' + MAX_LENGTH;
    });
    // Ctrl+Enter (o Cmd+Enter) publica.
    textarea.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      publish(textarea, submit, counter);
    });

    section = el('section', { id: 'commentsSection', class: 'comments', 'aria-labelledby': 'commentsTitle' }, [
      el('h3', { id: 'commentsTitle', class: 'subhead', text: 'Comentarios' }),
      el('ul', { id: 'commentList', class: 'comment-list' }),
      el('p', { id: 'emptyComments', class: 'muted small', text: 'Aún no hay comentarios. ¡Sé el primero!', hidden: '' }),
      el('p', { id: 'commentsClosed', class: 'muted small', text: 'El proyecto está cerrado: ya no se pueden agregar comentarios.', hidden: '' }),
      form
    ]);
    extras.appendChild(section);
    return section;
  }

  function renderComments(comments) {
    const list = document.getElementById('commentList');
    list.replaceChildren();
    document.getElementById('emptyComments').hidden = comments.length > 0;
    document.getElementById('commentsTitle').textContent =
      comments.length ? 'Comentarios (' + comments.length + ')' : 'Comentarios';

    comments.forEach((comment) => {
      const mine = comment.user_id === session.user.id;
      const head = el('div', { class: 'comment-head' }, [
        el('strong', { text: comment.user_name + (mine ? ' (tú)' : '') }),
        el('span', { class: 'muted small', text: formatDate(comment.created_at) })
      ]);

      if (mine || state.permissions.canManage) {
        const remove = el('button', {
          type: 'button',
          class: 'btn btn-ghost btn-small',
          text: 'Borrar',
          'aria-label': 'Borrar comentario de ' + comment.user_name
        });
        remove.addEventListener('click', () => removeComment(comment));
        head.appendChild(remove);
      }

      list.appendChild(el('li', { class: 'comment', dataset: { commentId: String(comment.id) } }, [
        head,
        el('p', { class: 'comment-body', text: comment.body })
      ]));
    });
  }

  async function load() {
    const taskId = state.taskId;
    const { comments } = await api(commentsUrl());
    if (!state || state.taskId !== taskId) return; // ya se abrió otra tarea
    renderComments(comments);
  }

  async function publish(textarea, submit, counter) {
    const text = textarea.value.trim();
    if (!text) {
      notify('El comentario no puede estar vacío.', true);
      return;
    }

    submit.disabled = true;
    try {
      await api(commentsUrl(), { method: 'POST', body: { body: text } });
      textarea.value = '';
      counter.textContent = '0 / ' + MAX_LENGTH;
      notify('Comentario publicado.');
      // Recarga el proyecto (historial incluido); app.js vuelve a lanzar
      // tt:task-open y este módulo recarga la lista.
      await window.TeamTask.refresh();
    } catch (err) {
      notify(err.message, true);
    } finally {
      submit.disabled = false;
    }
  }

  async function removeComment(comment) {
    if (!window.confirm('¿Borrar este comentario?')) return;
    try {
      await api(commentsUrl() + '/' + comment.id, { method: 'DELETE' });
      notify('Comentario borrado.');
      await window.TeamTask.refresh();
    } catch (err) {
      notify(err.message, true);
    }
  }

  document.addEventListener('tt:task-open', (event) => {
    const { projectId, task, permissions } = event.detail;
    const current = window.TeamTask.getCurrent();
    const isSameTask = Boolean(state) && state.taskId === task.id && state.projectId === projectId;

    state = {
      projectId: projectId,
      taskId: task.id,
      permissions: permissions,
      closed: Boolean(current) && CLOSED_PROJECT_STATUSES.includes(current.project.status)
    };

    ensureSection(isSameTask);
    document.getElementById('commentForm').hidden = state.closed;
    document.getElementById('commentsClosed').hidden = !state.closed;

    load().catch((err) => notify(err.message, true));
  });
})();
