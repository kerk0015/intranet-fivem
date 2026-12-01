# Fase 1 · Análisis de la base de datos `mdp`

Origen: `intranet.sql` (HeidiSQL, MariaDB 10.11.19, 214 tablas). El dump **no se versiona** ni se importa en producción.
Para pruebas se usa solo la **estructura** de las 59 tablas que consume la intranet (`tests/fixtures/fivem-schema.sql`,
sin registros) y datos **sintéticos** (`tests/fixtures/fivem-sample.sql`).

## 1. Sistemas identificados

| Sistema / recurso | Tablas | Estado según el dump |
|---|---|---|
| ESX (núcleo) | `users` (31), `jobs` (137 filas / 64 únicos), `job_grades` (488 / 413 únicos), `items` (65), `licenses`, `user_licenses`, `addon_account(_data)`, `addon_inventory(_items)`, `datastore(_data)`, `billing`, `banking`, `fine_types`, `multicharacter_slots` | **Activo**. Personaje único: `users.identifier` es la license (40 hex) sin prefijo `charN:`, `multicharacter_slots` vacía |
| **ox_inventory** | `users.inventory` (formato `[{slot,name,count,metadata}]`), `ox_inventory` (stashes), `owned_vehicles.trunk/glovebox` | **Inventario activo**. `users.loadout` (ESX legacy) vacío en todas las filas |
| Inventario legacy (estilo qs) | `inventory_trunk`, `inventory_glovebox` (1 fila), `inventory_stash`, `inventory_clothes`, `inventory_metadata` | Residual. Se muestra aparte, **nunca se combina** con ox_inventory |
| Vehículos ESX | `owned_vehicles` (21), `vehicles` (94), `vehicle_categories`, `rented_vehicles`, `vehicle_sold`, `cardealer_vehicles` | Activo. `owned_vehicles.vehicle` guarda solo el **hash** del modelo → se resuelve con joaat contra `vehicles.model` |
| Housing (estilo qb/qs) | `player_houses` (7), `houselocations` (0), `house_bills` (770), `house_rents`, `house_decorations`, `house_objects`, `house_plants` | Activo (facturas recientes). `houselocations` vacía: las coordenadas pueden no estar disponibles |
| esx_property | `properties` (42), `owned_properties` (0) | Catálogo presente, sin propietarios |
| Jobs creator | `jobs_data` (37), `jobs_garages`, `jobs_armories`, `jobs_shops`, `jobs_wardrobes` | Activo (marcadores por trabajo) |
| Panel admin "bm" | `bm_admin_users` (1), `bm_bans`, `bm_ban_identifiers`, `bm_ban_logs`, `bm_mafias` | `bm_admin_users` es la fuente de grados (comentario de columna: 0/30/50/80/90/100) |
| Panel admin legacy | `administradores` (3), `rangos_administradores` (14), `staffweb` (2), `staff_perms`, `intranet_sessions` (1) | Obsoleto e **inseguro** (ver §4) |
| Bot de Discord | `tickets`, `points` (1.345), `points_ic`, `sanctions`, `suggestions`, `staff_applications`, `staff_attention`, `staff_bitacora`, `staff_points(_history)`, `discord_bitacoras`, `discord_bitacora_sessions`, `link_codes`, `temp_roles`, `user_roles`, `giveaways*`, `examenes_aprobados`, `bitacora_streamers`, `communityservice` | Activo (`points` con datos); el resto vacío en el dump |
| Baneos | `bans` (AUTO_INCREMENT=146, 0 filas), `fivem_bans`, `bm_bans`, `sanctions` | **Indeterminado**: todas vacías. `bans` se usó históricamente. Ver dependencia "adaptador de baneos" |
| Mafias | `mrv_mafias` (2), `bm_mafias` (0), `arg_mafias` (0), `mafias_stock`, `cansen_stock` | **`mrv_mafias` activo**: tiene datos y su stash existe en `ox_inventory` (`la28`) |
| Teléfono (lb-phone) | 74 tablas `phone_*`, `phones`, `twitter_accounts`, `tor_accounts` | **Excluidas**: conversaciones privadas y credenciales |
| MDT / dispatch | `dispatch_*` (9 tablas) | Vacías; no utilizadas |
| VIP / tienda | `tropi_vip`, `tropi_store_codes`, `tropi_boosts`, `nord_vip`, `nord_store_codes`, `nord_armas_*`, `vip_players`, `vip_rewards`, `boost_codes`, `kits_codes`, `compras_info` | `tropi_vip` activo. **Los códigos canjeables y `compras_info` (pagos MercadoPago) nunca se exponen** |
| HUD / estado | `codem_hud_data` (stress), `dead_players`, `users.status` (esx_status: hunger/thirst) | Estrés solo vía `codem_hud_data` |
| Varios | `casino_*`, `dpkeybinds`, `rd_animations_*`, `radiocar*`, `renzu_customs`, `kaves_mechanics`, `player_*`, `chat_prefixes`, `battlepass`, `zonarotacion_data`, `marijuanaplants`, `savana_restaurant`, `cetz_streamers`, `buty_jobs*`, `dream_jobs`, `job_levels`, `facturacion_*`, `gacha_peds`, `vehiculos*` | Fuera del alcance de la intranet (salvo `kaves_mechanics` para mejoras de vehículos) |

