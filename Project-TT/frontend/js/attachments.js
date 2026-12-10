// Archivos adjuntos en las tareas (CU-15).
// Se dibujan dentro del detalle de la tarea (#taskExtras), antes de los
// comentarios, cada vez que app.js lanza `tt:task-open`.
// Las descargas pasan por fetch con el token y se entregan como archivo
// (nunca se abren dentro de la app). Nunca usa innerHTML con datos.
(function () {
  'use strict';

  const MAX_BYTES = 2 * 1024 * 1024;
  const ALLOWED = ['pdf', 'png', 'jpg', 'jpeg', 'txt'];
  const CLOSED_PROJECT_STATUSES = ['Completado', 'Cancelado'];

  if (!window.TeamTask) return; // sin sesión, app.js ya redirigió al login

  const { api, el, notify, session } = window.TeamTask;
  let state = null; // { projectId, taskId, permissions, closed }

  function baseUrl() {
    return '/api/projects/' + state.projectId + '/tasks/' + state.taskId + '/attachments';
  }

  function formatSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function icon(mime) {
    if (mime === 'application/pdf') return '📄';
    if (mime.startsWith('image/')) return '🖼️';
    return '📝';
  }

  function ensureSection() {
    let section = document.getElementById('attachmentsSection');
    if (section) return section;

    const input = el('input', {
      type: 'file',
      id: 'attachmentInput',
      class: 'visually-hidden',
      accept: '.pdf,.png,.jpg,.jpeg,.txt'
    });
    const pick = el('button', { type: 'button', id: 'attachmentPick', class: 'btn btn-ghost btn-small', text: '📎 Adjuntar archivo' });

    pick.addEventListener('click', () => input.click());
    input.addEventListener('change', () => {
      const file = input.files[0];
      input.value = ''; // permite volver a elegir el mismo archivo
      if (file) uploadFile(file, pick);
    });

    section = el('section', { id: 'attachmentsSection', class: 'attachments', 'aria-labelledby': 'attachmentsTitle' }, [
      el('div', { class: 'attachments-head' }, [
        el('h3', { id: 'attachmentsTitle', class: 'subhead', text: 'Archivos' }),
        el('div', { id: 'attachmentActions', class: 'attachments-actions' }, [pick, input])
      ]),
      el('ul', { id: 'attachmentList', class: 'attachment-list' }),
      el('p', { id: 'emptyAttachments', class: 'muted small', text: 'Sin archivos. Puedes adjuntar PDF, PNG, JPG o TXT de hasta 2 MB.', hidden: '' })
    ]);

    // Antes de los comentarios, si ya están.
    document.getElementById('taskExtras').prepend(section);
    return section;
  }

  function renderAttachments(attachments, maxPerTask) {
    const list = document.getElementById('attachmentList');
    list.replaceChildren();
    document.getElementById('emptyAttachments').hidden = attachments.length > 0;
    document.getElementById('attachmentsTitle').textContent =
      attachments.length ? 'Archivos (' + attachments.length + ')' : 'Archivos';
    document.getElementById('attachmentPick').disabled = attachments.length >= maxPerTask;

    attachments.forEach((file) => {
      const download = el('button', {
        type: 'button',
        class: 'attachment-name',
        text: icon(file.mime_type) + ' ' + file.file_name,
        'aria-label': 'Descargar ' + file.file_name
      });
      download.addEventListener('click', () => downloadFile(file, download));

      const item = el('li', { class: 'attachment', dataset: { attachmentId: String(file.id) } }, [
        download,
        el('span', { class: 'muted small', text: formatSize(file.size_bytes) + ' · ' + file.user_name })
      ]);

      if (!state.closed && (file.user_id === session.user.id || state.permissions.canManage)) {
        const remove = el('button', {
          type: 'button',
          class: 'btn btn-ghost btn-small',
          text: 'Borrar',
          'aria-label': 'Borrar archivo ' + file.file_name
        });
        remove.addEventListener('click', () => removeFile(file));
        item.appendChild(remove);
      }

      list.appendChild(item);
    });
  }

  async function load() {
    const taskId = state.taskId;
    const { attachments, maxPerTask } = await api(baseUrl());
    if (!state || state.taskId !== taskId) return; // ya se abrió otra tarea
    renderAttachments(attachments, maxPerTask);
  }

  async function uploadFile(file, button) {
    const extension = file.name.includes('.') ? file.name.split('.').pop().toLowerCase() : '';
    if (!ALLOWED.includes(extension)) {
      notify('Sólo se permiten archivos PDF, PNG, JPG o TXT.', true);
      return;
    }
    if (file.size > MAX_BYTES) {
      notify('El archivo supera el máximo de 2 MB.', true);
      return;
    }

    button.disabled = true;
    button.textContent = 'Subiendo…';
    try {
      await api(baseUrl(), {
        method: 'POST',
        file: file,
        headers: { 'X-File-Name': encodeURIComponent(file.name) }
      });
      notify('Archivo adjuntado.');
      await window.TeamTask.refresh(); // actualiza también el historial
    } catch (err) {
      notify(err.message, true);
    } finally {
      button.textContent = '📎 Adjuntar archivo';
      button.disabled = false;
    }
  }

  async function downloadFile(file, button) {
    button.disabled = true;
    try {
      const blob = await api(baseUrl() + '/' + file.id, { blob: true });
      const link = el('a', { href: URL.createObjectURL(blob), download: file.file_name });
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (err) {
      notify(err.message, true);
    } finally {
      button.disabled = false;
    }
  }

  async function removeFile(file) {
    if (!window.confirm('¿Borrar el archivo "' + file.file_name + '"?')) return;
    try {
      await api(baseUrl() + '/' + file.id, { method: 'DELETE' });
      notify('Archivo borrado.');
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

    ensureSection();
    if (!isSameTask) document.getElementById('attachmentList').replaceChildren();
    document.getElementById('attachmentActions').hidden = state.closed;

    load().catch((err) => notify(err.message, true));
  });
})();
