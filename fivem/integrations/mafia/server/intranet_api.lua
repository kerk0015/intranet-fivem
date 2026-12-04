-- intranet_api.lua · Integración del recurso de mafias (mrv_mafias, carpeta "mafia") con intranet_bridge.
-- Instalación: copiar este archivo a  mafia/server/intranet_api.lua  (el fxmanifest ya carga 'server/*.lua').
-- No modifica mafias_sv.lua: usa sus funciones globales (getMafiaByName, createMafia) y los métodos del objeto mafia
-- (addMember / removeMember / save / syncMembers), de modo que memoria, base de datos y clientes quedan sincronizados
-- exactamente igual que cuando se usa el menú del juego.
--
-- Las exports SOLO pueden llamarse desde otro recurso del servidor (las exports no son accesibles desde clientes).
-- Por defensa en profundidad, se rechazan llamadas que no provengan del recurso configurado (intranet_bridge).
-- Cada export devuelve: ok (boolean), error (string|nil), resultado (table|nil con before/after).

local ALLOWED_CALLER = GetConvar('intranet_mafia_api_caller', 'intranet_bridge')
local POINTS = { 'garage', 'heli', 'inventory', 'revivir', 'wardobe', 'accesories', 'shop' }
local VEC4 = { garage = true, heli = true }

local function callerOk()
  local inv = GetInvokingResource()
  return inv == ALLOWED_CALLER
end

local function copy(t) return json.decode(json.encode(t or {})) end

local function snapshot(mafia)
  return { level = mafia.level, members = copy(mafia.metadata.members), vehicleList = copy(mafia.metadata.vehicleList) }
end

local function cleanPoint(key, p)
  if type(p) ~= 'table' then return nil end
  local x, y, z = tonumber(p.x), tonumber(p.y), tonumber(p.z)
  if not (x and y and z) then return nil end
  if VEC4[key] then return { x = x, y = y, z = z, w = tonumber(p.w) or 0.0 } end
  return { x = x, y = y, z = z }
end

local function expirationDate(days)
  return os.date('%Y-%m-%d %H:%M:%S', os.time() + days * 86400)
end

local function registerStashes(name)
  exports.ox_inventory:RegisterStash(name, 'Inventario (' .. name .. ')', 700, 7000000, name)
  exports.ox_inventory:RegisterStash('m' .. name, 'Inventario jefe (' .. name .. ')', 700, 7000000, name)
end

local function syncPlayer(identifier, mafia)
  local x = ESX.GetPlayerFromIdentifier(identifier)
  if not x then return end
  if mafia then mafia.syncMembers() else TriggerClientEvent('mrv_mafias:setPlayerData', x.source, {}) end
end

