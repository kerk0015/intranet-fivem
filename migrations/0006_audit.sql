-- 0006 · Auditoría inmutable con cadena de hashes.
-- Los triggers impiden UPDATE y DELETE desde cualquier cuenta de aplicación (incluido el CEO).
-- Para purgas por retención el DBA debe eliminar los triggers explícitamente (acción fuera de la aplicación,
-- visible en el binlog), ver docs/security.md.

CREATE TABLE IF NOT EXISTS `intranet_audit_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `uuid` CHAR(36) NOT NULL,
  `actor_user_id` INT UNSIGNED NULL,
  `actor_label` VARCHAR(100) NULL,
  `action` VARCHAR(80) NOT NULL,
  `module` VARCHAR(40) NOT NULL,
  `entity_type` VARCHAR(40) NULL,
  `entity_id` VARCHAR(80) NULL,
  `reason` VARCHAR(1000) NULL,
  `status` ENUM('success','failure','denied') NOT NULL DEFAULT 'success',
  `before_data` LONGTEXT NULL CHECK (`before_data` IS NULL OR JSON_VALID(`before_data`)),
  `after_data` LONGTEXT NULL CHECK (`after_data` IS NULL OR JSON_VALID(`after_data`)),
  `correlation_id` CHAR(36) NULL,
  `ip_masked` VARCHAR(64) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `prev_hash` CHAR(64) NULL,
  `hash` CHAR(64) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_audit_uuid` (`uuid`),
  KEY `idx_audit_actor` (`actor_user_id`, `created_at`),
  KEY `idx_audit_module` (`module`, `created_at`),
  KEY `idx_audit_entity` (`entity_type`, `entity_id`),
  KEY `idx_audit_created` (`created_at`),
  KEY `idx_audit_correlation` (`correlation_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TRIGGER IF EXISTS `trg_intranet_audit_no_update`;
CREATE TRIGGER `trg_intranet_audit_no_update` BEFORE UPDATE ON `intranet_audit_logs`
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'intranet_audit_logs es inmutable';

DROP TRIGGER IF EXISTS `trg_intranet_audit_no_delete`;
CREATE TRIGGER `trg_intranet_audit_no_delete` BEFORE DELETE ON `intranet_audit_logs`
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'intranet_audit_logs es inmutable';
