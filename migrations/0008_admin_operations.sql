-- 0008 · Operaciones administrativas integradas con FiveM:
--   códigos VIP con canje IC, reportes en tiempo real, movimientos de coins, prisión, entregas de vehículos,
--   cambios de rango IC del Staff, historial de mafias y cola de notificaciones de Discord.
-- Solo crea tablas nuevas `intranet_*` (no modifica tablas de FiveM). Reversión: ver 0008_admin_operations.down.sql.

-- ── Códigos VIP ─────────────────────────────────────────────────────────────────────
-- El código en claro NUNCA se guarda: solo su HMAC-SHA256 (CODE_HASH_SECRET) y los últimos 4 caracteres.
CREATE TABLE IF NOT EXISTS `intranet_vip_codes` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code_hash` CHAR(64) NOT NULL,
  `code_hint` VARCHAR(8) NOT NULL COMMENT 'Últimos caracteres, para identificarlo sin exponerlo',
  `batch_id` CHAR(36) NOT NULL,
  `category` VARCHAR(40) NOT NULL,
  `reward` LONGTEXT NOT NULL CHECK (JSON_VALID(`reward`)),
  `max_uses` INT UNSIGNED NOT NULL DEFAULT 1,
  `uses` INT UNSIGNED NOT NULL DEFAULT 0,
  `per_player_limit` INT UNSIGNED NOT NULL DEFAULT 1,
  `starts_at` DATETIME(3) NULL,
  `expires_at` DATETIME(3) NULL,
  `status` ENUM('active','disabled','revoked') NOT NULL DEFAULT 'active',
  `note` VARCHAR(255) NULL,
  `created_by` INT UNSIGNED NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `status_changed_by` INT UNSIGNED NULL,
  `status_reason` VARCHAR(500) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_vip_code_hash` (`code_hash`),
  KEY `idx_vip_codes_batch` (`batch_id`),
  KEY `idx_vip_codes_status` (`status`, `expires_at`),
  KEY `idx_vip_codes_category` (`category`),
  CONSTRAINT `chk_vip_uses` CHECK (`uses` <= `max_uses`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Canjes: `reserved` mientras FiveM entrega la recompensa; `completed` o `failed` (el uso se devuelve) al confirmar.
CREATE TABLE IF NOT EXISTS `intranet_vip_redemptions` (
  `id` CHAR(36) NOT NULL,
  `code_id` BIGINT UNSIGNED NOT NULL,
  `identifier` VARCHAR(64) NOT NULL,
  `character_name` VARCHAR(100) NULL,
  `server_id` SMALLINT UNSIGNED NULL,
  `status` ENUM('reserved','completed','failed','uncertain') NOT NULL DEFAULT 'reserved' COMMENT 'uncertain = entrega interrumpida: verificar en el juego',
  `reward` LONGTEXT NOT NULL CHECK (JSON_VALID(`reward`)),
  `result` LONGTEXT NULL CHECK (`result` IS NULL OR JSON_VALID(`result`)),
  `error` VARCHAR(500) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `finished_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  KEY `idx_vip_red_code` (`code_id`, `status`),
  KEY `idx_vip_red_identifier` (`identifier`, `created_at`),
  KEY `idx_vip_red_status` (`status`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── Reportes ────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS `intranet_reports` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `external_key` VARCHAR(80) NOT NULL COMMENT 'Id del reporte en el recurso + arranque del servidor (único)',
  `external_id` INT UNSIGNED NULL COMMENT 'Id en memoria del recurso de reportes',
  `reporter_identifier` VARCHAR(64) NULL,
  `reporter_name` VARCHAR(100) NULL,
  `character_name` VARCHAR(100) NULL,
  `reporter_server_id` SMALLINT UNSIGNED NULL,
  `category` VARCHAR(60) NULL,
  `message` TEXT NOT NULL,
  `status` ENUM('pending','in_progress','resolved','closed') NOT NULL DEFAULT 'pending',
  `assigned_to` INT UNSIGNED NULL,
  `ingame_staff_name` VARCHAR(100) NULL COMMENT 'Staff que lo atendió desde el juego',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `taken_at` DATETIME(3) NULL,
  `closed_at` DATETIME(3) NULL,
  `closed_by` INT UNSIGNED NULL,
  `close_reason` VARCHAR(500) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_reports_external` (`external_key`),
  KEY `idx_reports_status` (`status`, `created_at`),
  KEY `idx_reports_assigned` (`assigned_to`, `status`),
  KEY `idx_reports_reporter` (`reporter_identifier`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_report_events` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `report_id` BIGINT UNSIGNED NOT NULL,
  `type` ENUM('created','taken','reply','transfer','status','note','closed','reopened','ingame_attended','ingame_deleted','delivery') NOT NULL,
  `actor_user_id` INT UNSIGNED NULL,
  `actor_label` VARCHAR(100) NULL,
  `body` TEXT NULL,
  `data` LONGTEXT NULL CHECK (`data` IS NULL OR JSON_VALID(`data`)),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_report_events_report` (`report_id`, `created_at`),
  CONSTRAINT `fk_report_events_report` FOREIGN KEY (`report_id`) REFERENCES `intranet_reports` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── Operaciones sobre personajes ────────────────────────────────────────────────────
-- Cada fila nace con la acción encolada y se actualiza con el resultado real informado por FiveM.
CREATE TABLE IF NOT EXISTS `intranet_character_operations` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `action_id` CHAR(36) NULL,
  `kind` ENUM('coins','clear_inventory','vehicle','jail','unjail','staff_rank') NOT NULL,
  `identifier` VARCHAR(64) NOT NULL,
  `character_name` VARCHAR(100) NULL,
  `status` ENUM('pending','completed','failed','expired') NOT NULL DEFAULT 'pending',
  `amount` BIGINT NULL COMMENT 'coins: cantidad; jail: minutos; staff_rank: nivel nuevo',
  `balance_before` BIGINT NULL,
  `balance_after` BIGINT NULL,
  `plate` VARCHAR(20) NULL,
  `model` VARCHAR(60) NULL,
  `details` LONGTEXT NULL CHECK (`details` IS NULL OR JSON_VALID(`details`)),
  `reason` VARCHAR(500) NOT NULL,
  `requested_by` INT UNSIGNED NOT NULL,
  `error` VARCHAR(500) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `finished_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_char_ops_action` (`action_id`),
  KEY `idx_char_ops_identifier` (`identifier`, `kind`, `created_at`),
  KEY `idx_char_ops_kind` (`kind`, `status`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Prisión: registro propio de la intranet (la ejecución real la hace el recurso de cárcel vía bridge).
CREATE TABLE IF NOT EXISTS `intranet_jail_records` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `identifier` VARCHAR(64) NOT NULL,
  `character_name` VARCHAR(100) NULL,
  `minutes` INT UNSIGNED NOT NULL,
  `reason` VARCHAR(500) NOT NULL,
  `status` ENUM('pending','active','released','failed') NOT NULL DEFAULT 'pending',
  `jail_action_id` CHAR(36) NULL,
  `jailed_by` INT UNSIGNED NOT NULL,
  `jailed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `release_at` DATETIME(3) NULL,
  `release_action_id` CHAR(36) NULL,
  `released_by` INT UNSIGNED NULL,
  `released_at` DATETIME(3) NULL,
  `release_reason` VARCHAR(500) NULL,
  `error` VARCHAR(500) NULL,
  PRIMARY KEY (`id`),
  KEY `idx_jail_identifier` (`identifier`, `status`),
  KEY `idx_jail_status` (`status`, `release_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── Mafias ──────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS `intranet_mafia_history` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `mafia_name` VARCHAR(255) NOT NULL,
  `operation` VARCHAR(40) NOT NULL,
  `action_id` CHAR(36) NULL,
  `status` ENUM('pending','completed','failed','expired') NOT NULL DEFAULT 'pending',
  `target_identifier` VARCHAR(64) NULL,
  `before_data` LONGTEXT NULL CHECK (`before_data` IS NULL OR JSON_VALID(`before_data`)),
  `after_data` LONGTEXT NULL CHECK (`after_data` IS NULL OR JSON_VALID(`after_data`)),
  `reason` VARCHAR(500) NOT NULL,
  `requested_by` INT UNSIGNED NOT NULL,
  `error` VARCHAR(500) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `finished_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_mafia_hist_action` (`action_id`),
  KEY `idx_mafia_hist_name` (`mafia_name`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── Discord ─────────────────────────────────────────────────────────────────────────
-- Cola saliente con clave de deduplicación: un mismo evento nunca se publica dos veces.
CREATE TABLE IF NOT EXISTS `intranet_discord_outbox` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `channel` VARCHAR(30) NOT NULL,
  `dedupe_key` CHAR(64) NOT NULL,
  `payload` LONGTEXT NOT NULL CHECK (JSON_VALID(`payload`)),
  `status` ENUM('pending','sent','failed','skipped') NOT NULL DEFAULT 'pending',
  `attempts` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `last_error` VARCHAR(500) NULL,
  `next_attempt_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `sent_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_discord_dedupe` (`dedupe_key`),
  KEY `idx_discord_pending` (`status`, `next_attempt_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── Ajustes ─────────────────────────────────────────────────────────────────────────
-- Autoridad de rango IC (users.admin, niveles de bm_lib) por grado de la intranet: solo se pueden
-- asignar niveles ESTRICTAMENTE inferiores y solo sobre personas con nivel inferior.
INSERT IGNORE INTO `intranet_settings` (`key`, `value`) VALUES
  ('staff.ic_authority_by_grade', '{"30":1,"50":3,"80":4,"90":6,"100":99}'),
  ('economy.coins_max_per_operation', '100000'),
  ('vehicles.default_type', '"car"');

-- Permisos nuevos (el catálogo los vuelve a sincronizar tras migrar) y su asignación a roles de sistema.
INSERT IGNORE INTO `intranet_permissions` (`key`, `module`, `description`, `is_sensitive`) VALUES
  ('reports.view', 'reports', 'Ver reportes en tiempo real', 0),
  ('reports.manage', 'reports', 'Atender, responder, transferir y cerrar reportes', 0),
  ('stats.view', 'stats', 'Ver estadísticas de actividad y tiempo de juego', 0),
  ('characters.give_coins', 'characters', 'Entregar coins a personajes', 1),
  ('characters.clear_inventory', 'characters', 'Limpiar inventarios de personajes', 1),
  ('characters.give_vehicle', 'characters', 'Entregar vehículos a personajes', 1),
  ('characters.jail', 'characters', 'Enviar a prisión y liberar personajes', 0),
  ('vip_codes.view', 'vip_codes', 'Ver códigos VIP y canjes', 0),
  ('vip_codes.manage', 'vip_codes', 'Generar, desactivar y revocar códigos VIP', 1),
  ('mafias.create', 'mafias', 'Crear mafias y modificar su configuración', 1),
  ('mafias.members', 'mafias', 'Gestionar integrantes y rangos de mafias', 0),
  ('mafias.assets', 'mafias', 'Gestionar vehículos y depósitos de mafias', 1),
  ('staff.ic_ranks', 'staff', 'Asignar y retirar rangos administrativos IC (users.admin)', 1);

INSERT IGNORE INTO `intranet_role_permissions` (`role_id`, `permission_key`)
SELECT r.id, p.k FROM `intranet_roles` r
JOIN (
  SELECT 30 AS g, 'reports.view' AS k UNION ALL SELECT 30, 'reports.manage' UNION ALL SELECT 30, 'stats.view'
  UNION ALL SELECT 50, 'reports.view' UNION ALL SELECT 50, 'reports.manage' UNION ALL SELECT 50, 'stats.view' UNION ALL SELECT 50, 'characters.jail'
  UNION ALL SELECT 80, 'reports.view' UNION ALL SELECT 80, 'reports.manage' UNION ALL SELECT 80, 'stats.view' UNION ALL SELECT 80, 'characters.jail'
  UNION ALL SELECT 80, 'characters.clear_inventory' UNION ALL SELECT 80, 'vip_codes.view' UNION ALL SELECT 80, 'mafias.members' UNION ALL SELECT 80, 'staff.ic_ranks'
  UNION ALL SELECT 90, 'reports.view' UNION ALL SELECT 90, 'reports.manage' UNION ALL SELECT 90, 'stats.view' UNION ALL SELECT 90, 'characters.jail'
  UNION ALL SELECT 90, 'characters.clear_inventory' UNION ALL SELECT 90, 'characters.give_coins' UNION ALL SELECT 90, 'characters.give_vehicle'
  UNION ALL SELECT 90, 'vip_codes.view' UNION ALL SELECT 90, 'vip_codes.manage' UNION ALL SELECT 90, 'mafias.members' UNION ALL SELECT 90, 'mafias.create'
  UNION ALL SELECT 90, 'mafias.assets' UNION ALL SELECT 90, 'staff.ic_ranks'
) p ON p.g = r.grade
WHERE r.is_system = 1;
