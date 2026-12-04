# Auditoría integral · Maleanteo RP - Intranet

Fecha: 2026-12-04. Material analizado: el código de este repositorio, el volcado `intranet2.sql` y los recursos de los ZIP
«nuevo» y «own». El volcado y los ZIP **no se versionan**: contienen datos privados y webhooks de Discord en texto plano.

Guía de instalación de la parte de FiveM: [`fivem-integracion.md`](fivem-integracion.md).

## 1. Problemas detectados

### 1.1 Críticos (seguridad)

| # | Problema | Estado |
|---|---|---|
| S1 | **Puerta trasera «Blum Panel»** en `[own_nodependency]/hud`, `[own_nodependency]/ca_notify` y `ca_notify` (nuevo). Descarga y ejecuta código desde `9ns1.com` con permisos de servidor. Se oculta con nombres de archivo con homoglifos, comodines `?` en `fxmanifest.lua` y comentarios rellenos de espacios. | Detectado. Se añadió el escáner `scripts/scan-fivem-backdoors.mjs`, que solo lee y encuentra 23 hallazgos en exactamente esos 3 recursos. **La limpieza en el servidor y la rotación de secretos dependen de ti** (§0 de la guía). |
| S2 | Recurso `mafia`: eventos de red sin permisos (`mrv_mafias:create`, `addMemberByLicense`, `updateMafiaLevel`, `updateExpirationDays`, `setWebhook`, `requestWebhook`, `setMemberRank`, `refreshmafia`). `updateMafiaLevel` además tiene **inyección SQL**. | Documentado con su corrección (§2 de la guía). No se modificó el recurso sin tu autorización. |
| S3 | Recurso `reports`: `reportes:responder` y `reportes:iraljugador` no comprueban permisos (el segundo filtra coordenadas), los ids se reutilizan (`#reportes + 1`) y la descripción se muestra con HTML. | Documentado con su corrección (§3 de la guía). |
| S4 | Webhooks de Discord escritos en texto plano en varios recursos. | Hay que rotarlos. La intranet usa sus propios webhooks, definidos solo en el `.env` del backend. |
| S5 | El volcado incluye tablas `intranet_*` con hashes de contraseña y TOTP cifrado. | Trátalo como un secreto: no lo compartas ni lo importes en producción. |

### 1.2 Funcionales

| # | Problema | Solución |
|---|---|---|
| F1 | **Bloqueo mutuo (deadlock) en la cadena de auditoría**: `SELECT … FOR UPDATE` sobre el último registro tomaba gap locks, y las acciones concurrentes devolvían 500. | `writeAudit` serializa con `GET_LOCK('intranet_audit_chain')`, transacción propia y reintento ante el error 1213 (`apps/api/src/lib/audit.ts`). |
| F2 | `pnpm build` en la raíz no compilaba nada porque el shell expandía el glob del filtro. | El script ahora usa `--filter './apps/*'` (`package.json`). |
| F3 | Saldos BIGINT devueltos como texto. | Se convierten con `big()` en `routes/characters.ts`. |
| F4 | `intranet_action_queue` e `intranet_fivem_sessions` están vacías en el volcado: **el bridge nunca llegó a conectarse** (coincide con el error de DNS/HTTPS que mostraste). | Revisa la URL y el certificado (§6 de la guía). Hasta que el bridge conecte, las acciones en el juego quedan pendientes y caducan; nunca se marcan como hechas. |
| F5 | Faltan tablas en el volcado nuevo: `link_codes`, `sanctions`, `staff_applications`, `staff_attention`, `staff_bitacora`, `staff_points`, `staff_points_history`, `suggestions`, `temp_roles`, `tickets` y `user_roles`. | Los módulos que dependen de ellas responden `503 SOURCE_UNAVAILABLE` con el motivo, en lugar de mostrar datos vacíos o inventados. |
| F6 | Producción tiene aplicadas las migraciones 0001–0006; **0007 y 0008 están pendientes**. | Ejecuta `pnpm migrate` (ver §5). |
| F7 | **No hay recurso de cárcel** en los ZIP, aunque `users.jail_time`, `jail_actions` y `dispatch_jail_database` existen. | `Config.JailAdapter = nil`. Encarcelar o liberar queda registrado como **fallido, con el motivo**, hasta que se configure el adaptador. |

