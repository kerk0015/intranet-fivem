fx_version 'cerulean'
game 'gta5'
lua54 'yes'

name 'intranet_bridge'
description 'Puente seguro entre el servidor FiveM y la Intranet (HMAC-SHA256, anti-replay, acciones en lista cerrada)'
version '1.1.0'

dependencies {
  '/onesync',
  'es_extended',
  'oxmysql',
}

shared_script '@es_extended/imports.lua'

server_scripts {
  '@oxmysql/lib/MySQL.lua',
  'config.lua',
  'server/sha256.lua',
  'server/http.lua',
  'server/players.lua',
  'server/actions.lua',
  'server/admin_actions.lua',
  'server/reports.lua',
  'server/vip.lua',
  'server/main.lua',
}
