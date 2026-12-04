# Informe final

## Funcionalidades desarrolladas

Ver el detalle en [`PROGRESS.md`](../PROGRESS.md). En resumen: autenticación completa (contraseña Argon2id, Discord OAuth2, 2FA, sesiones, bloqueo, recuperación por enlace), RBAC granular con jerarquía y aprobaciones, 55 rutas de interfaz organizadas según el menú solicitado, 164 operaciones de API documentadas en OpenAPI, tiempo real (Socket.IO), recurso `intranet_bridge` y auditoría inmutable.

## Tablas existentes utilizadas (59, solo lectura salvo indicación)

`users`, `jobs`, `job_grades`, `jobs_data`, `jobs_garages`, `items`, `ox_inventory`, `inventory_trunk`, `inventory_glovebox`, `owned_vehicles`, `vehicles`, `vehicle_categories`, `rented_vehicles`, `vehicle_sold`, `kaves_mechanics`, `player_houses`, `houselocations`, `house_bills`, `house_rents`, `properties`, `owned_properties`, `addon_account`, `addon_account_data`, `billing`, `banking`, `codem_hud_data`, `dead_players`, `tropi_vip`, `tropi_store_codes` (solo recuento), `nord_vip`, `nord_store_codes` (solo recuento), `vip_players`, `mrv_mafias`, `bm_mafias`, `arg_mafias`, `bm_admin_users` (escritura opcional de `grade`/`active`), `admin_permissions`, `rangos_administradores`, `staffweb`, `link_codes`, `bm_bans`, `bm_ban_identifiers`, `bm_ban_logs`, `fivem_bans`, `bans`, `sanctions`, `communityservice`, `ck_logs`, `tickets`, `points`, `staff_points`, `staff_bitacora`, `discord_bitacoras`, `discord_bitacora_sessions`, `staff_applications` y `suggestions` (escritura opcional del estado), `admin_action_logs`, `fivem_events`, `audit_logs`.

## Nuevas migraciones (`migrations/`)

| Archivo | Tablas |
|---|---|
| 0001_auth_and_identity | `intranet_users`, `intranet_identity_links`, `intranet_auth_sessions` (sustituye a `intranet_sessions` con DATETIME(3) e IP cifrada), `intranet_connection_logs`, `intranet_password_resets` |
| 0002_rbac_departments | `intranet_permissions`, `intranet_roles`, `intranet_role_permissions`, `intranet_user_roles`, `intranet_user_permissions`, `intranet_departments` (12 sembrados), `intranet_department_members`, `intranet_approvals` |
| 0003_staff_hr | `intranet_staff_history`, `intranet_staff_evaluations`, `intranet_staff_notes`, `intranet_staff_leaves`, `intranet_staff_objectives`, `intranet_duty_sessions` |
| 0004_corporate | `intranet_notifications`, `intranet_notification_preferences`, `intranet_announcements`, `intranet_announcement_reads`, `intranet_tasks`, `intranet_task_comments`, `intranet_calendar_events`, `intranet_calendar_attendees`, `intranet_documents`, `intranet_document_versions`, `intranet_cases`, `intranet_case_entries` |
| 0005_operations | `intranet_action_queue`, `intranet_server_samples`, `intranet_fivem_sessions`, `intranet_player_last_state`, `intranet_settings`, `intranet_job_settings`, `intranet_mafia_settings`, `intranet_item_catalog`, `intranet_ticket_meta`, `intranet_ticket_events`, `intranet_sanction_reviews` |
| 0006_audit | `intranet_audit_logs` + triggers de inmutabilidad |
| 0007_branding | (sin tablas) nombre del servidor «Maleanteo RP» en `intranet_settings` si seguía el valor por defecto |

## Recursos creados

- `fivem/intranet_bridge` (fxmanifest, config, servidor con SHA-256/HMAC en Lua 5.4, jugadores, acciones, eventos, exports `SetStaffDuty` y `LogAdminEvent`, comando `/intranet-vincular`).
- `deploy/` (Nginx, systemd, PM2), `scripts/sql/create-users.sql`, `scripts/reset-test-db.sh`, `scripts/smoke.mjs`.

## Decisiones arquitectónicas

Ver [`architecture.md`](architecture.md). Destacan: SQL parametrizado sin ORM sobre un esquema heredado heterogéneo; pools separados de lectura/escritura; bridge saliente firmado; ninguna escritura directa en tablas de baneos; fusión de bitácoras sin duplicados; auditoría encadenada inmutable.

## Pruebas realizadas (todas en verde)

- **63 unitarias**: normalización de identificadores (formatos reales del dump), grados y RBAC, anti-escalamiento (autoascenso, pares, último CEO, aprobaciones), jefes de facción (grado máximo, job2, off-duty, vacante), jefes de mafia (rank 1, `jefe_id`, claves inválidas), JSON defensivo, inventario ox, Argon2id, TOTP, AES-GCM, bloqueo, firma del bridge (vector compartido con Lua), auditoría, fusión de bitácoras.
- **44 de integración** contra MariaDB 10.11 real: login, CSRF/Origin, rate limit, bloqueo, contraseña inicial, 2FA, sesiones y cierre remoto, revocación inmediata, grado 99, recuperación de un solo uso, permisos por rango, acceso exclusivo CEO, escalamiento, aprobaciones, destitución, escritura en `bm_admin_users`, jefaturas por API, búsqueda de jugadores, datos en vivo vs persistidos, inventario y auditoría de lecturas sensibles, sanciones unificadas y apelaciones, tickets, comunicados obligatorios, IDOR en tareas, bridge (firma, reloj, replay, eventos idempotentes, IP cifrada, desconexión de FiveM, cola de acciones), vinculación in-game (con rechazo por Discord distinto), inmutabilidad y cadena de auditoría, rendimiento con 5.000 personajes.
- **7 E2E** (Playwright, escritorio y móvil): login, redirección, navegación filtrada, 2FA y ficha de jugador, Ctrl+K y tema, acción de Staff con motivo, menú responsive sin desbordamiento.
- Verificación visual con capturas, lint, typecheck y build de producción.

Las pruebas detectaron y se corrigieron: ambigüedad SteamID64/Discord, validación antes de autorización, PATCH de tareas que borraba campos, columnas JSON de MariaDB, rewrites de Socket.IO, remontaje por transición de página, reversión del tema y etiquetas de formulario no asociadas.

## Dependencias pendientes

Adaptador de baneos del recurso activo, bot de Discord con API, prueba del bridge en un servidor FiveM real, adjuntos de archivos, imágenes de objetos/vehículos, GeoLite2. Detalle en `PROGRESS.md`.

## Instalación y primera cuenta CEO

Ver [`deployment.md`](deployment.md) §1–§5: `pnpm migrate` y `pnpm create-ceo -- --username direccion --display "Dirección General"` (contraseña temporal mostrada una vez; cambio y 2FA obligatorios en el primer acceso).
