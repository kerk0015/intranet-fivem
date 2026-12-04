-- Cliente HTTP firmado. Cadena firmada: timestamp.nonce.METHOD.path.sha256(body)
local secret = GetConvar(Config.SecretConvar, '')
local nonceCounter = 0

local function randomHex(n)
  local t = {}
  for i = 1, n do t[i] = string.format('%x', math.random(0, 15)) end
  return table.concat(t)
end

function BridgeSecretConfigured()
  return #secret >= 32
end

local function newNonce()
  nonceCounter = nonceCounter + 1
  return string.format('%s-%x-%x', randomHex(16), os.time(), nonceCounter)
end

local function apiPath(path)
  return '/api/bridge' .. path
end

--- Envía una solicitud firmada a la API. cb(ok, status, data)
function BridgeRequest(path, payload, cb)
  if not BridgeSecretConfigured() then
    if cb then cb(false, 0, nil) end
    return
  end
  local body = json.encode(payload or {})
  local ts = tostring(os.time())
  local nonce = newNonce()
  local fullPath = apiPath(path)
  local signature = HmacSha256Hex(secret, table.concat({ ts, nonce, 'POST', fullPath, Sha256Hex(body) }, '.'))
  PerformHttpRequest(Config.ApiUrl .. fullPath, function(status, response)
    local data = nil
    if response and #response > 0 then
      local okDecode, decoded = pcall(json.decode, response)
      if okDecode then data = decoded end
    end
    if Config.Debug then print(('[intranet_bridge] %s -> %s'):format(fullPath, status)) end
    if cb then cb(status >= 200 and status < 300, status, data) end
  end, 'POST', body, {
    ['Content-Type'] = 'application/json',
    ['X-Bridge-Id'] = Config.BridgeId,
    ['X-Bridge-Timestamp'] = ts,
    ['X-Bridge-Nonce'] = nonce,
    ['X-Bridge-Signature'] = signature,
  })
end

--- Variante síncrona (usar solo dentro de un hilo/CreateThread). Devuelve ok, status, data.
function BridgeRequestAwait(path, payload)
  local p = promise.new()
  BridgeRequest(path, payload, function(ok, status, data) p:resolve({ ok, status, data }) end)
  local r = Citizen.Await(p)
  return r[1], r[2], r[3]
end
