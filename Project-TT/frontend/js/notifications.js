// Notificaciones y recordatorios (CU-13).
// Dibuja una campana en #notifArea con el número de avisos sin leer y un
// panel con los recordatorios de fechas límite y las notificaciones.
// Revisa si hay avisos nuevos cada 60 s mientras la pestaña está visible.
// Nunca usa innerHTML con datos del usuario.
(function () {
  'use strict';

  const POLL_MS = 60000;

  if (!window.TeamTask) return; // sin sesión, app.js ya redirigió al login

  const { api, el, notify } = window.TeamTask;
  const area = document.getElementById('notifArea');

  const count = el('span', { class: 'notif-count', id: 'notifCount', hidden: '' });
  const bell = el('button', {
    type: 'button',
    id: 'notifBtn',
    class: 'btn btn-ghost notif-btn',
    'aria-haspopup': 'true',
    'aria-expanded': 'false',
    'aria-controls': 'notifPanel',
    'aria-label': 'Notificaciones'
  }, [el('span', { 'aria-hidden': 'true', text: '🔔' }), count]);

  const readAll = el('button', { type: 'button', id: 'notifReadAll', class: 'btn btn-ghost btn-small', text: 'Marcar todas como leídas' });
  const reminderBox = el('div', { id: 'notifReminders', class: 'notif-reminders', hidden: '' });
  const list = el('ul', { id: 'notifList', class: 'notif-list' });
  const empty = el('p', { id: 'notifEmpty', class: 'muted small notif-empty', text: 'No tienes notificaciones.', hidden: '' });
  const panel = el('div', { id: 'notifPanel', class: 'notif-panel', role: 'region', 'aria-label': 'Notificaciones', hidden: '' }, [
    el('div', { class: 'notif-panel-head' }, [el('strong', { text: 'Notificaciones' }), readAll]),
    reminderBox,
    list,
    empty
  ]);

  area.classList.add('notif-area');
  area.append(bell, panel);

  function timeAgo(value) {
    const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
    if (minutes < 1) return 'hace un momento';
    if (minutes < 60) return 'hace ' + minutes + ' min';
    const hours = Math.round(minutes / 60);
    if (hours < 24) return 'hace ' + hours + ' h';
    return new Date(value).toLocaleDateString('es-MX', { dateStyle: 'medium' });
  }

  function dueText(daysLeft) {
    if (daysLeft < 0) return 'venció hace ' + -daysLeft + (daysLeft === -1 ? ' día' : ' días');
    if (daysLeft === 0) return 'vence hoy';
    if (daysLeft === 1) return 'vence mañana';
    return 'vence en ' + daysLeft + ' días';
  }

  async function openTarget(projectId, taskId) {
    close();
    try {
      await window.TeamTask.goTo(projectId, taskId);
    } catch (err) {
      notify(err.message, true);
    }
  }

  function renderReminders(reminders) {
    reminderBox.replaceChildren();
    reminderBox.hidden = reminders.length === 0;
    if (!reminders.length) return;

    reminderBox.appendChild(el('p', { class: 'notif-section', text: '⏰ Fechas límite' }));
    reminders.forEach((reminder) => {
      const overdue = reminder.days_left < 0;
      const button = el('button', {
        type: 'button',
        class: 'notif-item notif-reminder' + (overdue ? ' is-overdue' : '')
      }, [
        el('span', { class: 'notif-message', text: reminder.task_name + ' — ' + dueText(reminder.days_left) }),
        el('span', { class: 'muted small', text: reminder.project_name })
      ]);
      button.addEventListener('click', () => openTarget(reminder.project_id, reminder.task_id));
      reminderBox.appendChild(button);
    });
  }

  function renderNotifications(notifications) {
    list.replaceChildren();
    notifications.forEach((notification) => {
      const unread = notification.read_at === null;
      const button = el('button', {
        type: 'button',
        class: 'notif-item' + (unread ? ' is-unread' : ''),
        dataset: { notificationId: String(notification.id) }
      }, [
        el('span', { class: 'notif-message', text: notification.message }),
        el('span', {
          class: 'muted small',
          text: timeAgo(notification.created_at) + (notification.project_name ? ' · ' + notification.project_name : '')
        })
      ]);
      button.addEventListener('click', async () => {
        if (unread) {
          try {
            await api('/api/notifications/' + notification.id + '/read', { method: 'PATCH' });
          } catch (err) {
            notify(err.message, true);
          }
        }
        if (notification.project_id) {
          await openTarget(notification.project_id, notification.task_id);
        }
        load();
      });
      list.appendChild(el('li', {}, [button]));
    });
  }

  function renderCount(unread, reminders) {
    const total = unread + reminders;
    count.hidden = total === 0;
    count.textContent = total > 99 ? '99+' : String(total);
    bell.setAttribute('aria-label', total
      ? 'Notificaciones: ' + unread + ' sin leer, ' + reminders + ' recordatorio(s)'
      : 'Notificaciones');
    bell.classList.toggle('has-unread', total > 0);
  }

  let loading = null;
  function load() {
    if (loading) return loading; // evita consultas repetidas en paralelo
    loading = api('/api/notifications', { quiet: true })
      .then((data) => {
        renderCount(data.unread, data.reminders.length);
        renderReminders(data.reminders);
        renderNotifications(data.notifications);
        empty.hidden = data.notifications.length > 0 || data.reminders.length > 0;
        readAll.hidden = data.unread === 0;
      })
      .catch(() => {
        // Una falla temporal no debe interrumpir: se reintenta en el siguiente ciclo.
      })
      .finally(() => {
        loading = null;
      });
    return loading;
  }

  function open() {
    panel.hidden = false;
    bell.setAttribute('aria-expanded', 'true');
    load();
  }

  function close() {
    panel.hidden = true;
    bell.setAttribute('aria-expanded', 'false');
  }

  bell.addEventListener('click', (event) => {
    event.stopPropagation();
    if (panel.hidden) open();
    else close();
  });

  readAll.addEventListener('click', async () => {
    try {
      await api('/api/notifications/read-all', { method: 'POST' });
      await load();
    } catch (err) {
      notify(err.message, true);
    }
  });

  // Cierra al hacer clic fuera o con Escape.
  document.addEventListener('click', (event) => {
    if (!panel.hidden && !area.contains(event.target)) close();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden) {
      close();
      bell.focus();
    }
  });

  setInterval(() => {
    if (document.visibilityState === 'visible') load();
  }, POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') load();
  });

  load();
})();
