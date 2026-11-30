-- 0002 · RBAC granular, departamentos internos y aprobaciones.

CREATE TABLE IF NOT EXISTS `intranet_permissions` (
  `key` VARCHAR(100) NOT NULL,
  `module` VARCHAR(50) NOT NULL,
  `description` VARCHAR(255) NOT NULL,
  `is_sensitive` TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_roles` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `key` VARCHAR(50) NOT NULL,
  `name` VARCHAR(80) NOT NULL,
  `description` VARCHAR(255) NULL,
  `grade` SMALLINT NULL COMMENT 'Grado bm_admin_users asociado (roles de sistema)',
  `is_system` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_roles_key` (`key`),
  UNIQUE KEY `uq_roles_grade` (`grade`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_role_permissions` (
  `role_id` INT UNSIGNED NOT NULL,
  `permission_key` VARCHAR(100) NOT NULL,
  PRIMARY KEY (`role_id`, `permission_key`),
  CONSTRAINT `fk_role_perm_role` FOREIGN KEY (`role_id`) REFERENCES `intranet_roles` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_role_perm_perm` FOREIGN KEY (`permission_key`) REFERENCES `intranet_permissions` (`key`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_user_roles` (
  `user_id` INT UNSIGNED NOT NULL,
  `role_id` INT UNSIGNED NOT NULL,
  `assigned_by` INT UNSIGNED NULL,
  `assigned_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`user_id`, `role_id`),
  CONSTRAINT `fk_user_roles_user` FOREIGN KEY (`user_id`) REFERENCES `intranet_users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_user_roles_role` FOREIGN KEY (`role_id`) REFERENCES `intranet_roles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_user_permissions` (
  `user_id` INT UNSIGNED NOT NULL,
  `permission_key` VARCHAR(100) NOT NULL,
  `effect` ENUM('allow','deny') NOT NULL,
  `reason` VARCHAR(500) NOT NULL,
  `granted_by` INT UNSIGNED NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`user_id`, `permission_key`),
  CONSTRAINT `fk_user_perm_user` FOREIGN KEY (`user_id`) REFERENCES `intranet_users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_user_perm_perm` FOREIGN KEY (`permission_key`) REFERENCES `intranet_permissions` (`key`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_departments` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `key` VARCHAR(50) NOT NULL,
  `name` VARCHAR(80) NOT NULL,
  `description` VARCHAR(500) NULL,
  `color` VARCHAR(16) NULL,
  `icon` VARCHAR(40) NULL,
  `parent_id` INT UNSIGNED NULL,
  `sort_order` SMALLINT NOT NULL DEFAULT 0,
  `active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_departments_key` (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_department_members` (
  `department_id` INT UNSIGNED NOT NULL,
  `user_id` INT UNSIGNED NOT NULL,
  `role` ENUM('lead','member') NOT NULL DEFAULT 'member',
  `position_title` VARCHAR(80) NULL,
  `added_by` INT UNSIGNED NULL,
  `added_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`department_id`, `user_id`),
  KEY `idx_dept_members_user` (`user_id`),
  CONSTRAINT `fk_dept_members_dept` FOREIGN KEY (`department_id`) REFERENCES `intranet_departments` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_dept_members_user` FOREIGN KEY (`user_id`) REFERENCES `intranet_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `intranet_approvals` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `action` VARCHAR(50) NOT NULL,
  `target_user_id` INT UNSIGNED NULL,
  `payload` LONGTEXT NOT NULL CHECK (JSON_VALID(`payload`)),
  `reason` VARCHAR(1000) NOT NULL,
  `status` ENUM('pending','approved','rejected','expired','failed') NOT NULL DEFAULT 'pending',
  `requested_by` INT UNSIGNED NOT NULL,
  `resolved_by` INT UNSIGNED NULL,
  `resolution_note` VARCHAR(1000) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `resolved_at` DATETIME(3) NULL,
  `expires_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_approvals_status` (`status`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `intranet_departments` (`key`, `name`, `color`, `icon`, `sort_order`) VALUES
  ('direccion', 'Dirección', '#6366F1', 'Briefcase', 1),
  ('administracion', 'Administración', '#8B5CF6', 'Building2', 2),
  ('moderacion', 'Moderación', '#0EA5E9', 'ShieldCheck', 3),
  ('soporte', 'Soporte', '#22C55E', 'LifeBuoy', 4),
  ('rrhh', 'Recursos Humanos', '#EC4899', 'Users', 5),
  ('facciones', 'Facciones', '#3B82F6', 'Shield', 6),
  ('ilegales', 'Organizaciones ilegales', '#EF4444', 'Skull', 7),
  ('eventos', 'Eventos', '#F59E0B', 'PartyPopper', 8),
  ('desarrollo', 'Desarrollo', '#14B8A6', 'Code', 9),
  ('economia', 'Economía', '#84CC16', 'Wallet', 10),
  ('seguridad', 'Seguridad informática', '#F97316', 'ShieldAlert', 11),
  ('supervision', 'Supervisión de Staff', '#A855F7', 'Eye', 12);
