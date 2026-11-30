-- 0004 · Herramientas corporativas: notificaciones, comunicados, tareas, calendario, documentación, expedientes.

CREATE TABLE IF NOT EXISTS `intranet_notifications` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `type` VARCHAR(20) NOT NULL,
  `title` VARCHAR(150) NOT NULL,
  `body` VARCHAR(1000) NULL,
  `link` VARCHAR(255) NULL,
  `read_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_notifications_user` (`user_id`, `read_at`, `created_at`),
  CONSTRAINT `fk_notifications_user` FOREIGN KEY (`user_id`) REFERENCES `intranet_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_notification_preferences` (
  `user_id` INT UNSIGNED NOT NULL,
  `type` VARCHAR(20) NOT NULL,
  `in_app` TINYINT(1) NOT NULL DEFAULT 1,
  `toast` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`user_id`, `type`),
  CONSTRAINT `fk_notif_prefs_user` FOREIGN KEY (`user_id`) REFERENCES `intranet_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_announcements` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `title` VARCHAR(150) NOT NULL,
  `body` TEXT NOT NULL,
  `priority` ENUM('low','normal','high','critical') NOT NULL DEFAULT 'normal',
  `is_direction` TINYINT(1) NOT NULL DEFAULT 0,
  `audience` ENUM('all','department','min_grade') NOT NULL DEFAULT 'all',
  `department_id` INT UNSIGNED NULL,
  `min_grade` SMALLINT NULL,
  `requires_ack` TINYINT(1) NOT NULL DEFAULT 0,
  `author_id` INT UNSIGNED NOT NULL,
  `published_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `archived_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  KEY `idx_announcements_published` (`archived_at`, `published_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_announcement_reads` (
  `announcement_id` INT UNSIGNED NOT NULL,
  `user_id` INT UNSIGNED NOT NULL,
  `read_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `acknowledged_at` DATETIME(3) NULL,
  PRIMARY KEY (`announcement_id`, `user_id`),
  CONSTRAINT `fk_ann_reads_ann` FOREIGN KEY (`announcement_id`) REFERENCES `intranet_announcements` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ann_reads_user` FOREIGN KEY (`user_id`) REFERENCES `intranet_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_tasks` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `title` VARCHAR(150) NOT NULL,
  `description` TEXT NULL,
  `status` ENUM('todo','in_progress','review','done') NOT NULL DEFAULT 'todo',
  `priority` ENUM('low','medium','high','urgent') NOT NULL DEFAULT 'medium',
  `assignee_id` INT UNSIGNED NULL,
  `department_id` INT UNSIGNED NULL,
  `due_at` DATETIME(3) NULL,
  `progress` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `position` INT NOT NULL DEFAULT 0,
  `created_by` INT UNSIGNED NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `completed_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  KEY `idx_tasks_status` (`status`, `position`),
  KEY `idx_tasks_assignee` (`assignee_id`, `status`),
  CONSTRAINT `chk_tasks_progress` CHECK (`progress` <= 100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_task_comments` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `task_id` INT UNSIGNED NOT NULL,
  `author_id` INT UNSIGNED NOT NULL,
  `body` TEXT NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_task_comments_task` (`task_id`),
  CONSTRAINT `fk_task_comments_task` FOREIGN KEY (`task_id`) REFERENCES `intranet_tasks` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_calendar_events` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `title` VARCHAR(150) NOT NULL,
  `description` TEXT NULL,
  `type` ENUM('meeting','ic_event','training','evaluation','absence','activity') NOT NULL DEFAULT 'activity',
  `starts_at` DATETIME(3) NOT NULL,
  `ends_at` DATETIME(3) NULL,
  `all_day` TINYINT(1) NOT NULL DEFAULT 0,
  `location` VARCHAR(150) NULL COMMENT 'Ubicación virtual (in-game) o canal de Discord',
  `department_id` INT UNSIGNED NULL,
  `minutes` TEXT NULL COMMENT 'Acta de la reunión',
  `created_by` INT UNSIGNED NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_calendar_range` (`starts_at`, `type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_calendar_attendees` (
  `event_id` INT UNSIGNED NOT NULL,
  `user_id` INT UNSIGNED NOT NULL,
  `response` ENUM('pending','accepted','declined') NOT NULL DEFAULT 'pending',
  PRIMARY KEY (`event_id`, `user_id`),
  CONSTRAINT `fk_cal_att_event` FOREIGN KEY (`event_id`) REFERENCES `intranet_calendar_events` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_documents` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `slug` VARCHAR(120) NOT NULL,
  `title` VARCHAR(150) NOT NULL,
  `category` ENUM('manual','regulation','protocol','procedure','department','other') NOT NULL DEFAULT 'other',
  `department_id` INT UNSIGNED NULL,
  `current_version` INT UNSIGNED NOT NULL DEFAULT 1,
  `min_grade_read` SMALLINT NOT NULL DEFAULT 30,
  `min_grade_edit` SMALLINT NOT NULL DEFAULT 80,
  `archived` TINYINT(1) NOT NULL DEFAULT 0,
  `created_by` INT UNSIGNED NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_documents_slug` (`slug`),
  KEY `idx_documents_category` (`category`, `archived`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_document_versions` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `document_id` INT UNSIGNED NOT NULL,
  `version` INT UNSIGNED NOT NULL,
  `body` MEDIUMTEXT NOT NULL,
  `change_note` VARCHAR(255) NOT NULL,
  `author_id` INT UNSIGNED NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_doc_versions` (`document_id`, `version`),
  CONSTRAINT `fk_doc_versions_doc` FOREIGN KEY (`document_id`) REFERENCES `intranet_documents` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_cases` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `title` VARCHAR(150) NOT NULL,
  `subject_identifier` VARCHAR(64) NULL COMMENT 'users.identifier del jugador involucrado (opcional)',
  `subject_user_id` INT UNSIGNED NULL COMMENT 'Miembro interno involucrado (opcional)',
  `status` ENUM('open','investigating','resolved','archived') NOT NULL DEFAULT 'open',
  `confidential` TINYINT(1) NOT NULL DEFAULT 1,
  `assignee_id` INT UNSIGNED NULL,
  `summary` TEXT NOT NULL,
  `created_by` INT UNSIGNED NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_cases_status` (`status`, `updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_case_entries` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `case_id` INT UNSIGNED NOT NULL,
  `author_id` INT UNSIGNED NOT NULL,
  `body` TEXT NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_case_entries_case` (`case_id`),
  CONSTRAINT `fk_case_entries_case` FOREIGN KEY (`case_id`) REFERENCES `intranet_cases` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
