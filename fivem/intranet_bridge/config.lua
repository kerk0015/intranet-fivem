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
  -- Personajes
  give_coins = true, clear_inventory = true, give_vehicle = true, jail = true, unjail = true, set_staff_rank = true,
  -- Reportes
  report_reply = true, report_close = true,
  -- Mafias (mrv_mafias)
  mafia_create = true, mafia_update = true, mafia_member_set = true, mafia_member_remove = true,
  mafia_vehicle_add = true, mafia_vehicle_remove = true, mafia_stash_item = true,
}

-- Nombre de la CARPETA del recurso de mafias (mrv_mafias). En el ZIP analizado es "mafia".
Config.MafiaResource = GetConvar('intranet_mafia_resource', 'mafia')
-- Recurso de reportes (/report, /verreportes).
Config.ReportsResource = GetConvar('intranet_reports_resource', 'reports')
-- Igual que StaffMode.kickOnGrant de bm_lib: al otorgar rango a un jugador DESCONECTADO se guarda en temp_admin
-- y admin = 0 (elige "con/sin permisos" al reconectar). Debe coincidir con bm_lib/config.lua.
Config.StaffKickOnGrant = true
-- Copiar también los cambios de rango al canal 'staff' de bm_logs (desactivado para no duplicar con la intranet).
Config.MirrorToBmLogs = false

-- Canje de códigos VIP: /canjear CODIGO
Config.RedeemCommand = 'canjear'
Config.RedeemCooldownSeconds = 5

-- Evento de reanimación del recurso de ambulancias activo.
Config.ReviveClientEvent = 'esx_ambulancejob:revive'

-- Comando para que un miembro del Staff vincule su cuenta de la intranet: /intranet-vincular CODIGO
Config.LinkCommand = 'intranet-vincular'

--[[
  Adaptador de baneos. La intranet NUNCA escribe directamente en las tablas de baneos: solicita la acción
  y este adaptador la ejecuta mediante las exports del recurso de baneos ACTIVO (bm_bans).
  bm_bans: exports('banPlayer', (staffSrc, targetInput, durationInput, reason) -> ok, msg)
           exports('unbanPlayer', (staffSrc, input) -> ok, msg)
  Se invoca como consola (staffSrc = 0): los permisos y topes de duración ya los validó la intranet en el backend.
  El nombre del miembro del Staff queda en el motivo ("[Intranet: Nombre] motivo").
]]
Config.BanAdapter = {
  ban = function(p)
    if GetResourceState('bm_bans') ~= 'started' then return false, 'bm_bans no está iniciado' end
    local target = (p.serverId and GetPlayerName(p.serverId)) and tostring(p.serverId) or ('license:' .. p.identifier)
    local duration = (p.durationHours == 0) and 'perm' or (tostring(p.durationHours) .. 'h')
    local reason = ('[Intranet: %s] %s'):format(p.staffName or 'Staff', p.reason)
    local ok, res, msg = pcall(function() return exports['bm_bans']:banPlayer(0, target, duration, reason) end)
    if not ok then return false, ('bm_bans:banPlayer falló: %s'):format(tostring(res)) end
    if res ~= true then return false, tostring(msg or 'bm_bans rechazó el baneo') end
    return true, nil, { message = msg }
  end,
  unban = function(p)
    if p.source ~= 'bm_bans' then return false, ('Solo se pueden revocar baneos de bm_bans (origen: %s)'):format(p.source) end
    if GetResourceState('bm_bans') ~= 'started' then return false, 'bm_bans no está iniciado' end
    local ok, res, msg = pcall(function() return exports['bm_bans']:unbanPlayer(0, p.banId) end)
    if not ok then return false, ('bm_bans:unbanPlayer falló: %s'):format(tostring(res)) end
    if res ~= true then return false, tostring(msg or 'bm_bans rechazó la revocación') end
    return true, nil, { message = msg }
  end,
}

--[[
  Adaptador de prisión. El recurso de cárcel del servidor NO estaba en los archivos analizados
  (users.jail_time / jail_reason / jail_actions y dispatch_jail_database existen, pero no su lógica).
  Mientras no se configure, jail/unjail fallan de forma controlada y la intranet lo muestra como fallido.
  Debe devolver ok, error, result. payload: identifier, minutes, reason, staffName (jail) | identifier, reason (unjail).

  Ejemplo (ajusta a las exports/eventos REALES de tu recurso de cárcel):
    Config.JailAdapter = {
      jail = function(p)
        local xPlayer = ESX.GetPlayerFromIdentifier(p.identifier)
        if xPlayer then
          TriggerEvent('mi_carcel:server:jail', xPlayer.source, p.minutes, p.reason)  -- evento SERVER del recurso
        else
          MySQL.update.await('UPDATE users SET jail_time = ?, jail_reason = ? WHERE identifier = ?', { p.minutes * 60, p.reason, p.identifier })
        end
        return true
      end,
      unjail = function(p) ... end,
    }
]]
Config.JailAdapter = nil

Config.Debug = false
