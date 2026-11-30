-- 0003 · Expediente de Staff (RRHH): historial, evaluaciones, notas, licencias, objetivos y bitácora manual.

CREATE TABLE IF NOT EXISTS `intranet_staff_history` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `action` ENUM('onboard','promote','demote','dismiss','suspend','unsuspend','warn','department','supervisor','permissions','reset_access','reinstate') NOT NULL,
  `from_grade` SMALLINT NULL,
  `to_grade` SMALLINT NULL,
  `detail` VARCHAR(500) NULL,
  `reason` VARCHAR(1000) NOT NULL,
  `actor_id` INT UNSIGNED NOT NULL,
  `correlation_id` CHAR(36) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_staff_history_user` (`user_id`, `created_at`),
  CONSTRAINT `fk_staff_history_user` FOREIGN KEY (`user_id`) REFERENCES `intranet_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_staff_evaluations` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `evaluator_id` INT UNSIGNED NOT NULL,
  `period_label` VARCHAR(40) NOT NULL,
  `score_attitude` TINYINT UNSIGNED NOT NULL,
  `score_knowledge` TINYINT UNSIGNED NOT NULL,
  `score_activity` TINYINT UNSIGNED NOT NULL,
  `score_communication` TINYINT UNSIGNED NOT NULL,
  `comments` TEXT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_staff_eval_user` (`user_id`, `created_at`),
  CONSTRAINT `chk_staff_eval_scores` CHECK (`score_attitude` BETWEEN 1 AND 5 AND `score_knowledge` BETWEEN 1 AND 5
    AND `score_activity` BETWEEN 1 AND 5 AND `score_communication` BETWEEN 1 AND 5),
  CONSTRAINT `fk_staff_eval_user` FOREIGN KEY (`user_id`) REFERENCES `intranet_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_staff_notes` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `author_id` INT UNSIGNED NOT NULL,
  `kind` ENUM('note','warning') NOT NULL DEFAULT 'note',
  `min_grade` SMALLINT NOT NULL DEFAULT 80 COMMENT 'Grado mínimo para leerla',
  `body` TEXT NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_staff_notes_user` (`user_id`, `created_at`),
  CONSTRAINT `fk_staff_notes_user` FOREIGN KEY (`user_id`) REFERENCES `intranet_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_staff_leaves` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `type` ENUM('vacation','personal','medical','other') NOT NULL DEFAULT 'personal',
  `starts_on` DATE NOT NULL,
  `ends_on` DATE NOT NULL,
  `reason` VARCHAR(1000) NOT NULL,
  `status` ENUM('pending','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
  `reviewed_by` INT UNSIGNED NULL,
  `reviewed_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_staff_leaves_user` (`user_id`, `starts_on`),
  CONSTRAINT `chk_staff_leaves_dates` CHECK (`ends_on` >= `starts_on`),
  CONSTRAINT `fk_staff_leaves_user` FOREIGN KEY (`user_id`) REFERENCES `intranet_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_staff_objectives` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `title` VARCHAR(150) NOT NULL,
  `metric` ENUM('duty_hours','tickets_closed','custom') NOT NULL DEFAULT 'duty_hours',
  `target_value` INT UNSIGNED NOT NULL,
  `manual_progress` INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Solo para metric=custom',
  `period_start` DATE NOT NULL,
  `period_end` DATE NOT NULL,
  `created_by` INT UNSIGNED NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_staff_obj_user` (`user_id`, `period_end`),
  CONSTRAINT `fk_staff_obj_user` FOREIGN KEY (`user_id`) REFERENCES `intranet_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Bitácora propia de la intranet (inicio/fin de servicio manual o informado por el bridge).
-- Las bitácoras existentes (staff_bitacora, discord_bitacora_sessions) se leen como fuentes separadas
-- y se unifican en consulta sin duplicarlas.
CREATE TABLE IF NOT EXISTS `intranet_duty_sessions` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `source` ENUM('intranet','bridge','manual') NOT NULL DEFAULT 'intranet',
  `started_at` DATETIME(3) NOT NULL,
  `ended_at` DATETIME(3) NULL,
  `note` VARCHAR(500) NULL,
  `created_by` INT UNSIGNED NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_duty_user_start` (`user_id`, `started_at`),
  KEY `idx_duty_open` (`ended_at`),
  CONSTRAINT `fk_duty_user` FOREIGN KEY (`user_id`) REFERENCES `intranet_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
