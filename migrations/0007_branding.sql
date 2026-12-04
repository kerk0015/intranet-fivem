-- 0007 · Nombre del servidor: Maleanteo RP.
-- Solo actualiza el valor por defecto sembrado en 0005; si el CEO ya cambió el nombre desde
-- Configuración general, se respeta.
UPDATE `intranet_settings`
   SET `value` = '"Maleanteo RP"'
 WHERE `key` = 'branding.server_name'
   AND JSON_UNQUOTE(`value`) = 'Servidor FiveM';
