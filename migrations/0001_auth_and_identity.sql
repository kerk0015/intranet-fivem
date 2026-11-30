-- 0001 · Cuentas internas, identidades, sesiones con timestamps precisos e historial de accesos.
-- Compatible con MariaDB 10.11. No modifica ninguna tabla existente.
-- Nota: la tabla existente `intranet_sessions` (created_at DATE, IP en claro) se conserva intacta;
-- la intranet usa `intranet_auth_sessions`.

CREATE TABLE IF NOT EXISTS `intranet_users` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `username` VARCHAR(32) NOT NULL,
  `display_name` VARCHAR(64) NOT NULL,
  `password_hash` VARCHAR(255) NULL COMMENT 'Argon2id (PHC). NULL = solo Discord',
  `must_change_password` TINYINT(1) NOT NULL DEFAULT 1,
  `password_changed_at` DATETIME(3) NULL,
  `status` ENUM('active','suspended','revoked') NOT NULL DEFAULT 'active',
  `suspended_until` DATETIME(3) NULL,
  `status_reason` VARCHAR(500) NULL,
  `base_grade` SMALLINT NOT NULL DEFAULT 0 COMMENT 'Grado si la cuenta no está vinculada a bm_admin_users',
  `bm_admin_user_id` INT NULL COMMENT 'bm_admin_users.id (fuente de verdad del grado)',
  `discord_id` VARCHAR(20) NULL COMMENT 'Discord verificado por OAuth2',
  `avatar_url` VARCHAR(255) NULL,
  `totp_secret_enc` VARCHAR(255) NULL COMMENT 'Secreto TOTP cifrado AES-256-GCM',
  `totp_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `recovery_codes_hash` TEXT NULL COMMENT 'JSON de hashes SHA-256 de códigos de recuperación',
  `failed_attempts` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  `locked_until` DATETIME(3) NULL,
  `last_login_at` DATETIME(3) NULL,
  `supervisor_id` INT UNSIGNED NULL,
  `joined_at` DATE NULL,
  `timezone` VARCHAR(64) NOT NULL DEFAULT 'America/Argentina/Buenos_Aires',
  `theme` ENUM('dark','light','system') NOT NULL DEFAULT 'dark',
  `created_by` INT UNSIGNED NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_intranet_users_username` (`username`),
  UNIQUE KEY `uq_intranet_users_discord` (`discord_id`),
  UNIQUE KEY `uq_intranet_users_bm_admin` (`bm_admin_user_id`),
  KEY `idx_intranet_users_status` (`status`),
  KEY `idx_intranet_users_supervisor` (`supervisor_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_identity_links` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `type` ENUM('license','steam64','discord','fivem','character') NOT NULL,
  `value` VARCHAR(64) NOT NULL COMMENT 'Valor canónico normalizado (sin prefijo)',
  `verified_method` ENUM('discord_oauth','link_code','bridge','admin_manual') NOT NULL,
  `verified_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `created_by` INT UNSIGNED NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_identity_type_value` (`type`, `value`),
  KEY `idx_identity_user` (`user_id`),
  CONSTRAINT `fk_identity_user` FOREIGN KEY (`user_id`) REFERENCES `intranet_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_auth_sessions` (
  `id` CHAR(64) NOT NULL COMMENT 'SHA-256 del token de sesión (el token nunca se almacena)',
  `user_id` INT UNSIGNED NOT NULL,
  `method` ENUM('password','discord') NOT NULL,
  `mfa_verified` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `last_seen_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `expires_at` DATETIME(3) NOT NULL,
  `ip_masked` VARCHAR(64) NULL,
  `ip_enc` VARCHAR(255) NULL COMMENT 'IP cifrada AES-256-GCM (retención limitada)',
  `country` CHAR(2) NULL,
  `user_agent` VARCHAR(255) NULL,
  `revoked_at` DATETIME(3) NULL,
  `revoked_by` INT UNSIGNED NULL,
  `revoked_reason` VARCHAR(255) NULL,
  PRIMARY KEY (`id`),
  KEY `idx_auth_sessions_user` (`user_id`, `revoked_at`),
  KEY `idx_auth_sessions_expires` (`expires_at`),
  CONSTRAINT `fk_auth_sessions_user` FOREIGN KEY (`user_id`) REFERENCES `intranet_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_connection_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NULL,
  `username_attempted` VARCHAR(64) NULL,
  `event` ENUM('login_success','login_failed','mfa_required','mfa_failed','locked','logout','session_revoked',
               'password_changed','password_reset','oauth_denied','oauth_linked','mfa_enabled','mfa_disabled') NOT NULL,
  `method` ENUM('password','discord','system') NOT NULL DEFAULT 'password',
  `ip_masked` VARCHAR(64) NULL,
  `ip_hash` CHAR(64) NULL COMMENT 'HMAC de la IP para correlación sin almacenarla en claro',
  `ip_enc` VARCHAR(255) NULL,
  `country` CHAR(2) NULL,
  `user_agent` VARCHAR(255) NULL,
  `detail` VARCHAR(255) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_conn_logs_user` (`user_id`, `created_at`),
  KEY `idx_conn_logs_event` (`event`, `created_at`),
  KEY `idx_conn_logs_iphash` (`ip_hash`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_password_resets` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `token_hash` CHAR(64) NOT NULL,
  `created_by` INT UNSIGNED NULL COMMENT 'Administrador que emitió el enlace',
  `expires_at` DATETIME(3) NOT NULL,
  `used_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_password_resets_token` (`token_hash`),
  KEY `idx_password_resets_user` (`user_id`),
  CONSTRAINT `fk_password_resets_user` FOREIGN KEY (`user_id`) REFERENCES `intranet_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
