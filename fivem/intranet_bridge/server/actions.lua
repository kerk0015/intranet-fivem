-- Ejecutores de acciones (lista cerrada). Ninguna acción ejecuta comandos de consola ni SQL.
-- Las acciones sobre jugadores conectados usan funciones del framework (ESX) para no pisar datos en memoria.
-- Tabla global para que otros archivos del recurso registren ejecutores (server/admin_actions.lua, server/mafias.lua...).
BridgeHandlers = BridgeHandlers or {}
local Handlers = BridgeHandlers

local function online(serverId)
  return serverId and GetPlayerName(serverId) ~= nil
end

local function notify(serverId, msg)
  local xPlayer = ESX.GetPlayerFromId(serverId)
  if xPlayer then xPlayer.showNotification(msg) end
  TriggerClientEvent('chat:addMessage', serverId, { args = { 'Staff', msg } })
end

Handlers.kick = function(p)
  if not online(p.serverId) then return false, 'Jugador no conectado' end
  DropPlayer(p.serverId, ('Expulsado por el Staff: %s'):format(p.reason))
  return true
end

Handlers.warn = function(p)
  if not online(p.serverId) then return false, 'Jugador no conectado' end
  notify(p.serverId, ('ADVERTENCIA: %s'):format(p.reason))
  return true
end

Handlers.message = function(p)
  if not online(p.serverId) then return false, 'Jugador no conectado' end
  notify(p.serverId, p.message)
  return true
end

Handlers.setjob = function(p)
  if not online(p.serverId) then return false, 'Jugador no conectado' end
  if not ESX.DoesJobExist(p.job, p.grade) then return false, 'El trabajo o grado no existe' end
  local xPlayer = ESX.GetPlayerFromId(p.serverId)
  if not xPlayer then return false, 'Jugador sin datos de ESX' end
  if p.slot == 'job2' then return false, 'job2 no es estándar en ESX: requiere adaptador del recurso correspondiente' end
  xPlayer.setJob(p.job, p.grade)
  return true
end

Handlers.revive = function(p)
  if not online(p.serverId) then return false, 'Jugador no conectado' end
  TriggerClientEvent(Config.ReviveClientEvent, p.serverId)
  return true
end

Handlers.freeze = function(p)
  if not online(p.serverId) then return false, 'Jugador no conectado' end
  FreezeEntityPosition(GetPlayerPed(p.serverId), true)
  return true
end

Handlers.unfreeze = function(p)
  if not online(p.serverId) then return false, 'Jugador no conectado' end
  FreezeEntityPosition(GetPlayerPed(p.serverId), false)
  return true
end

Handlers.refresh_player = function(p)
  if not online(p.serverId) then return false, 'Jugador no conectado' end
  SendPlayersSnapshot()
  return true
end

Handlers.ban = function(p)
  if not Config.BanAdapter or not Config.BanAdapter.ban then return false, 'Adaptador de baneos no configurado en intranet_bridge' end
  return Config.BanAdapter.ban(p)
end

Handlers.unban = function(p)
  if not Config.BanAdapter or not Config.BanAdapter.unban then return false, 'Adaptador de baneos no configurado en intranet_bridge' end
  return Config.BanAdapter.unban(p)
end

Handlers.jail = function(p)
  if not Config.JailAdapter or not Config.JailAdapter.jail then return false, 'Adaptador de prisión no configurado en intranet_bridge (Config.JailAdapter)' end
  return Config.JailAdapter.jail(p)
end

Handlers.unjail = function(p)
  if not Config.JailAdapter or not Config.JailAdapter.unjail then return false, 'Adaptador de prisión no configurado en intranet_bridge (Config.JailAdapter)' end
  return Config.JailAdapter.unjail(p)
end

function ExecuteAction(action)
  if type(action) ~= 'table' or type(action.type) ~= 'string' then return false, 'Acción inválida' end
  if not Config.EnabledActions[action.type] then return false, 'Acción deshabilitada en config.lua' end
  local handler = Handlers[action.type]
  if not handler then return false, 'Acción desconocida' end
  local okCall, ok, err, result = pcall(handler, action.payload or {})
  if not okCall then return false, ('Error interno: %s'):format(tostring(ok)) end
  return ok == true, err, result
end
