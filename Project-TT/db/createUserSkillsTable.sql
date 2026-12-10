USE teamtask;

-- Habilidades de cada usuario (CU-04). Sirven para recomendar responsables
-- al asignar tareas. La colación utf8mb4_unicode_ci hace que "React" y
-- "react" cuenten como la misma habilidad.
CREATE TABLE IF NOT EXISTS user_skills (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    skill VARCHAR(50) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_user_skills_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE,
    CONSTRAINT uq_user_skill UNIQUE (user_id, skill)
);
