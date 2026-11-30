-- 0005 · Integración FiveM, configuración, catálogos y extensiones de tickets/sanciones.

CREATE TABLE IF NOT EXISTS `intranet_action_queue` (
  `id` CHAR(36) NOT NULL,
  `type` VARCHAR(40) NOT NULL,
  `payload` LONGTEXT NOT NULL CHECK (JSON_VALID(`payload`)),
  `target_identifier` VARCHAR(64) NULL,
  `status` ENUM('pending','executing','completed','failed','expired') NOT NULL DEFAULT 'pending',
  `idempotency_key` CHAR(64) NOT NULL,
  `reason` VARCHAR(1000) NOT NULL,
  `requested_by` INT UNSIGNED NOT NULL,
  `attempts` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `result` LONGTEXT NULL,
  `error` VARCHAR(500) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `claimed_at` DATETIME(3) NULL,
  `finished_at` DATETIME(3) NULL,
  `expires_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_action_idempotency` (`idempotency_key`),
  KEY `idx_action_status` (`status`, `created_at`),
  KEY `idx_action_target` (`target_identifier`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_server_samples` (
  `sampled_at` DATETIME NOT NULL,
  `online` TINYINT(1) NOT NULL,
  `players` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  `max_players` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  `staff_online` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (`sampled_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Conexiones de FiveM informadas por el bridge (distintas de las sesiones de la intranet).
CREATE TABLE IF NOT EXISTS `intranet_fivem_sessions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `identifier` VARCHAR(64) NOT NULL COMMENT 'license normalizada (users.identifier)',
  `server_id` SMALLINT UNSIGNED NULL,
  `player_name` VARCHAR(100) NULL,
  `connected_at` DATETIME(3) NOT NULL,
  `disconnected_at` DATETIME(3) NULL,
  `disconnect_reason` VARCHAR(255) NULL,
  `ip_masked` VARCHAR(64) NULL,
  `ip_enc` VARCHAR(255) NULL,
  `country` CHAR(2) NULL,
  PRIMARY KEY (`id`),
  KEY `idx_fivem_sessions_identifier` (`identifier`, `connected_at`),
  KEY `idx_fivem_sessions_connected` (`connected_at`),
  KEY `idx_fivem_sessions_open` (`disconnected_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Último estado conocido del personaje informado por el bridge (para jugadores desconectados).
CREATE TABLE IF NOT EXISTS `intranet_player_last_state` (
  `identifier` VARCHAR(64) NOT NULL,
  `health` SMALLINT NULL,
  `max_health` SMALLINT NULL,
  `armor` SMALLINT NULL,
  `hunger` DECIMAL(5,2) NULL,
  `thirst` DECIMAL(5,2) NULL,
  `stress` DECIMAL(5,2) NULL,
  `is_dead` TINYINT(1) NULL,
  `recorded_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`identifier`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_settings` (
  `key` VARCHAR(80) NOT NULL,
  `value` LONGTEXT NOT NULL CHECK (JSON_VALID(`value`)),
  `updated_by` INT UNSIGNED NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Clasificación administrativa de trabajos (no se escriben facciones en el código).
CREATE TABLE IF NOT EXISTS `intranet_job_settings` (
  `job_name` VARCHAR(64) NOT NULL,
  `category` ENUM('government','emergency','business','civil','criminal','other') NOT NULL DEFAULT 'other',
  `is_organization` TINYINT(1) NOT NULL DEFAULT 0,
  `off_duty_of` VARCHAR(64) NULL COMMENT 'Trabajo base del que este trabajo es la variante fuera de servicio (verificado)',
  `logo_url` VARCHAR(255) NULL,
  `active` TINYINT(1) NOT NULL DEFAULT 1,
  `notes` VARCHAR(500) NULL,
  `updated_by` INT UNSIGNED NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`job_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_mafia_settings` (
  `source` ENUM('mrv_mafias','bm_mafias','arg_mafias') NOT NULL,
  `mafia_id` INT NOT NULL,
  `logo_url` VARCHAR(255) NULL,
  `notes` VARCHAR(1000) NULL,
  `updated_by` INT UNSIGNED NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`source`, `mafia_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Catálogo de objetos informado por ox_inventory a través del bridge (exports.ox_inventory:Items()).
CREATE TABLE IF NOT EXISTS `intranet_item_catalog` (
  `name` VARCHAR(100) NOT NULL,
  `label` VARCHAR(100) NOT NULL,
  `weight` INT NULL,
  `description` VARCHAR(500) NULL,
  `stack` TINYINT(1) NULL,
  `rarity` VARCHAR(20) NULL,
  `image` VARCHAR(255) NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Extensión del flujo de tickets (la tabla `tickets` la gestiona el bot de Discord: no se altera).
CREATE TABLE IF NOT EXISTS `intranet_ticket_meta` (
  `ticket_id` VARCHAR(60) NOT NULL COMMENT 'tickets.ticket_id',
  `workflow_status` ENUM('open','pending','assigned','in_progress','escalated','resolved','closed') NOT NULL DEFAULT 'open',
  `priority` ENUM('low','normal','high','urgent') NOT NULL DEFAULT 'normal',
  `assigned_user_id` INT UNSIGNED NULL,
  `escalation_level` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `rating` TINYINT UNSIGNED NULL,
  `resolved_at` DATETIME(3) NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`ticket_id`),
  KEY `idx_ticket_meta_status` (`workflow_status`),
  KEY `idx_ticket_meta_assignee` (`assigned_user_id`),
  CONSTRAINT `chk_ticket_rating` CHECK (`rating` IS NULL OR `rating` BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_ticket_events` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `ticket_id` VARCHAR(60) NOT NULL,
  `kind` ENUM('note','status','assign','transfer','priority','escalate','rating','reopen') NOT NULL,
  `body` TEXT NULL,
  `from_value` VARCHAR(60) NULL,
  `to_value` VARCHAR(60) NULL,
  `author_id` INT UNSIGNED NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_ticket_events_ticket` (`ticket_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Revisiones y apelaciones sobre sanciones de cualquier fuente (sin duplicar la sanción).
CREATE TABLE IF NOT EXISTS `intranet_sanction_reviews` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `source` VARCHAR(30) NOT NULL COMMENT 'bm_bans | fivem_bans | bans | sanctions | communityservice | ck_logs | users.warns',
  `source_id` VARCHAR(80) NOT NULL,
  `kind` ENUM('note','appeal','resolution','revocation_request') NOT NULL,
  `status` ENUM('open','accepted','rejected','closed') NOT NULL DEFAULT 'open',
  `body` TEXT NOT NULL,
  `author_id` INT UNSIGNED NOT NULL,
  `resolved_by` INT UNSIGNED NULL,
  `resolution` TEXT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `resolved_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  KEY `idx_sanction_reviews_ref` (`source`, `source_id`),
  KEY `idx_sanction_reviews_status` (`kind`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `intranet_settings` (`key`, `value`) VALUES
  ('security.session_ttl_hours', '12'),
  ('security.max_failed_attempts', '5'),
  ('security.lockout_minutes', '15'),
  ('security.require_mfa_min_grade', '80'),
  ('retention.connection_logs_days', '30'),
  ('retention.ip_days', '14'),
  ('retention.fivem_sessions_days', '60'),
  ('features.tickets_enabled', 'true'),
  ('features.calendar_enabled', 'true'),
  ('branding.server_name', '"Servidor FiveM"'),
  ('players.max_slots', '0');
