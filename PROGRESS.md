# Progreso

Leyenda: ✅ implementado y verificado · 🟡 implementado con limitaciones · ⛔ bloqueado por dependencia externa · ⏳ pendiente

## Fases

| Fase | Estado |
|---|---|
| 1. Análisis SQL y recursos | ✅ `docs/database-analysis.md` |
| 2. Arquitectura y migraciones | ✅ `docs/architecture.md`, `migrations/0001–0006` |
| 3. Autenticación, cuentas y permisos | ✅ |
| 4. Diseño visual y componentes | ✅ |
| 5. Jugadores, facciones y mafias | ✅ |
| 6. Inventarios, vehículos, propiedades y economía | ✅ |
| 7. Staff, sanciones, tickets y bitácoras | ✅ (ver limitaciones) |
| 8. Bridge con FiveM | 🟡 verificado contra la API con un cliente que replica la firma Lua; no probado dentro de un servidor FiveM real |
| 9. Panel CEO y herramientas corporativas | ✅ |
| 10. Pruebas, seguridad, documentación | ✅ lint 0 avisos · typecheck · 107 pruebas Vitest · 7 E2E Playwright · build de producción |

## Funcionalidades

- ✅ Login usuario/contraseña (Argon2id), Discord OAuth2 (sin acceso por pertenencia), 2FA TOTP + códigos de recuperación, bloqueo progresivo, historial de accesos, sesiones activas, cierre remoto, revocación inmediata, cambio obligatorio de contraseña inicial.
- 🟡 Recuperación de contraseña: enlace de un solo uso emitido por un administrador y cambio tras verificar identidad con Discord. **No hay recuperación por email** (no existe servicio SMTP configurado).
- ✅ Vinculación de identidades: Discord OAuth2, código in-game (`/intranet-vincular`), vinculación manual auditada; normalización license / SteamID64 / steam hex / Discord.
- ✅ RBAC granular (70 permisos), roles por grado de `bm_admin_users`, overrides por usuario, departamentos, aprobaciones entre CEOs, protección del último CEO, navegación filtrada.
- ✅ Dashboard con datos reales (null + motivo cuando no hay fuente), filtros día/semana/mes/personalizado, gráficos.
- ✅ Jugadores: búsqueda en servidor (nombre, Steam, Discord, identifier, ID de sesión en vivo, trabajo), ficha con pestañas (general, estado en vivo/último/persistido, inventario ox, armas, economía, historial, bienes, conexiones, identificadores).
- ✅ Facciones dinámicas con clasificación administrativa; **jefes por grado máximo** (job/job2, alias fuera de servicio verificados, «Jefatura vacante»).
- ✅ Mafias con adaptadores por sistema; **jefes por rank = 1**, inconsistencias de `jefe_id`, inventario por stash de ox_inventory.
- ✅ Vehículos (hash joaat → modelo), propiedades con mapa virtual de GTA V, inventarios/stashes, búsqueda de poseedores, armas por serie, economía IC, sociedades, VIP (sin exponer códigos).
- ✅ Staff/RRHH: incorporar, ascender, descender, destituir, suspender, advertir, departamentos, supervisor, permisos, licencias, evaluaciones, objetivos con cumplimiento, restablecer acceso; motivo + confirmación + auditoría.
- ✅ Bitácoras unificadas sin duplicados, servicio manual, informes y CSV.
- ✅ Sanciones unificadas (6 fuentes, conservando origen), apelaciones/revisiones, solicitud de ban/unban/warn/kick vía bridge, anti-duplicado.
- 🟡 Tickets: flujo completo en la intranet (asignar, reclamar, transferir, prioridad, notas, escalar, cerrar con motivo, reabrir, evaluar, estadísticas). **Responder/cerrar en Discord** depende de un bot con API (no disponible).
- ✅ Notificaciones en tiempo real, preferencias, por rango y departamento, comunicados obligatorios con confirmación.
- ✅ Calendario, reuniones con acta, eventos, Kanban con comentarios, documentación versionada con permisos, expedientes, sugerencias y postulaciones (resolución si se habilita la escritura en FiveM), organigrama, informes ejecutivos, auditoría centralizada con verificación de integridad, seguridad, configuración, integraciones, estado del sistema.

## Bloqueado / pendiente (requiere acción del propietario)

- ⛔ **Adaptador de baneos** (`Config.BanAdapter`): sin el código del recurso activo no se pueden llamar sus exports. Las acciones ban/unban fallan de forma controlada hasta configurarlo.
- ⛔ **Bot de Discord** para responder tickets, cerrar canales y sincronizar bitácoras en tiempo real.
- ⛔ Verificación del bridge dentro de un servidor FiveM real (eventos ESX, `job2`, evento de reanimación).
- ⏳ **Adjuntos/evidencias como archivos**: no implementado (las evidencias se registran como texto/enlaces). Requiere decidir almacenamiento (disco local o S3) y escaneo antivirus.
- ⏳ Whitelist: no existe una tabla de whitelist en el dump (solo `jobs.whitelisted`); la sección no se muestra.
- ⏳ Imágenes de objetos/vehículos: requieren `ITEM_IMAGE_BASE_URL` / `VEHICLE_IMAGE_BASE_URL`.
- ⏳ GeoIP: requiere descargar GeoLite2.
- ⏳ Limpieza de tablas legacy inseguras (`administradores`, `intranet_sessions`) — requiere autorización.
- ℹ️ BullMQ no se incorporó: las tareas periódicas son ligeras y usan locks en Redis; se justificaría con colas pesadas (p. ej. exportaciones grandes).