## 2. Relaciones (implícitas; el dump casi no declara FKs)

```
users.identifier (license hex) ─┬─ owned_vehicles.owner ── owned_vehicles.plate ─┬─ inventory_trunk/glovebox.plate (legacy)
                                ├─ billing.identifier                            └─ kaves_mechanics.plate, vehicle_sold.plate
                                ├─ banking.identifier
                                ├─ player_houses.owner / citizenid / keyholders[] ── house_bills.house, house_rents.house, houselocations.name
                                ├─ owned_properties.owner ── properties.name
                                ├─ codem_hud_data.identifier, dead_players.identifier, ck_logs.target_identifier
                                ├─ mrv_mafias.metadata.members{<license>: {rank, name}}
                                ├─ tropi_vip.identifier / vip_players.identifier  (con prefijo "license:")
                                └─ users.job/job2 ── jobs.name ── job_grades.job_name (+grade) ── jobs_data.job_name ── jobs_garages.marker_id
users.discord_id ── tickets.user_id, sanctions.user_id, bm_admin_users.discord_id, link_codes.discord_id
bm_admin_users.steam_id (steam HEX) ≡ users.steam (SteamID64)  → conversión hex↔decimal
bm_bans.ban_id ── bm_ban_identifiers.ban_id (FK declarada), bm_ban_logs.ban_id
discord_bitacoras.id ── discord_bitacora_sessions.bitacora_id (FK declarada)
addon_account_data.account_name = 'society_' + jobs.name (owner NULL = cuenta compartida)
ox_inventory.name = mrv_mafias.name (stash de la mafia)
```

## 3. Estructuras JSON analizadas

| Columna | Formato verificado | Tratamiento |
|---|---|---|
| `users.accounts` | `{"money","bank","black_money","vip"}` | `parseEsxAccounts`; agregados con `JSON_VALUE` en SQL |
| `users.inventory` | ox_inventory: `[{slot,name,count,metadata:{serial,durability,ammo,components,registered}}]` | `parseOxInventory` (oculta `pin/password/token/code` de metadata) |
| `users.status` | `[{name:"hunger",percent,val}]` | `parseEsxStatus` |
| `users.metadata`, `users.warns`, `users.loadout` | `[]` en todas las filas | Lectura defensiva |
| `mrv_mafias.metadata` | `{members:{<license>:{rank,name}}, vehicleList, garage, ...}` | `analyzeMafia` (jefe = rank 1) |
| `mrv_mafias.discord_ids` | `{<discord_id>:{name,rank}}` | Solo contraste de inconsistencias |
| `owned_vehicles.vehicle` | ESX vehicle props (`model` = hash con o sin signo) | joaat + variantes con signo |
| `player_houses.keyholders` | `["<license>", ...]` | Lista de titulares |
| `house_bills.breakdown` | `{"internet","water","electricity"}` | Desglose |
| `datastore_data.data` | `'{}'` (con comillas simples literales) | `safeJsonParse` las elimina |

