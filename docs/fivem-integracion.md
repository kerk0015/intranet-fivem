# Integración con los recursos de FiveM

Guía para instalar las funciones de administración (coins, inventario, vehículos, prisión, rangos IC, reportes, códigos VIP y
mafias). **Antes de nada, haz la limpieza de seguridad de la sección 0**: el servidor tiene una puerta trasera activa.

Toda escritura en el juego la hace `intranet_bridge` (o el recurso dueño de los datos, a pedido del bridge). La intranet
nunca escribe directamente en las tablas de FiveM para estas funciones: así no se pisan los datos en memoria de ESX y
ox_inventory, y cada operación tiene un resultado real (completada, fallida o sin confirmar).

## 0. Limpieza urgente (puerta trasera «Blum Panel»)

En los ZIP analizados hay un cargador remoto que descarga y ejecuta código desde `https://9ns1.com` con permisos de
servidor (puede leer `server.cfg`, convars, la base de datos y ejecutar comandos). Está en:

| Recurso | Archivos maliciosos | Cómo se carga |
|---|---|---|
| `[own_nodependency]/hud` | `html/local_config.<homoglifos>.js` | `server_scripts` con comodín `local_config.???.js` |
| `[own_nodependency]/ca_notify` | `client/core.*.js`, `client/development.c*.js`, `client/test_utils.*.js`, `client/jest_mock.*.js` | `shared_scripts` con comodines; `server_scripts` oculto tras `--[[server.lua]]` y espacios |
| `ca_notify` (ZIP «nuevo») | los mismos 4 archivos | igual |

Los nombres usan letras de otros alfabetos (p. ej. `ᴚӡа`, `һтmᴅ`) para pasar desapercibidos.

1. Detén el servidor. Borra esos archivos y quita sus entradas de los `fxmanifest.lua` (busca entradas con `?`).
2. Escanea **toda** la carpeta `resources` del servidor real (no solo estos ZIP):
   `node scripts/scan-fivem-backdoors.mjs /ruta/a/resources` (solo lee; devuelve código 1 si hay hallazgos críticos).
3. Rota todo lo que el servidor podía leer: `sv_licenseKey`, `rcon_password`, contraseña de MariaDB
   (`mysql_connection_string`), `intranet_bridge_secret` + `BRIDGE_SECRET` (el mismo valor en ambos lados), tokens de bots
   y **todos los webhooks de Discord** que aparecen en los recursos (están en texto plano en el código).
4. Revisa usuarios de MariaDB, `server.cfg` (líneas `add_ace`/`add_principal` desconocidas) y bloquea `9ns1.com` en el firewall de salida.
5. Bloquea por firewall el puerto de MariaDB hacia Internet.

## 1. intranet_bridge (versión 1.1.0)

Reemplaza la carpeta del recurso por `fivem/intranet_bridge` de este repositorio. Requiere `oxmysql`, `es_extended` y `ox_inventory`.

`server.cfg` (después de `oxmysql`, `es_extended`, `ox_inventory`, `bm_lib`, `bm_bans`, `mafia` y `reports`):

```cfg
set intranet_bridge_url "https://intranet.tudominio.com"   # o http://127.0.0.1:4000 si la API corre en el mismo VPS
set intranet_bridge_secret "MISMO_VALOR_QUE_BRIDGE_SECRET"
set intranet_mafia_resource "mafia"       # carpeta de mrv_mafias
set intranet_reports_resource "reports"   # carpeta del recurso de reportes
ensure intranet_bridge
```

Ajustes en `config.lua`:

| Opción | Valor por defecto | Uso |
|---|---|---|
| `Config.EnabledActions` | todas activas | Desactiva aquí cualquier acción que no quieras permitir desde la intranet. |
| `Config.BanAdapter` | `bm_bans` | Usa `exports.bm_bans:banPlayer / unbanPlayer`. |
| `Config.JailAdapter` | `nil` | **El recurso de cárcel no estaba en los ZIP.** Hasta configurarlo, encarcelar/liberar falla de forma controlada (ver §5). |
| `Config.StaffKickOnGrant` | `true` | Igual que `StaffMode.kickOnGrant` de bm_lib para rangos otorgados a jugadores desconectados. |
| `Config.RedeemCommand` | `canjear` | Comando de canje de códigos VIP. |

### Qué hace cada acción en el juego

| Acción | Conectado | Desconectado |
|---|---|---|
| Coins | `xPlayer.addAccountMoney(cuenta)` y verificación del saldo | `UPDATE users.accounts` condicionado al saldo leído (si cambió, no aplica) |
| Limpiar inventario | `ox_inventory:ClearInventory` + `users.inventory = '[]'` | `users.inventory = '[]'` (y stashes con `owner` = personaje si se pide) |
| Vehículo | `INSERT owned_vehicles` (`stored = 1`, hash de modelo con signo como m_conce) | igual; la PK de `plate` impide duplicados |
| Rango IC | `bm_lib.setRank` (misma lógica que `/setrank`) | `users.admin` / `temp_admin` como bm_lib |
| Responder reporte | `chat:addMessage` en texto plano | falla: el jugador debe estar conectado |

## 2. Recurso de mafias (`mafia`, mrv_mafias)

Copia `fivem/integrations/mafia/server/intranet_api.lua` a `mafia/server/intranet_api.lua` (el `fxmanifest` ya carga
`server/*.lua`). No modifica `mafias_sv.lua`: usa `getMafiaByName`, `createMafia` y los métodos del objeto mafia, y solo
acepta llamadas del recurso `intranet_bridge`.

