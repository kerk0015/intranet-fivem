-- Integración con el recurso de reportes (/report, /verreportes).
-- El recurso de reportes guarda los reportes solo en memoria; para que la intranet los reciba en tiempo real,
-- el recurso debe disparar estos eventos SERVER (ver docs/fivem-resource-patches.md, parche de reports/server.lua):
--   TriggerEvent('intranet_bridge:reportCreated',  reportId, playerSrc, categoria, descripcion)
--   TriggerEvent('intranet_bridge:reportAttended', reportId, staffSrc)
--   TriggerEvent('intranet_bridge:reportDeleted',  reportId, staffSrc)
-- Son eventos locales del servidor: NO se registran como net events, así que ningún cliente puede dispararlos.

local function fromServer()
  local s = tonumber(source)
  return s == nil or s <= 0
end

local function characterName(src)
  local xPlayer = ESX.GetPlayerFromId(src)
  if not xPlayer then return nil end
  local ok, name = pcall(function() return xPlayer.getName() end)
  return ok and name or nil
end

local function charIdentifier(src)
  local xPlayer = ESX.GetPlayerFromId(src)
  return xPlayer and xPlayer.identifier or nil
end

local function key(reportId) return ('%s:%s'):format(BridgeBootId, tostring(reportId)) end

AddEventHandler('intranet_bridge:reportCreated', function(reportId, src, category, description)
  if not fromServer() then return end
  src = tonumber(src)
  if not src or not reportId then return end
  PushBridgeEvent({
    type = 'report_created', externalKey = key(reportId), externalId = tonumber(reportId), serverId = src,
    name = (GetPlayerName(src) or '?'):sub(1, 100), characterName = characterName(src), characterIdentifier = charIdentifier(src),
    identifiers = SafeIdentifiers(src), category = tostring(category or ''):sub(1, 60), message = tostring(description or ''):sub(1, 2000),
  })
  FlushEvents()
end)

AddEventHandler('intranet_bridge:reportAttended', function(reportId, staffSrc)
  if not fromServer() then return end
  staffSrc = tonumber(staffSrc)
  PushBridgeEvent({
    type = 'report_attended', externalKey = key(reportId),
    staffName = staffSrc and (GetPlayerName(staffSrc) or '?'):sub(1, 100) or nil,
    staffIdentifiers = staffSrc and SafeIdentifiers(staffSrc) or {},
  })
  FlushEvents()
end)

AddEventHandler('intranet_bridge:reportDeleted', function(reportId, staffSrc)
  if not fromServer() then return end
  staffSrc = tonumber(staffSrc)
  PushBridgeEvent({
    type = 'report_deleted', externalKey = key(reportId),
    staffName = staffSrc and (GetPlayerName(staffSrc) or '?'):sub(1, 100) or nil,
    staffIdentifiers = staffSrc and SafeIdentifiers(staffSrc) or {},
  })
  FlushEvents()
end)