Todas las lecturas usan `safeJsonParse` (no lanza excepciones, limita a 5 MB).

## 4. Hallazgos e inconsistencias (no se modificó nada; requieren decisión del propietario)

1. **`administradores`**: contraseñas en **texto plano** (2 filas) y una cifrada con CryptoJS AES (reversible). **No se reutilizan**; se recomienda vaciar la tabla (requiere autorización).
2. **`intranet_sessions`**: `created_at` es `DATE` y la columna `ip` guarda la IP en claro. Sustituida por `intranet_auth_sessions` (DATETIME(3), IP cifrada y enmascarada).
3. **`bm_admin_users.grade = 99`** (única fila): no es un grado canónico. La intranet lo trata como **COO (90)**, nunca como CEO.
4. **`users.steam` con snowflakes de Discord** en 3 filas. Se detecta y se muestra un aviso; nunca se usa como SteamID.
5. **Formatos de identificador distintos**: `users.identifier` (hex), `tropi_vip`/`player_xp` (`license:hex`), `bm_admin_users.steam_id` (steam hex), `staffweb.steam` (SteamID64), `points_ic.userId` (`steam:hex`). Todo pasa por `normalizeIdentifier`.
6. **Tablas sin clave primaria con duplicados**: `jobs` (137/64), `job_grades` (488/413 pares job-grado), `addon_account` (334/80), `addon_inventory` (170/77), `datastore` (192/81), `licenses` (1.697/9); cuentas `society_*` duplicadas en `addon_account_data`. Las consultas agrupan; la UI señala los duplicados.
7. **`mrv_mafias`**: integrante con clave `"6"` (no es un identifier) y `discord_ids` desincronizado de `metadata.members`. Se reportan como inconsistencias.
8. **`staffweb.idFiveM`** no existe en `users` (datos obsoletos).
9. **`users` no tiene fecha de alta**: "jugadores nuevos" se calcula desde la primera conexión registrada por el bridge.
10. **`users.tiempo_acumulado`**: unidad no verificable (todo 0 excepto pruebas). Se muestra el valor crudo.
11. **Colaciones mezcladas** (113 tablas `utf8mb4_unicode_ci`, 76 `utf8mb4_general_ci`, 16 `utf8mb3`, 9 `latin1`): los JOIN y UNION entre tablas convierten explícitamente la colación.
12. **Columnas sensibles excluidas** de toda consulta: `users.pincode`, `bans.ip`, `bans.tokens`, `*.code`/`vip_code`, `compras_info`, `phone_*`, `tor_accounts`/`twitter_accounts.password`.

## 5. Datos que requieren tiempo real (bridge)

Vida (no existe columna en `users`), chaleco actual, ID de sesión, ping, conectados, estado de servicio del Staff, catálogo de objetos de ox_inventory (`exports.ox_inventory:Items()`), conexiones/desconexiones con IP, ejecución de acciones. `users.online`/`last_server_id` se usan solo como dato persistido de respaldo cuando FiveM está desconectado.

## 6. Recursos activos

Sin acceso al código del servidor FiveM, la determinación es **por evidencia en los datos** (filas, AUTO_INCREMENT, referencias cruzadas). El bridge informa en cada heartbeat el estado de `es_extended`, `ox_inventory`, `oxmysql`, `esx_ambulancejob` y `mrv_mafias` (visible en *Estado del sistema*), lo que permite confirmarlo en producción.