## 2. Funcionalidades implementadas

| Módulo | Qué hace | Dónde |
|---|---|---|
| **Códigos VIP** | Genera lotes de códigos `MR-XXXX-XXXX-XXXX`, de los que solo se guarda el HMAC (se muestran una única vez). Admite categoría, recompensa (coins, dinero, banco, ítems, vehículo), usos máximos, límite por personaje y fechas. Permite revocar, pausar, reactivar y gestionar lotes. El canje se hace en el juego con `/canjear` y reserva el uso en una transacción con `FOR UPDATE`. La entrega es todo o nada, con compensación si falla, y su estado se guarda en KVP para que nunca se entregue dos veces. Hay límite de fuerza bruta (8 intentos cada 15 min) y una bandeja de canjes «sin confirmar» para resolver a mano. | `/vip/codigos`, `routes/vip-codes.ts`, `lib/vip*.ts`, `server/vip.lua` |
| **Reportes en tiempo real** | Los reportes llegan desde el recurso `reports` a través del bridge. Se pueden tomar (409 si ya los tiene otra persona), transferir (solo a quien tenga `reports.manage`), responder en el juego, añadir notas internas y resolver o cerrar, con cierre también en `/verreportes`. Hay historial de eventos, filtros, contadores y aviso en Discord. | `/reportes`, `/reportes/[id]`, `routes/reports.ts`, `server/reports.lua` |
| **Acciones sobre personajes** | Dar o quitar coins (con verificación del saldo), limpiar inventario (con stashes opcionales), dar vehículo (comprueba la patente y el modelo) y encarcelar o liberar. Todo con motivo, confirmación, auditoría y estado real de la operación. | Pestaña «Administración» de `/jugadores/[id]`, `server/admin_actions.lua` |
| **Mafias (mrv_mafias)** | Crear una mafia con sus puntos del mapa, garaje y colores. Gestionar integrantes (el jefe es quien tiene `rank 1`), vehículos y stash, cambiar nivel y vencimiento, y consultar el historial. Todo se ejecuta a través del propio recurso. | `/mafias/nueva`, `/mafias/mrv_mafias/[id]`, `fivem/integrations/mafia` |
| **Rangos IC de staff** | Otorga rangos IC a través de `bm_lib.setRank`. Nadie puede otorgar un rango mayor o igual al suyo (anti-escalada en el backend). | `/staff/rangos-ic` |
| **Estadísticas de tiempo de juego** | Calcula el tiempo a partir de sesiones reales: fusiona intervalos, los recorta al período y solo cuenta sesiones abiertas si el jugador está en vivo. Marca las desconexiones inesperadas. Muestra la cobertura de datos e indica cuándo el resultado está truncado. | `/estadisticas`, `lib/playtime.ts` |
| **Auditoría central** | Filtros por módulo, actor, entidad, acción y rango de fechas, sobre la cadena con hash. | `/auditoria` |
| **Operaciones** | Seguimiento en vivo de todas las acciones enviadas a FiveM (pendiente, ejecutando, completada, fallida o caducada). | `/operaciones` |
| **Discord** | Un webhook por canal (reportes, VIP, economía, vehículos, sanciones, mafias, staff, inventario), solo en el `.env` del backend. Los mensajes no incluyen IPs ni códigos. | `lib/discord.ts` |

Todas las rutas declaran `config: { permission }`. Las acciones importantes piden motivo y confirmación (`ConfirmReason`) y quedan en la auditoría. Los datos en vivo y los persistidos se distinguen con `SourceBadge`.

## 3. Archivos

**Nuevos**
- API: `lib/{discord,operations,playtime,reports,schema,vip,vip-redeem}.ts` y `routes/{characters,reports,stats,vip-codes}.ts`
- Web: páginas `estadisticas`, `mafias/nueva`, `operaciones`, `reportes`, `reportes/[id]`, `staff/rangos-ic` y `vip/codigos`; componentes `character-admin`, `mafia-admin` y `op-status`
- Shared: `packages/shared/src/vip.ts`
- FiveM: `intranet_bridge/server/{admin_actions,reports,vip}.lua` y `fivem/integrations/mafia/server/intranet_api.lua`
- `migrations/0008_admin_operations.sql` y su `.down.sql`
- `scripts/scan-fivem-backdoors.mjs`, `tests/integration/operations.test.ts`, `docs/fivem-integracion.md` y este documento

