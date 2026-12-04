-- Reversión manual de 0008 (el migrador NO ejecuta este archivo). Ejecutar solo con autorización,
-- tras exportar los datos: elimina únicamente tablas creadas por 0008. No toca tablas de FiveM.
DROP TABLE IF EXISTS `intranet_report_events`;
DROP TABLE IF EXISTS `intranet_reports`;
DROP TABLE IF EXISTS `intranet_vip_redemptions`;
DROP TABLE IF EXISTS `intranet_vip_codes`;
DROP TABLE IF EXISTS `intranet_character_operations`;
DROP TABLE IF EXISTS `intranet_jail_records`;
DROP TABLE IF EXISTS `intranet_mafia_history`;
DROP TABLE IF EXISTS `intranet_discord_outbox`;
DELETE FROM `intranet_settings` WHERE `key` IN ('staff.ic_authority_by_grade', 'economy.coins_max_per_operation', 'vehicles.default_type');
DELETE FROM `intranet_schema_migrations` WHERE `name` = '0008_admin_operations.sql';
