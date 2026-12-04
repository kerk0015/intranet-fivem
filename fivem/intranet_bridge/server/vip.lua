-- Canje IC de códigos VIP: /canjear CODIGO
-- Seguridad:
--   * El cliente solo envía el texto del código. La validación (existencia, estado, fechas, usos, límite por jugador)
--     y la reserva del uso se hacen en la intranet dentro de una transacción (SELECT … FOR UPDATE).
--   * La recompensa la define la intranet; el cliente no puede alterarla.
--   * Cada canje tiene un id. El estado de entrega se guarda en KVP antes y después de entregar: si el servidor se cae
--     o la intranet no responde, al reiniciar se reenvía la confirmación y NUNCA se entrega dos veces.

local cooldown = {}
local busy = {}
local KVP_PREFIX = 'intranet_vip:'

local function chat(src, msg, color)
  TriggerClientEvent('chat:addMessage', src, { color = color or { 255, 200, 0 }, args = { 'Códigos VIP', msg } })
end

local function saveState(id, state) SetResourceKvp(KVP_PREFIX .. id, json.encode(state)) end

local PLATE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
local function randomPlate()
  local t = {}
  for i = 1, 8 do local n = math.random(1, #PLATE_CHARS); t[i] = PLATE_CHARS:sub(n, n) end
  return table.concat(t)
end

local function signedHash(model)
  local h = GetHashKey(model)
  if h > 2147483647 then h = h - 4294967296 end
  return h
end

-- Entrega todo o nada (con compensación). Devuelve ok, error, detalle.
local function deliver(xPlayer, reward)
  local src = xPlayer.source
  local done = { items = {}, accounts = {} }

  -- 1) Comprobaciones previas: cuentas e inventario con espacio.
  for _, acc in ipairs({ 'money', 'bank', 'coins' }) do
    if reward[acc] and reward[acc] > 0 then
      local name = acc == 'coins' and (reward.coinsAccount or 'vip') or acc
      if not xPlayer.getAccount(name) then return false, ('La cuenta "%s" no existe en ESX'):format(name) end
    end
  end
  for _, it in ipairs(reward.items or {}) do
    if not exports.ox_inventory:Items(it.name) then return false, ('El objeto "%s" no existe'):format(it.name) end
    if not exports.ox_inventory:CanCarryItem(src, it.name, it.count) then
      return false, ('No tienes espacio para %sx %s. Libera el inventario y vuelve a intentarlo.'):format(it.count, it.name)
    end
  end

  -- 2) Vehículo (primero: es lo único que puede fallar por la matrícula y se compensa borrándolo).
  if reward.vehicle and reward.vehicle.model then
    local plate
    for _ = 1, 10 do
      local candidate = randomPlate()
      if not MySQL.scalar.await('SELECT 1 FROM owned_vehicles WHERE plate = ?', { candidate }) then plate = candidate; break end
    end
    if not plate then return false, 'No se pudo generar una matrícula libre' end
    local props = { model = signedHash(reward.vehicle.model), plate = plate, fuelLevel = 100.0, engineHealth = 1000.0, bodyHealth = 1000.0 }
    local ok, err = pcall(MySQL.insert.await, 'INSERT INTO owned_vehicles (owner, plate, vehicle, type, `stored`) VALUES (?, ?, ?, ?, 1)',
      { xPlayer.identifier, plate, json.encode(props), reward.vehicle.type or 'car' })
    if not ok then return false, ('No se pudo registrar el vehículo: %s'):format(tostring(err)) end
    done.vehicle = { model = reward.vehicle.model, plate = plate }
  end

  -- 3) Objetos.
  for _, it in ipairs(reward.items or {}) do
    local ok, res = pcall(function() return exports.ox_inventory:AddItem(src, it.name, it.count) end)
    if not ok or not res then
      -- Compensación: se retira lo ya entregado para no dejar el canje a medias.
      for _, d in ipairs(done.items) do pcall(function() exports.ox_inventory:RemoveItem(src, d.name, d.count) end) end
      if done.vehicle then MySQL.update.await('DELETE FROM owned_vehicles WHERE plate = ? AND owner = ?', { done.vehicle.plate, xPlayer.identifier }) end
      return false, ('ox_inventory rechazó %sx %s'):format(it.count, it.name)
    end
    done.items[#done.items + 1] = { name = it.name, count = it.count }
  end

  -- 4) Dinero / coins (no falla si la cuenta existe; se comprobó arriba).
  for _, acc in ipairs({ 'money', 'bank', 'coins' }) do
    local amount = reward[acc]
    if amount and amount > 0 then
      local name = acc == 'coins' and (reward.coinsAccount or 'vip') or acc
      xPlayer.addAccountMoney(name, amount, 'Código VIP')
      done.accounts[name] = amount
    end
  end
  return true, nil, done
