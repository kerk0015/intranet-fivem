-- intranet_bridge: heartbeat, jugadores en vivo, eventos y acciones autorizadas.
local startedAt = os.time()
local eventQueue = {}
local eventSeq = 0
local connected = false
local lastFailure = nil
LastStatus, LastError, LastAttempt = nil, nil, nil

math.randomseed(os.time() + GetGameTimer())

local function newEventId()
  eventSeq = eventSeq + 1
  return string.format('%x-%x-%04x%04x', os.time(), eventSeq, math.random(0, 0xffff), math.random(0, 0xffff))
end

local function pushEvent(ev)
  ev.eventId = newEventId()
  eventQueue[#eventQueue + 1] = ev
  if #eventQueue >= 50 then FlushEvents() end
end

--- Encola un evento para la intranet (lo usan server/reports.lua y otros módulos del recurso).
function PushBridgeEvent(ev) pushEvent(ev) end
--- Identificador de este arranque del servidor (los ids en memoria de otros recursos se reinician al reiniciar).
BridgeBootId = tostring(startedAt)

function FlushEvents()
  if #eventQueue == 0 then return end
  local batch = eventQueue
  eventQueue = {}
  BridgeRequest('/events', { events = batch }, function(ok, status)
    if not ok then
      -- Reintento: los eventos se reencolan (el backend descarta duplicados por eventId).
      for _, ev in ipairs(batch) do if #eventQueue < 1000 then eventQueue[#eventQueue + 1] = ev end end
      if Config.Debug then print(('[intranet_bridge] fallo al enviar eventos (%s)'):format(status)) end
    end
  end)
end

function SendPlayersSnapshot()
  BridgeRequest('/players', { players = CollectAllPlayers() })
end

local function sendHeartbeat()
  local resources = {}
  for _, r in ipairs({ 'es_extended', 'ox_inventory', 'oxmysql', 'esx_ambulancejob', Config.MafiaResource, Config.ReportsResource, 'bm_lib', 'bm_bans' }) do
    resources[r] = GetResourceState(r)
  end
  BridgeRequest('/heartbeat', {
    serverName = GetConvar('sv_projectName', GetConvar('sv_hostname', 'FiveM')),
    players = #GetPlayers(),
    maxPlayers = GetConvarInt('sv_maxclients', 48),
    uptimeSeconds = os.time() - startedAt,
    resources = resources,
  }, function(ok, status, data)
    LastStatus, LastError, LastAttempt = status, (not ok) and type(data) == 'table' and data.error or nil, os.time()
    if ok and not connected then print('^2[intranet_bridge] Conectado con la intranet^7') end
    -- Se informa el PRIMER fallo y cada cambio de motivo (antes solo se avisaba al perder una conexión previa).
    local reason = ('%s/%s'):format(status, tostring(LastError))
    if not ok and reason ~= lastFailure then
      print(('^1[intranet_bridge] No se pudo conectar con la intranet: %s^7'):format(ExplainBridgeError(status, LastError)))
    end
    lastFailure = ok and nil or reason
    connected = ok
  end)
end

--- Traduce el resultado HTTP a una causa probable.
function ExplainBridgeError(status, code)
  if status == 0 or status == nil then
    return ('sin respuesta de %s (DNS, firewall, puerto cerrado o certificado HTTPS inválido)'):format(Config.ApiUrl)
  end
  local hints = {
    BRIDGE_ID = 'intranet_bridge_id no coincide con BRIDGE_ID del .env',
    BRIDGE_SIGNATURE = 'intranet_bridge_secret no coincide con BRIDGE_SECRET del .env',
    BRIDGE_SKEW = 'la hora del servidor FiveM difiere más de 60 s de la intranet (sincroniza el reloj con NTP)',
    BRIDGE_IP = 'la IP de este servidor no está en BRIDGE_ALLOWED_IPS (o el proxy oculta la IP real)',
    BRIDGE_REPLAY = 'nonce repetido (reinicia el recurso)',
    BRIDGE_NONCE_FORMAT = 'formato de nonce inválido (versión del recurso desactualizada)',
  }
  if code and hints[code] then return ('HTTP %s · %s · %s'):format(status, code, hints[code]) end
  if status == 404 then return ('HTTP 404 · la URL no apunta a la API: revisa intranet_bridge_url (%s) y que el proxy reenvíe /api/'):format(Config.ApiUrl) end
  if status == 502 or status == 503 or status == 504 then return ('HTTP %s · el proxy no llega a la API: ¿está corriendo intranet-api?'):format(status) end
  if status == 403 then return 'HTTP 403 · bloqueado por el proxy/Cloudflare (WAF o "Bot Fight Mode")' end
  return ('HTTP %s%s'):format(status, code and (' · ' .. code) or '')
end

--- Diagnóstico desde la consola del servidor: intranet_bridge_status
RegisterCommand('intranet_bridge_status', function(src)
  if src ~= 0 then return end
  print(('[intranet_bridge] URL: %s | ID: %s | secreto: %s'):format(Config.ApiUrl, Config.BridgeId, BridgeSecretConfigured() and 'configurado' or 'FALTA (mín. 32 caracteres)'))
  if not LastAttempt then print('[intranet_bridge] Aún no se envió ningún heartbeat.') return end
  print(('[intranet_bridge] Estado: %s | último intento hace %d s'):format(connected and '^2CONECTADO^7' or ('^1' .. ExplainBridgeError(LastStatus, LastError) .. '^7'), os.time() - LastAttempt))
end, true)

local function syncItems()
  if GetResourceState('ox_inventory') ~= 'started' then return end
  local ok, items = pcall(function() return exports.ox_inventory:Items() end)
  if not ok or type(items) ~= 'table' then return end
  local list = {}
  for name, item in pairs(items) do
    list[#list + 1] = {
      name = name, label = item.label or name, weight = item.weight, description = item.description,
      stack = item.stack, rarity = item.rarity, image = item.client and item.client.image or nil,
    }
  end
  BridgeRequest('/items', { items = list })
end

local function pollActions()
  if not connected then return end
  BridgeRequest('/actions/claim', { limit = 10 }, function(ok, _, data)
    if not ok or type(data) ~= 'table' or type(data.actions) ~= 'table' then return end
    for _, action in ipairs(data.actions) do
      local success, err, result = ExecuteAction(action)
      BridgeRequest(('/actions/%s/result'):format(action.id), {
        status = success and 'completed' or 'failed',
        error = (not success) and tostring(err or 'Error desconocido') or nil,
        result = type(result) == 'table' and result or nil,
      })
    end
  end)
end

-- ── Eventos de jugadores ─────────────────────────────────────────────────────────────
AddEventHandler('playerJoining', function()
  local src = source
  PlayerMeta[src] = { connectedAt = IsoNow() }
  pushEvent({
    type = 'player_connected', serverId = tonumber(src), name = GetPlayerName(src) or '?',
    identifiers = SafeIdentifiers(src), ip = Config.SendIpOnConnect and PlayerIp(src) or nil,
  })
end)

AddEventHandler('playerDropped', function(reason)
  local src = source
  local last = LastSnapshot[src] or {}
  pushEvent({
    type = 'player_dropped', serverId = tonumber(src), identifiers = SafeIdentifiers(src), reason = tostring(reason or ''):sub(1, 250),
    lastState = { health = last.health, maxHealth = last.maxHealth, armor = last.armor, isDead = last.isDead },
  })
  if DutyState[src] then pushEvent({ type = 'staff_duty', identifiers = SafeIdentifiers(src), onDuty = false }) end
  PlayerMeta[src], DutyState[src], LastSnapshot[src] = nil, nil, nil
end)

-- ── API para otros recursos (server-side) ────────────────────────────────────────────
--- Informa el inicio/fin de servicio de un miembro del Staff (p.ej. desde el menú admin).
exports('SetStaffDuty', function(src, onDuty)
  src = tonumber(src)
  if not src or not GetPlayerName(src) then return false end
  DutyState[src] = onDuty == true
  pushEvent({ type = 'staff_duty', identifiers = SafeIdentifiers(src), onDuty = onDuty == true })
  return true
end)

--- Registra un evento administrativo ejecutado dentro del juego (queda en la auditoría de la intranet).
exports('LogAdminEvent', function(staffSrc, action, target, detail)
  staffSrc = tonumber(staffSrc)
  if not staffSrc or type(action) ~= 'string' then return false end
  pushEvent({
    type = 'admin_event', action = action:sub(1, 60), staffIdentifiers = SafeIdentifiers(staffSrc),
    staffName = GetPlayerName(staffSrc), target = target and tostring(target):sub(1, 120) or nil, detail = detail and tostring(detail):sub(1, 500) or nil,
  })
  return true
end)

-- ── Vinculación de cuenta de la intranet ─────────────────────────────────────────────
RegisterCommand(Config.LinkCommand, function(src, args)
  if src == 0 then return end
  local code = args[1] and args[1]:upper() or ''
  if not code:match('^[A-Z0-9]+$') or #code < 6 or #code > 10 then
    TriggerClientEvent('chat:addMessage', src, { args = { 'Intranet', 'Código inválido.' } })
    return
  end
  pushEvent({ type = 'link_code', code = code, serverId = src, identifiers = SafeIdentifiers(src) })
  FlushEvents()
  TriggerClientEvent('chat:addMessage', src, { args = { 'Intranet', 'Solicitud de vinculación enviada. Revisa la intranet.' } })
end, false)

-- ── Bucles ───────────────────────────────────────────────────────────────────────────
CreateThread(function()
  if not BridgeSecretConfigured() then
    print('^1[intranet_bridge] Falta el secreto: añade `set intranet_bridge_secret "..."` (mín. 32 caracteres) en server.cfg. El bridge queda inactivo.^7')
    return
  end
  if not Config.ApiUrl:find('^https://') then
    print('^3[intranet_bridge] ADVERTENCIA: la URL de la intranet no usa HTTPS. Úsalo solo en entornos de prueba.^7')
  end
  for _, id in ipairs(GetPlayers()) do PlayerMeta[tonumber(id)] = { connectedAt = IsoNow() } end
  print(('[intranet_bridge] Conectando con %s …'):format(Config.ApiUrl))
  sendHeartbeat()
  Wait(2000)
  syncItems()
  local nextHb, nextPlayers, nextFlush, nextItems = 0, 0, 0, GetGameTimer() + Config.ItemsSyncInterval
  while true do
    local now = GetGameTimer()
    if now >= nextHb then sendHeartbeat(); nextHb = now + Config.HeartbeatInterval end
    if now >= nextPlayers then SendPlayersSnapshot(); nextPlayers = now + Config.PlayersInterval end
    if now >= nextFlush then FlushEvents(); nextFlush = now + Config.EventsFlushInterval end
    if now >= nextItems then syncItems(); nextItems = now + Config.ItemsSyncInterval end
    pollActions()
    Wait(Config.ActionsPollInterval)
  end
end)
