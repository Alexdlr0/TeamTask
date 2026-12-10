USE teamtask;

-- Archivos adjuntos a las tareas (CU-15). El contenido se guarda en la
-- base de datos (máximo 2 MB por archivo, lo valida la API), así no se
-- necesita un disco persistente en el servidor. Al borrar la tarea se
-- borran sus adjuntos; un usuario con adjuntos no se puede borrar.
CREATE TABLE IF NOT EXISTS task_attachments (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    task_id INT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    file_name VARCHAR(150) NOT NULL,
    mime_type VARCHAR(50) NOT NULL,
    size_bytes INT UNSIGNED NOT NULL,
    content MEDIUMBLOB NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_attachments_task
        FOREIGN KEY (task_id) REFERENCES tasks(id)
        ON DELETE CASCADE,
    CONSTRAINT fk_attachments_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE RESTRICT,
    INDEX idx_attachments_task (task_id, created_at)
);