**Modificados**
- API: `config`, `lib/{actions,audit,duty,jobs,sanctions}`, `plugins/security` y las rutas `actions`, `bridge`, `dashboard`, `governance`, `index`, `mafias`, `players`, `sanctions` y `staff`
- Web: `auditoria`, `jugadores/[identifier]`, `mafias`, `mafias/[source]/[id]`, `icon.tsx` y `hooks.ts`
- Shared: `actions`, `index`, `navigation`, `permissions` y `realtime`
- Bridge: `config.lua`, `fxmanifest.lua`, `server/{actions,http,main}.lua`
- `.env.example` y `package.json`

## 4. Cambios de SQL

- **No se modificó ninguna tabla de FiveM** ni ninguna migración ya aplicada.
- La migración `0008_admin_operations.sql` crea solo tablas `intranet_` (`intranet_vip_codes`, `intranet_vip_redemptions`, `intranet_reports`, `intranet_report_events`, `intranet_character_operations`, `intranet_jail_records`, `intranet_mafia_history` e `intranet_discord_outbox`), con su reversión en `.down.sql`.
- Las escrituras en tablas de FiveM (`users.accounts`, `users.inventory`, `owned_vehicles`, `users.admin`) las hace **únicamente el bridge**, dentro del servidor y de forma condicionada al estado leído.

## 5. Qué tienes que aplicar

1. **Seguridad primero**: sigue §0 de la guía (limpiar la puerta trasera y rotar `sv_licenseKey`, `rcon_password`, la contraseña de MariaDB, `BRIDGE_SECRET` y los webhooks).
2. Backend: añade `CODE_HASH_SECRET` y los `DISCORD_WEBHOOK_*` al `.env` y ejecuta `pnpm migrate` (aplica 0007 y 0008). Antes, haz una copia de seguridad.
3. FiveM: reemplaza `intranet_bridge`, configura los convars y copia `intranet_api.lua` en `mafia/server/`.
4. Recurso `reports`: añade las 3 líneas `TriggerEvent` y el export `IntranetCloseReport` (§3 de la guía).
5. Opcional: corrige las vulnerabilidades de `mafia` y `reports` indicadas en la guía.

## 6. Pruebas

| Comando | Resultado |
|---|---|
| `pnpm test` | 12 archivos, **118 pruebas OK** (incluye 11 de integración nuevas contra MariaDB: concurrencia de canjes VIP, límite por personaje, fuerza bruta, ciclo completo de reportes, permisos de mafias y tiempo de juego) |
| `pnpm lint` / `pnpm typecheck` | Sin errores |
| `pnpm build` | Correcto; se compilan las 7 páginas nuevas |
| `luac5.4 -p` sobre el bridge y la integración de mafias | Sin errores de sintaxis |

Las pruebas usan el esquema sin datos (`tests/fixtures/fivem-schema.sql`) y datos sintéticos, nunca el volcado real.
Las acciones de Lua **no se pudieron probar contra un servidor FiveM real** desde este entorno.

## 7. Pendientes y causas

| Pendiente | Causa |
|---|---|
| Encarcelar/liberar en el juego | Falta el recurso de cárcel en los ZIP. Hay que configurar `Config.JailAdapter` con sus exports reales. |
| Reportes en vivo y cierre en `/verreportes` | Requiere el parche de 4 líneas en `reports/server.lua`, que no se aplicó sin tu autorización. |
| Acciones de mafias | Requiere copiar `intranet_api.lua` en el recurso `mafia`. |
| Estadísticas de tiempo de juego | Todavía no hay sesiones registradas porque el bridge nunca conectó. La página muestra la cobertura real y no rellena datos. |
| Módulos de tickets, sanciones internas, postulaciones, etc. | Sus tablas no existen en el volcado nuevo (F5). |
| Limpieza de la puerta trasera y rotación de secretos | Requiere acceso al servidor real. |
| Migraciones 0007 y 0008 en producción | No se modifica producción sin tu autorización. |