### Vulnerabilidades del recurso (corrígelas aunque no uses la intranet)

Cualquier jugador puede disparar estos eventos desde su cliente (con un menú de trampas):

| Evento | Problema | Corrección |
|---|---|---|
| `mrv_mafias:create` | Sin control de permisos: crea mafias y stashes | Al inicio: `if not isAdmin(source) then return end` |
| `mafias:addMemberByLicense` | Sin permisos: se agrega a cualquier mafia | `if not isAdmin(source) then return end` |
| `mafias:updateMafiaLevel` | Sin permisos **e inyección SQL** (`string.format` con el nombre) | `isAdmin` + `MySQL.update('UPDATE mrv_mafias SET level = ? WHERE name = ?', { tonumber(newLevel), mafiaName })` |
| `mafias:updateExpirationDays` | Sin permisos | `if not isAdmin(source) then return end` |
| `mafias:setWebhook` | Sin permisos: cualquiera cambia el webhook de cualquier mafia | Exigir `isAdmin(source)` o ser jefe (`rank == 1`) de esa mafia |
| `mafias:requestWebhook` | Sin permisos: cualquiera **obtiene la URL del webhook** de cualquier mafia | Exigir `isAdmin(source)` o ser jefe de esa mafia |
| `mrv_mafias:setMemberRank` | Cualquier integrante puede nombrarse jefe | Exigir `metadata.members[xPlayer.identifier].rank == 1` antes de cambiar rangos |
| `refreshmafia` | Evento de red: cualquiera fuerza recargas | Cambiar `RegisterServerEvent` por `AddEventHandler` solo local, o exigir `isAdmin` |

## 3. Recurso de reportes (`reports`)

Los reportes solo existen en memoria del recurso. Para que lleguen a la intranet en tiempo real, añade estas 4 líneas
en `reports/server.lua` (no cambian el comportamiento del juego):

```lua
-- en 'reportes:enviar', justo después de table.insert(reportes, reporte):
TriggerEvent('intranet_bridge:reportCreated', reporte.id, src, categoria, descripcion)

-- en 'reportes:atender', dentro del if reporte.id == id, después de reporte.atendido = true:
TriggerEvent('intranet_bridge:reportAttended', id, src)

-- en 'reportes:borrar', dentro del if reporte.id == id, antes de table.remove(reportes, i):
TriggerEvent('intranet_bridge:reportDeleted', id, src)
```

Y, para que el cierre desde la intranet también lo quite de `/verreportes`, al final del archivo:

```lua
exports('IntranetCloseReport', function(id, staffName)
  if GetInvokingResource() ~= 'intranet_bridge' then return false end
  for i, r in ipairs(reportes) do
    if r.id == id then
      reportesAbiertos[r.enviadoPor] = nil
      table.remove(reportes, i)
      return true
    end
  end
  return false
end)
```

### Vulnerabilidades del recurso de reportes

| Problema | Corrección |
|---|---|
| `id = #reportes + 1`: al borrar un reporte se repiten ids y se puede atender/borrar el equivocado | Usar un contador: `local nextId = 0` y `nextId = nextId + 1; reporte.id = nextId` |
| `reportes:responder` sin permisos: cualquiera envía mensajes como «Staff» a cualquier jugador, con HTML | `if not lib.hasRank(src, 1) then return end` y escapar `respuesta` (`respuesta:gsub('[<>]', '')`) |
| `reportes:iraljugador` sin permisos: cualquiera obtiene las coordenadas de otro jugador | `if not lib.hasRank(src, 1) then return end` |
| La descripción del reporte se muestra con HTML al Staff | Escapar `<` y `>` en `descripcion` al recibirla |

## 4. Códigos VIP

No requiere cambios en otros recursos. El jugador usa `/canjear MR-XXXX-XXXX-XXXX` dentro del juego.

- La intranet valida el código, las fechas, los usos y el límite por personaje **dentro de una transacción con bloqueo de fila**
  y reserva un uso. Dos canjes simultáneos nunca superan el límite.
- El bridge entrega todo o nada: comprueba espacio en el inventario antes, registra el vehículo primero y, si algo falla,
  deshace lo entregado. El estado de cada canje se guarda en KVP: si el servidor se cae, al reiniciar confirma lo pendiente y
  **nunca entrega dos veces**. Una entrega interrumpida queda como «Interrumpida · revisar» para resolverla a mano.
- Fuerza bruta: 8 intentos fallidos por licencia cada 15 minutos.

## 5. Prisión: lo que falta

Las columnas `users.jail_time`, `users.jail_reason` y las tablas `jail_actions` / `dispatch_jail_database` existen en la
base, pero **el recurso que las usa no está en los archivos entregados**. Sin conocer sus exports/eventos reales no se puede
encarcelar sin riesgo de inconsistencias. Para activarlo, indica en `Config.JailAdapter` (ver el ejemplo comentado en
`config.lua`) la función del recurso de cárcel que encarcela y la que libera. Hasta entonces la intranet registra el pedido
y lo muestra como **fallido** con el motivo, nunca como hecho.

## 6. Comprobación

1. `ensure intranet_bridge` → en consola: `Conectado con la intranet` (si aparece «sin respuesta», revisa DNS/HTTPS de la URL).
2. En la intranet, el indicador de FiveM de la barra superior pasa a «en línea» y el Dashboard muestra jugadores en vivo.
3. Haz un `/report` de prueba: debe aparecer en **Reportes en vivo** en menos de un segundo.
4. Genera un código VIP de 1 coin y canjéalo con `/canjear`.
