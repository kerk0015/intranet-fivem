-- Ejecutores de las operaciones administrativas solicitadas desde la intranet.
-- Principios:
--   * El bridge es el ÚNICO escritor: si el jugador está conectado se usan las funciones de ESX / ox_inventory
--     (los datos en memoria no se pisan); si está desconectado se escribe en SQL con control de concurrencia.
--   * Cada ejecutor devuelve ok, error, resultado. Nunca se informa éxito si el cambio no se aplicó.
local H = BridgeHandlers

local function playerByIdentifier(identifier)
  return ESX.GetPlayerFromIdentifier(identifier)
end

local function notifyPlayer(xPlayer, msg)
  if not xPlayer then return end
  pcall(function() xPlayer.showNotification(msg) end)
end

local function signedHash(model)
  local h = GetHashKey(model)
  if h > 2147483647 then h = h - 4294967296 end
  return h
end

-- ── Coins (cuenta ESX configurada; por defecto 'vip', como m_hud) ───────────────────────────
H.give_coins = function(p)
  local xPlayer = playerByIdentifier(p.identifier)
  if xPlayer then
    local acc = xPlayer.getAccount(p.account)
    if not acc then return false, ('La cuenta "%s" no existe en ESX (Config.Accounts)'):format(p.account) end
    local before = acc.money
    xPlayer.addAccountMoney(p.account, p.amount, ('Intranet (%s): %s'):format(p.staffName, p.reason))
    local after = xPlayer.getAccount(p.account).money
    if after ~= before + p.amount then
      return false, ('ESX no aplicó el importe esperado (antes %s, después %s)'):format(before, after)
    end
    notifyPlayer(xPlayer, ('Recibiste %s coins del Staff.'):format(p.amount))
    return true, nil, { before = before, after = after, online = true }
  end

  -- Desconectado: actualización condicionada al saldo leído (control optimista de concurrencia).
  local row = MySQL.single.await('SELECT accounts FROM users WHERE identifier = ?', { p.identifier })
  if not row then return false, 'El personaje no existe en users' end
  local okDecode, accounts = pcall(json.decode, row.accounts or '{}')
  if not okDecode or type(accounts) ~= 'table' then return false, 'users.accounts no es JSON válido' end
  local before = tonumber(accounts[p.account])
  if before == nil then return false, ('La cuenta "%s" no existe en users.accounts'):format(p.account) end
  local after = before + p.amount
  local path = '$.' .. p.account
  local affected = MySQL.update.await(
    'UPDATE users SET accounts = JSON_SET(accounts, ?, ?) WHERE identifier = ? AND CAST(JSON_VALUE(accounts, ?) AS DECIMAL(20,2)) = ?',
    { path, after, p.identifier, path, before })
  if affected ~= 1 then return false, 'El saldo cambió durante la operación: no se aplicó (reintentar)' end

  -- Si el jugador se conectó justo durante la escritura, ESX pudo cargar el saldo anterior: se corrige en memoria.
  local late = playerByIdentifier(p.identifier)
  if late then
    local mem = late.getAccount(p.account) and late.getAccount(p.account).money
    if mem == before then
      late.addAccountMoney(p.account, p.amount, 'Intranet: sincronización')
    elseif mem ~= after then
      return true, nil, { before = before, after = after, online = false, warning = 'El jugador se conectó durante la operación: verificar saldo' }
    end
  end
  return true, nil, { before = before, after = after, online = false }
end

-- ── Limpiar inventario (ox_inventory) ───────────────────────────────────────────────────────
-- ox_inventory con ESX persiste el inventario del jugador en users.inventory; los stashes en la tabla ox_inventory.
H.clear_inventory = function(p)
  local xPlayer = playerByIdentifier(p.identifier)
  local removed, stashes = 0, 0
  if xPlayer then
    local items = exports.ox_inventory:GetInventoryItems(xPlayer.source) or {}
    for _ in pairs(items) do removed = removed + 1 end
    local ok, err = pcall(function() exports.ox_inventory:ClearInventory(xPlayer.source) end)
    if not ok then return false, ('ox_inventory:ClearInventory falló: %s'):format(tostring(err)) end
    local rest = exports.ox_inventory:GetInventoryItems(xPlayer.source) or {}
    if next(rest) ~= nil then return false, 'ox_inventory no vació el inventario' end
    notifyPlayer(xPlayer, 'El Staff limpió tu inventario.')
  end
  -- Persistido: se vacía también en SQL para que un reinicio o caída no restaure objetos.
  local affected = MySQL.update.await('UPDATE users SET inventory = ? WHERE identifier = ?', { '[]', p.identifier })
  if affected ~= 1 and not xPlayer then return false, 'No se encontró el personaje en users' end

  if p.includeStashes then
    local rows = MySQL.query.await('SELECT name FROM ox_inventory WHERE owner = ?', { p.identifier }) or {}
    for _, r in ipairs(rows) do
      pcall(function() exports.ox_inventory:ClearInventory({ id = r.name, owner = p.identifier }) end)
      stashes = stashes + 1
    end
    MySQL.update.await('UPDATE ox_inventory SET data = ? WHERE owner = ?', { '[]', p.identifier })
  end
  return true, nil, { online = xPlayer ~= nil, removedSlots = removed, stashesCleared = stashes }
