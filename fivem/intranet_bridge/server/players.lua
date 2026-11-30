-- Recolección de datos de jugadores conectados (server-side, OneSync).
PlayerMeta = {}      -- [src] = { connectedAt = iso }
DutyState = {}       -- [src] = true/false (estado de servicio del Staff informado por otros recursos)
LastSnapshot = {}    -- [src] = último estado conocido (para registrar al desconectarse)

function IsoNow()
  return os.date('!%Y-%m-%dT%H:%M:%SZ')
end

--- Identificadores sin IP (la IP solo se envía en el evento de conexión si Config.SendIpOnConnect).
function SafeIdentifiers(src)
  local out = {}
  for _, id in ipairs(GetPlayerIdentifiers(src)) do
    if not id:find('^ip:') then out[#out + 1] = id end
  end
  return out
end

function PlayerIp(src)
  for _, id in ipairs(GetPlayerIdentifiers(src)) do
    if id:find('^ip:') then return id:sub(4) end
  end
  return nil
end

local function jobInfo(xPlayer)
  local job, grade, job2, grade2 = nil, nil, nil, nil
  if xPlayer then
    local ok, j = pcall(function() return xPlayer.getJob() end)
    if ok and j then job, grade = j.name, j.grade end
    -- job2 no es estándar en ESX: se lee solo si el framework del servidor lo expone.
    local ok2, j2 = pcall(function() return xPlayer.job2 or (xPlayer.get and xPlayer.get('job2')) end)
    if ok2 and type(j2) == 'table' then job2, grade2 = j2.name, tonumber(j2.grade) end
  end
  return job, grade, job2, grade2
end

function CollectPlayer(src)
  src = tonumber(src)
  local ped = GetPlayerPed(src)
  local health, maxHealth, armor = nil, nil, nil
  if ped and ped ~= 0 and DoesEntityExist(ped) then
    health = GetEntityHealth(ped)
    maxHealth = GetEntityMaxHealth(ped)
    armor = GetPedArmour(ped)
  end
  local xPlayer = ESX and ESX.GetPlayerFromId(src) or nil
  local job, grade, job2, grade2 = jobInfo(xPlayer)
  local group = nil
  if xPlayer then
    local ok, g = pcall(function() return xPlayer.getGroup() end)
    if ok then group = g end
  end
  local data = {
    serverId = src,
    name = GetPlayerName(src) or ('#' .. src),
    identifiers = SafeIdentifiers(src),
    health = health, maxHealth = maxHealth, armor = armor,
    isDead = health ~= nil and health <= 0 or nil,
    job = job, jobGrade = grade, job2 = job2, job2Grade = grade2,
    ping = GetPlayerPing(src),
    group = group,
    staffOnDuty = DutyState[src] == true,
    connectedAt = PlayerMeta[src] and PlayerMeta[src].connectedAt or nil,
  }
  LastSnapshot[src] = { health = health, maxHealth = maxHealth, armor = armor, isDead = data.isDead }
  return data
end

function CollectAllPlayers()
  local list = {}
  for _, id in ipairs(GetPlayers()) do
    local ok, p = pcall(CollectPlayer, id)
    if ok and p then list[#list + 1] = p end
  end
  return list
end
