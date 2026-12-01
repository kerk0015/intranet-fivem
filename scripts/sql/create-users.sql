-- Usuarios SQL de mínimo privilegio para la intranet (ejecutar como administrador de MariaDB).
-- Sustituye las contraseñas y ajusta 'localhost' si la API está en otra máquina (NUNCA '%').
-- Base de FiveM: `mdp`. Si las tablas intranet_* van en otra base, cambia `mdp` en las secciones 2 y 3.

-- 1) Solo lectura sobre la base de FiveM
CREATE USER IF NOT EXISTS 'intranet_fivem_ro'@'localhost' IDENTIFIED BY 'CAMBIAR_RO';
GRANT SELECT ON `mdp`.* TO 'intranet_fivem_ro'@'localhost';

-- 2) Aplicación: datos de las tablas intranet_* (sin DDL). La auditoría queda protegida además por triggers.
CREATE USER IF NOT EXISTS 'intranet_app'@'localhost' IDENTIFIED BY 'CAMBIAR_APP';
-- MariaDB no admite comodines en nombres de tabla: se conceden tras ejecutar las migraciones.
-- Genera las sentencias con:
--   SELECT CONCAT('GRANT SELECT, INSERT, UPDATE, DELETE ON `mdp`.`', table_name, '` TO ''intranet_app''@''localhost'';')
--     FROM information_schema.tables WHERE table_schema = 'mdp' AND table_name LIKE 'intranet\_%' AND table_name <> 'intranet_audit_logs';
GRANT SELECT, INSERT ON `mdp`.`intranet_audit_logs` TO 'intranet_app'@'localhost';

-- 3) Migraciones (DDL solo cuando se actualiza la intranet)
CREATE USER IF NOT EXISTS 'intranet_migrator'@'localhost' IDENTIFIED BY 'CAMBIAR_MIG';
GRANT SELECT, INSERT, UPDATE, CREATE, ALTER, INDEX, REFERENCES, TRIGGER, DROP ON `mdp`.* TO 'intranet_migrator'@'localhost';
-- DROP solo se usa para recrear triggers (DROP TRIGGER IF EXISTS). Las migraciones no eliminan tablas.

-- 4) OPCIONAL (requiere autorización expresa): escritura acotada en tablas de FiveM
-- CREATE USER IF NOT EXISTS 'intranet_fivem_rw'@'localhost' IDENTIFIED BY 'CAMBIAR_RW';
-- GRANT SELECT, UPDATE (`grade`, `active`) ON `mdp`.`bm_admin_users` TO 'intranet_fivem_rw'@'localhost';
-- GRANT SELECT, UPDATE (`status`, `reviewed_by`, `reviewed_at`, `review_reason`) ON `mdp`.`suggestions` TO 'intranet_fivem_rw'@'localhost';
-- GRANT SELECT, UPDATE (`status`, `reviewed_by`, `reviewed_at`) ON `mdp`.`staff_applications` TO 'intranet_fivem_rw'@'localhost';

FLUSH PRIVILEGES;
