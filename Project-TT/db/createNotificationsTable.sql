USE teamtask;

-- Notificaciones dentro de la app (CU-13): asignaciones, cambios de estado,
-- comentarios y altas en proyectos. Los recordatorios de fechas límite no
-- se guardan aquí: se calculan al consultar.
CREATE TABLE IF NOT EXISTS notifications (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    type VARCHAR(30) NOT NULL,
    message VARCHAR(255) NOT NULL,
    project_id INT UNSIGNED NULL,
    task_id INT UNSIGNED NULL,
    read_at TIMESTAMP NULL DEFAULT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_notifications_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE,
    CONSTRAINT fk_notifications_project
        FOREIGN KEY (project_id) REFERENCES projects(id)
        ON DELETE CASCADE,
    CONSTRAINT fk_notifications_task
        FOREIGN KEY (task_id) REFERENCES tasks(id)
        ON DELETE SET NULL,
    INDEX idx_notifications_user (user_id, read_at, created_at)
);