end

-- ── Entregar vehículo (owned_vehicles, formato de m_conce / m_mega) ─────────────────────────
H.give_vehicle = function(p)
  local props = {
    model = signedHash(p.model), plate = p.plate, plateIndex = 0, fuelLevel = 100.0, engineHealth = 1000.0, bodyHealth = 1000.0,
    tankHealth = 1000.0, dirtLevel = 0.0, windowTint = -1, neonEnabled = { false, false, false, false }, extras = {},
  }
  for k, v in pairs(p.props or {}) do
    if k == 'customPrimaryColor' or k == 'customSecondaryColor' then props[k] = { v.r, v.g, v.b } else props[k] = v end
  end
  local ok, res = pcall(MySQL.insert.await,
    'INSERT INTO owned_vehicles (owner, plate, vehicle, type, `stored`) VALUES (?, ?, ?, ?, 1)',
    { p.identifier, p.plate, json.encode(props), p.type })
  if not ok then
    if tostring(res):find('Duplicate') then return false, 'La matrícula ya existe en owned_vehicles' end
    return false, ('Error SQL al registrar el vehículo: %s'):format(tostring(res))
  end
  local check = MySQL.scalar.await('SELECT owner FROM owned_vehicles WHERE plate = ?', { p.plate })
  if check ~= p.identifier then return false, 'El vehículo no quedó registrado a nombre del personaje' end
  notifyPlayer(playerByIdentifier(p.identifier), ('El Staff te entregó un vehículo (%s). Está en tu garaje.'):format(p.plate))
  return true, nil, { plate = p.plate, modelHash = props.model }
end

-- ── Rango administrativo IC (bm_lib: users.admin / users.temp_admin) ───────────────────────
H.set_staff_rank = function(p)
  local row = MySQL.single.await('SELECT admin, temp_admin FROM users WHERE identifier = ?', { p.identifier })
  if not row then return false, 'El personaje no existe en users' end
  local before = math.max(tonumber(row.admin) or 0, tonumber(row.temp_admin) or 0)
  local xPlayer = playerByIdentifier(p.identifier)
  if xPlayer and GetResourceState('bm_lib') == 'started' then
    -- Misma función que /setrank: aplica la lógica de bm_lib (ACE de oxb, etiquetas, kick al otorgar si kickOnGrant).
    local ok, err = pcall(function() exports['bm_lib']:initLib().setRank(xPlayer.source, p.level, 0) end)
    if not ok then return false, ('bm_lib.setRank falló: %s'):format(tostring(err)) end
  else
    local admin, temp = p.level, p.level
    if p.level > 0 and Config.StaffKickOnGrant then admin = 0 end -- igual que bm_lib: elige "con/sin permisos" al reconectar
    MySQL.update.await('UPDATE users SET admin = ?, temp_admin = ? WHERE identifier = ?', { admin, temp, p.identifier })
  end
  local check = MySQL.single.await('SELECT admin, temp_admin FROM users WHERE identifier = ?', { p.identifier })
  local after = math.max(tonumber(check.admin) or 0, tonumber(check.temp_admin) or 0)
  if after ~= p.level then return false, ('El nivel no se aplicó (actual: %s)'):format(after) end
  if GetResourceState('bm_logs') == 'started' and Config.MirrorToBmLogs then
    pcall(function() exports['bm_logs']:sendLog('staff', 'Rango (intranet)', ('%s cambió el rango de %s: %s → %s'):format(p.staffName, p.identifier, before, after)) end)
  end
  return true, nil, { before = before, after = after, online = xPlayer ~= nil }