end

local function confirm(id, status, result, err)
  for attempt = 1, 5 do
    local ok, code = BridgeRequestAwait(('/vip/redemptions/%s/result'):format(id), { status = status, result = result, error = err })
    -- 409 = la intranet ya tenía registrado el resultado: no reintentar.
    if ok or code == 409 then DeleteResourceKvp(KVP_PREFIX .. id); return true end
    Wait(2000 * attempt)
  end
  return false
end

RegisterCommand(Config.RedeemCommand, function(src, args)
  if src == 0 then return end
  local now = os.time()
  if busy[src] then return chat(src, 'Ya hay un canje en curso.') end
  if cooldown[src] and now < cooldown[src] then return chat(src, 'Espera unos segundos antes de volver a intentarlo.') end
  cooldown[src] = now + Config.RedeemCooldownSeconds

  local code = (args[1] or ''):upper():gsub('[^A-Z0-9%-]', '')
  if #code < 8 or #code > 32 then return chat(src, ('Uso: /%s CODIGO'):format(Config.RedeemCommand)) end
  local xPlayer = ESX.GetPlayerFromId(src)
  if not xPlayer then return chat(src, 'Tu personaje aún no está cargado.') end

  busy[src] = true
  CreateThread(function()
    local ok, status, data = BridgeRequestAwait('/vip/redeem', {
      code = code, identifier = xPlayer.identifier, characterName = xPlayer.getName(), serverId = src, identifiers = SafeIdentifiers(src),
    })
    if not ok or type(data) ~= 'table' or not data.redemptionId then
      busy[src] = nil
      local msg = type(data) == 'table' and data.message or nil
      return chat(src, msg or (status == 0 and 'La intranet no responde. Inténtalo más tarde.' or 'No se pudo canjear el código.'), { 255, 80, 80 })
    end
    local id = data.redemptionId
    saveState(id, { state = 'delivering', identifier = xPlayer.identifier, at = os.time() })
    local delivered, err, detail = deliver(xPlayer, data.reward or {})
    if delivered then
      saveState(id, { state = 'delivered', result = detail })
      chat(src, ('¡Código canjeado! %s'):format(data.reward.label or 'Recompensa entregada.'), { 80, 220, 120 })
      confirm(id, 'completed', detail, nil)
    else
      saveState(id, { state = 'failed', error = err })
      chat(src, err or 'No se pudo entregar la recompensa.', { 255, 80, 80 })
      confirm(id, 'failed', nil, err)
    end
    busy[src] = nil
  end)
end, false)

AddEventHandler('playerDropped', function() local s = source; busy[s], cooldown[s] = nil, nil end)

-- Reconciliación al iniciar: confirmaciones pendientes (la intranet no respondió o el servidor se reinició).
CreateThread(function()
  Wait(15000)
  if not BridgeSecretConfigured() then return end
  local handle = StartFindKvp(KVP_PREFIX)
  local keys = {}
  if handle ~= -1 then
    repeat local k = FindKvp(handle); if k then keys[#keys + 1] = k end until not k
    EndFindKvp(handle)
  end
  for _, k in ipairs(keys) do
    local id = k:sub(#KVP_PREFIX + 1)
    local st = json.decode(GetResourceKvpString(k) or '{}') or {}
    if st.state == 'delivered' then confirm(id, 'completed', st.result, nil)
    elseif st.state == 'failed' then confirm(id, 'failed', nil, st.error)
    else
      -- Interrumpido durante la entrega: no se sabe qué llegó. Se marca para revisión manual (sin devolver el uso).
      confirm(id, 'uncertain', nil, 'La entrega se interrumpió (reinicio o caída): verificar inventario/garaje del personaje')
    end
  end
end)
