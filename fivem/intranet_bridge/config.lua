Config = {}

-- URL pública de la API de la intranet (HTTPS obligatorio en producción).
Config.ApiUrl = GetConvar('intranet_bridge_url', 'https://intranet.example.com')

-- Identificador del bridge (debe coincidir con BRIDGE_ID del backend).
Config.BridgeId = GetConvar('intranet_bridge_id', 'main')

-- El secreto NUNCA se escribe en este archivo. Defínelo en server.cfg con `set` (no `setr`, que lo replicaría a los clientes):
--   set intranet_bridge_secret "valor-de-BRIDGE_SECRET"
Config.SecretConvar = 'intranet_bridge_secret'

Config.HeartbeatInterval = 15000     -- ms: heartbeat del servidor
Config.PlayersInterval = 10000       -- ms: snapshot de jugadores conectados
Config.ActionsPollInterval = 3000    -- ms: consulta de acciones pendientes
Config.EventsFlushInterval = 5000    -- ms: envío de eventos en lote
Config.ItemsSyncInterval = 6 * 3600 * 1000

-- Enviar la IP en el evento de conexión (se cifra y enmascara en el backend; nunca se muestra completa en listados).
Config.SendIpOnConnect = true

-- Acciones habilitadas (lista cerrada). Desactiva las que no quieras permitir desde la intranet.
Config.EnabledActions = {
  kick = true, warn = true, message = true, setjob = true, revive = true,
  freeze = true, unfreeze = true, refresh_player = true, ban = true, unban = true,
}

-- Evento de reanimación del recurso de ambulancias activo.
Config.ReviveClientEvent = 'esx_ambulancejob:revive'

-- Comando para que un miembro del Staff vincule su cuenta de la intranet: /intranet-vincular CODIGO
Config.LinkCommand = 'intranet-vincular'

--[[
  Adaptador de baneos. La intranet NUNCA escribe directamente en las tablas de baneos: solicita la acción
  y este adaptador la ejecuta mediante las funciones del recurso de baneos ACTIVO en tu servidor.
  Debe devolver: ok (boolean), error (string|nil), result (table|nil).
  Mientras no se configure, las acciones ban/unban fallarán de forma controlada ("adaptador no configurado").

  Ejemplo (pseudocódigo, ajústalo a las exports reales de tu recurso):
    Config.BanAdapter = {
      ban = function(payload) -- payload: identifier, serverId?, reason, durationHours (0 = permanente)
        local ok, err = pcall(function() exports['mi_recurso_bans']:BanIdentifier(payload.identifier, payload.reason, payload.durationHours) end)
        return ok, err
      end,
      unban = function(payload) -- payload: source, banId, reason
        local ok, err = pcall(function() exports['mi_recurso_bans']:Unban(payload.banId) end)
        return ok, err
      end,
    }
]]
Config.BanAdapter = nil

Config.Debug = false