-- ── Crear ──────────────────────────────────────────────────────────────────────────────
exports('IntranetCreateMafia', function(p)
  if not callerOk() then return false, 'Llamada no autorizada' end
  if getMafiaByName(p.name) then return false, ('Ya existe una mafia llamada "%s"'):format(p.name) end
  if MySQL.scalar.await('SELECT 1 FROM mrv_mafias WHERE name = ?', { p.name }) then return false, 'El nombre ya existe en mrv_mafias' end

  local metadata = { members = {}, clothes = {}, vehicleList = {}, vehicleColor = p.vehicleColor }
  for _, key in ipairs(POINTS) do
    local v = cleanPoint(key, (p.points or {})[key])
    if v then metadata[key] = v end
  end
  if not metadata.garage or not metadata.inventory then return false, 'Faltan los puntos obligatorios (garaje e inventario)' end
  for _, model in ipairs(p.vehicles or {}) do metadata.vehicleList[#metadata.vehicleList + 1] = model end
  if p.leader then metadata.members[p.leader.identifier] = { rank = 1, name = p.leader.name } end

  local ok, err = pcall(MySQL.insert.await, 'INSERT INTO mrv_mafias (name, metadata, level, expiration_date, jefe_id) VALUES (?, ?, ?, ?, ?)',
    { p.name, json.encode(metadata), p.level, expirationDate(p.expirationDays), p.leader and p.leader.identifier or nil })
  if not ok then return false, ('No se pudo insertar en mrv_mafias: %s'):format(tostring(err)) end

  -- `createMafia` es global en mafias_sv.lua, pero el registro `mafias` es local: se recarga con el evento propio del recurso.
  TriggerEvent('refreshmafia')
  local mafia
  for _ = 1, 50 do
    mafia = getMafiaByName(p.name)
    if mafia then break end
    Wait(100)
  end
  registerStashes(p.name)
  if not mafia then
    return true, nil, { after = { name = p.name, level = p.level }, warning = 'Creada en la base de datos; el recurso la cargará al reiniciarse' }
  end
  if p.leader then syncPlayer(p.leader.identifier, mafia) end
  return true, nil, { after = { name = p.name, level = p.level, members = copy(metadata.members), vehicleList = copy(metadata.vehicleList) } }
end)

-- ── Modificar nivel / expiración / puntos / color ─────────────────────────────────────
exports('IntranetUpdateMafia', function(p)
  if not callerOk() then return false, 'Llamada no autorizada' end
  local mafia = getMafiaByName(p.name)
  if not mafia then return false, ('La mafia "%s" no está cargada'):format(p.name) end
  local before = { level = mafia.level, points = {}, vehicleColor = copy(mafia.metadata.vehicleColor) }
  for _, key in ipairs(POINTS) do before.points[key] = copy(mafia.metadata[key]) end

  if p.level then
    MySQL.update.await('UPDATE mrv_mafias SET level = ? WHERE name = ?', { p.level, p.name })
    mafia.level = p.level
  end
  if p.expirationDays then
    MySQL.update.await('UPDATE mrv_mafias SET expiration_date = ? WHERE name = ?', { expirationDate(p.expirationDays), p.name })
    mafia.expirationDate = expirationDate(p.expirationDays)
  end
  if p.points then
    for _, key in ipairs(POINTS) do
      local v = cleanPoint(key, p.points[key])
      if v then mafia.metadata[key] = v end
    end
  end
  if p.vehicleColor then mafia.metadata.vehicleColor = p.vehicleColor end
  if p.points or p.vehicleColor then mafia.save() end
  mafia.syncMembers()
  return true, nil, { before = before, after = { level = mafia.level, expirationDays = p.expirationDays, points = p.points, vehicleColor = p.vehicleColor } }
end)

-- ── Integrantes (jefe = rank 1) ────────────────────────────────────────────────────────
exports('IntranetSetMember', function(p)
  if not callerOk() then return false, 'Llamada no autorizada' end
  local mafia = getMafiaByName(p.name)
  if not mafia then return false, ('La mafia "%s" no está cargada'):format(p.name) end
  -- Un personaje solo puede pertenecer a una mafia.
  for _, row in ipairs(MySQL.query.await('SELECT name FROM mrv_mafias WHERE name <> ?', { p.name }) or {}) do
    local other = getMafiaByName(row.name)
    if other and other.metadata.members[p.identifier] then return false, ('El personaje ya pertenece a la mafia "%s"'):format(row.name) end
  end
  local before = snapshot(mafia)
  local current = mafia.metadata.members[p.identifier]
  mafia.addMember(p.identifier, p.rank, current and current.name or p.memberName)
  if p.rank == 1 then MySQL.update.await('UPDATE mrv_mafias SET jefe_id = ? WHERE name = ?', { p.identifier, p.name }) end
  syncPlayer(p.identifier, mafia)
  return true, nil, { before = before, after = snapshot(mafia) }
end)

exports('IntranetRemoveMember', function(p)
  if not callerOk() then return false, 'Llamada no autorizada' end
  local mafia = getMafiaByName(p.name)
  if not mafia then return false, ('La mafia "%s" no está cargada'):format(p.name) end
  local before = snapshot(mafia)
  if not mafia.removeMember(p.identifier) then return false, 'El personaje no es integrante de la mafia' end
  syncPlayer(p.identifier, nil)
  return true, nil, { before = before, after = snapshot(mafia) }
end)

-- ── Vehículos de la mafia (lista de modelos del garaje) ───────────────────────────────
exports('IntranetAddVehicle', function(p)
  if not callerOk() then return false, 'Llamada no autorizada' end
  local mafia = getMafiaByName(p.name)
  if not mafia then return false, ('La mafia "%s" no está cargada'):format(p.name) end
  mafia.metadata.vehicleList = mafia.metadata.vehicleList or {}
  for _, m in ipairs(mafia.metadata.vehicleList) do
    if m == p.model then return false, ('El vehículo %s ya está en la mafia'):format(p.model) end
  end
  local before = snapshot(mafia)
  table.insert(mafia.metadata.vehicleList, p.model)
  mafia.save(); mafia.syncMembers()
  return true, nil, { before = before, after = snapshot(mafia) }
end)

exports('IntranetRemoveVehicle', function(p)
  if not callerOk() then return false, 'Llamada no autorizada' end
  local mafia = getMafiaByName(p.name)
  if not mafia then return false, ('La mafia "%s" no está cargada'):format(p.name) end
  local before = snapshot(mafia)
  for i, m in ipairs(mafia.metadata.vehicleList or {}) do
    if m == p.model then
      table.remove(mafia.metadata.vehicleList, i)
      mafia.save(); mafia.syncMembers()
      return true, nil, { before = before, after = snapshot(mafia) }
    end
  end
  return false, ('El vehículo %s no está en la mafia'):format(p.model)
end)