end

-- ── Reportes: respuesta y cierre desde la intranet ─────────────────────────────────────────
local function reportTarget(p)
  if p.serverId and GetPlayerName(p.serverId) then return p.serverId end
  if p.identifier then
    local x = playerByIdentifier(p.identifier)
    if x then return x.source end
  end
  return nil
end

H.report_reply = function(p)
  local target = reportTarget(p)
  if not target then return false, 'El jugador que reportó no está conectado' end
  -- Texto plano (sin HTML) para evitar inyección en el chat.
  TriggerClientEvent('chat:addMessage', target, { color = { 86, 163, 252 }, multiline = true, args = { ('Staff (%s)'):format(p.staffName), p.message } })
  return true, nil, { delivered = true }
end

H.report_close = function(p)
  local closedInResource = false
  -- Los ids del recurso de reportes viven en memoria: solo se usan si el reporte es de este mismo arranque.
  local boot, rid = tostring(p.externalKey or ''):match('^(%d+):(%d+)$')
  if boot == BridgeBootId and GetResourceState(Config.ReportsResource) == 'started' then
    local ok, res = pcall(function() return exports[Config.ReportsResource]:IntranetCloseReport(tonumber(rid), p.staffName) end)
    closedInResource = ok and res == true
  end
  local target = reportTarget(p)
  if target then
    TriggerClientEvent('chat:addMessage', target, { color = { 79, 182, 54 }, args = { 'Reportes', ('Tu reporte fue cerrado por %s.'):format(p.staffName) } })
  end
  return true, nil, { closedInResource = closedInResource, notified = target ~= nil }
end

-- ── Mafias (mrv_mafias): delegado en las exports de integración del recurso ───────────────
local function mafiaCall(fn, p)
  if GetResourceState(Config.MafiaResource) ~= 'started' then
    return false, ('El recurso de mafias "%s" no está iniciado'):format(Config.MafiaResource)
  end
  local ok, a, b, c = pcall(function() return exports[Config.MafiaResource][fn](exports[Config.MafiaResource], p) end)
  if not ok then
    return false, ('La export %s no existe o falló en "%s" (¿instalaste server/intranet_api.lua?): %s'):format(fn, Config.MafiaResource, tostring(a))
  end
  return a == true, b, c
end

H.mafia_create = function(p) return mafiaCall('IntranetCreateMafia', p) end
H.mafia_update = function(p) return mafiaCall('IntranetUpdateMafia', p) end
H.mafia_member_set = function(p) return mafiaCall('IntranetSetMember', p) end
H.mafia_member_remove = function(p) return mafiaCall('IntranetRemoveMember', p) end
H.mafia_vehicle_add = function(p) return mafiaCall('IntranetAddVehicle', p) end
H.mafia_vehicle_remove = function(p) return mafiaCall('IntranetRemoveVehicle', p) end

-- Depósitos de mafias: stashes de ox_inventory registrados por mrv_mafias (id = nombre / "m"..nombre, owner = nombre).
H.mafia_stash_item = function(p)
  local stashId = p.stash == 'boss' and ('m' .. p.name) or p.name
  local inv = exports.ox_inventory:GetInventory({ id = stashId, owner = p.name }) or exports.ox_inventory:GetInventory(stashId)
  if not inv then return false, ('El depósito "%s" no está registrado en ox_inventory (¿existe la mafia?)'):format(stashId) end
  local invId = inv.id or stashId
  local before = exports.ox_inventory:GetItemCount(invId, p.item) or 0
  local ok, res
  if p.count > 0 then
    if not exports.ox_inventory:Items(p.item) then return false, ('El objeto "%s" no existe en ox_inventory'):format(p.item) end
    ok, res = pcall(function() return exports.ox_inventory:AddItem(invId, p.item, p.count) end)
  else
    if before < -p.count then return false, ('El depósito solo tiene %s unidades'):format(before) end
    ok, res = pcall(function() return exports.ox_inventory:RemoveItem(invId, p.item, -p.count) end)
  end
  if not ok or not res then return false, ('ox_inventory rechazó la operación: %s'):format(tostring(res)) end
  local after = exports.ox_inventory:GetItemCount(invId, p.item) or 0
  if after ~= before + p.count then return false, ('Resultado inesperado en el depósito (%s → %s)'):format(before, after) end
  return true, nil, { before = { item = p.item, count = before }, after = { item = p.item, count = after } }
end
