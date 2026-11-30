# intranet_bridge

Recurso server-side que conecta el servidor FiveM con la Intranet de forma segura.

## Modelo de seguridad

- **Todas las conexiones las inicia FiveM** (`PerformHttpRequest` → API). El servidor de juego no expone puertos nuevos.
- Cada solicitud se firma con **HMAC-SHA256** sobre `timestamp.nonce.METHOD.path.sha256(body)` usando `BRIDGE_SECRET`.
- El backend rechaza firmas inválidas, relojes desfasados (> 60 s) y **nonces repetidos** (anti-replay en Redis).
- Cada evento lleva un `eventId` único: el backend descarta duplicados (reintentos idempotentes).
- **Lista cerrada de acciones** (`kick`, `warn`, `message`, `setjob`, `revive`, `freeze`, `unfreeze`, `refresh_player`, `ban`, `unban`).
  No existe ninguna vía para ejecutar comandos de consola ni consultas SQL.
- Las acciones sobre jugadores conectados usan funciones de ESX (`xPlayer.setJob`, etc.), nunca escrituras directas en `users`.
- Los baneos se ejecutan mediante el **recurso de baneos activo** a través de `Config.BanAdapter` (debe configurarse).
- La IP del jugador solo se envía en el evento de conexión (opcional, `Config.SendIpOnConnect`); el backend la **cifra** (AES-256-GCM),
  la **enmascara** en listados y la purga según la política de retención.

## Instalación

1. Copia la carpeta `intranet_bridge` a `resources/[intranet]/intranet_bridge`.
2. En `server.cfg` (usa `set`, **no** `setr`: el secreto no debe replicarse a los clientes):

   ```cfg
   set intranet_bridge_url "https://intranet.tudominio.com"
   set intranet_bridge_id "main"
   set intranet_bridge_secret "MISMO_VALOR_QUE_BRIDGE_SECRET_DEL_BACKEND"
   ensure intranet_bridge
   ```

3. Requisitos: OneSync, `es_extended`. `ox_inventory` es opcional (sincroniza el catálogo de objetos con `exports.ox_inventory:Items()`).
4. En el backend, opcionalmente limita `BRIDGE_ALLOWED_IPS` a la IP pública del servidor FiveM.
5. Verifica en la consola: `[intranet_bridge] Conectado con la intranet`. En la intranet, **Estado del sistema** mostrará el último heartbeat.

## Datos enviados

| Endpoint | Frecuencia | Contenido |
|---|---|---|
| `/heartbeat` | 15 s | nombre, jugadores, slots, uptime, estado de recursos clave |
| `/players` | 10 s | serverId, nombre, identificadores (sin IP), vida, chaleco, trabajo, ping, estado de servicio |
| `/events` | lote cada 5 s | conexión/desconexión (con último estado), servicio del Staff, eventos administrativos, vinculación |
| `/actions/claim` | 3 s | obtiene acciones pendientes; el resultado se informa en `/actions/:id/result` |
| `/items` | inicio y cada 6 h | catálogo de `ox_inventory` (etiquetas, peso, descripción) |

## Integración con otros recursos (server-side)

```lua
-- Inicio/fin de servicio del Staff (alimenta las bitácoras automáticas)
exports.intranet_bridge:SetStaffDuty(source, true)

-- Registrar en la auditoría de la intranet una acción administrativa hecha en el juego
exports.intranet_bridge:LogAdminEvent(source, 'ban', 'license:xxxx', 'Motivo...')
```

## Vinculación de cuentas

En la intranet: **Perfil → Vincular FiveM** genera un código válido 10 minutos. En el juego: `/intranet-vincular CODIGO`.
El backend vincula los identificadores verificados (license, Steam, Discord). Si la cuenta ya tiene Discord verificado y
FiveM reporta un Discord distinto, la vinculación se rechaza y queda auditada.

## Dependencias pendientes de verificar en tu servidor

- **Adaptador de baneos** (`Config.BanAdapter`): el dump contiene `bans`, `bm_bans`, `fivem_bans` y `sanctions` vacías;
  sin el código de los recursos no puede determinarse cuál está activo. Configúralo con las exports reales.
- **job2**: no es estándar en ESX. El bridge lo lee solo si el framework lo expone (`xPlayer.job2`).
- **Evento de reanimación**: `Config.ReviveClientEvent` (por defecto `esx_ambulancejob:revive`).
