# Arquitectura

```
 Navegador ──HTTPS──► Nginx / NPM / Cloudflare
                        ├── /            → apps/web  (Next.js 16, App Router, :3000)
                        ├── /api/*       → apps/api  (Fastify 5, :4000)  ──► MariaDB `mdp` (pools RO / RW acotado / intranet_*)
                        └── /socket.io/  → apps/api  (Socket.IO)        ──► Redis (caché, anti-replay, rate limit, adapter)
 Servidor FiveM ── intranet_bridge (Lua) ──HTTPS firmado (HMAC)──► /api/bridge/*   (FiveM inicia todas las conexiones)
```

## Monorepo (pnpm workspaces)

| Ruta | Contenido |
|---|---|
| `apps/api` | API REST + Socket.IO. `src/routes/*` por módulo, `src/lib/*` servicios, `src/plugins/security.ts` (auth, permisos, CSRF, errores) |
| `apps/web` | Interfaz. `src/app/(app)/*` páginas protegidas, `src/components/ui` (estilo shadcn sobre Radix), `src/components/*` reutilizables |
| `packages/shared` | Lógica pura compartida: identificadores, grados, permisos, jerarquía, jefaturas, mafias, inventario, navegación, esquemas Zod |
| `packages/database` | Pools mysql2 parametrizados, migrador versionado con checksums |
| `packages/auth` | Argon2id, TOTP, AES-256-GCM, tokens, firma del bridge, bloqueo |
| `fivem/intranet_bridge` | Recurso Lua (SHA-256/HMAC en Lua puro, acciones en lista cerrada) |
| `migrations/` | `0001`–`0006` (`intranet_*`), idempotentes, MariaDB 10.11 |
| `tests/` | `integration/` (MariaDB real), `e2e/` (Playwright), `fixtures/` |

## Decisiones

1. **Sin Drizzle**: consultas parametrizadas con `mysql2` (`execute` para valores; `query` solo para listas `IN (?)` que mysql2 escapa). El esquema existente es heterogéneo (sin PK, colaciones mezcladas); SQL explícito evita mapeos erróneos. Las columnas de ordenamiento pasan por lista blanca (`safeSort`).
2. **Tres pools**: lectura de FiveM, escritura acotada de FiveM (opcional, deshabilitada por defecto) e intranet. Nunca se hace JOIN entre pools: se resuelve en dos consultas por lote (sin N+1).
3. **Autenticación propia con bibliotecas mantenidas** (`@node-rs/argon2`, `@oslojs/otp`, `@oslojs/encoding`, `arctic` para Discord): sesiones opacas (token de 256 bits, solo su SHA-256 en BD), cookie HttpOnly/SameSite=Lax/Secure, expiración absoluta + por inactividad.
4. **Seguridad por defecto**: toda ruta exige sesión salvo `config.public`; los permisos se declaran por ruta y se comprueban en `preValidation` (antes de validar el cuerpo).
5. **Grado efectivo**: `bm_admin_users.grade` para cuentas vinculadas (fuente de verdad del juego), `base_grade` para cuentas solo-intranet. Grados no canónicos se redondean hacia abajo. Caché de 15 s → la revocación en el juego se refleja en ≤15 s; las destituciones desde la intranet son inmediatas (sesiones revocadas + desconexión del socket).
6. **Bridge saliente**: FiveM no abre puertos; envía heartbeats/snapshots/eventos y recoge acciones (`claim` con `FOR UPDATE SKIP LOCKED`). Estado en vivo en Redis con caducidad por heartbeat (90 s).
7. **No se escribe en tablas de baneos**: las sanciones se ejecutan en FiveM mediante `Config.BanAdapter` del recurso activo; la intranet registra la solicitud, el resultado y las revisiones (`intranet_sanction_reviews`).
8. **Tickets**: la tabla `tickets` pertenece al bot; el flujo extendido vive en `intranet_ticket_meta/events`.
9. **Bitácoras sin duplicar**: se leen `staff_bitacora`, `discord_bitacora_sessions` e `intranet_duty_sessions` y se **fusionan intervalos solapados**.
10. **Auditoría inmutable**: `intranet_audit_logs` con cadena de hashes SHA-256 y triggers que bloquean UPDATE/DELETE; verificación desde la UI.
11. **Frontend**: datos con TanStack Query (cliente), sin SSR de datos sensibles. TanStack Table v8 (API estable conocida; v9 es mayor y reciente). Tailwind v4 con tokens CSS configurables; paleta de gráficos categórica validada para daltonismo (no reutiliza colores de estado).
12. **Next.js rewrites** `/api` y `/socket.io` hacia la API para operar en un solo origen; en producción Nginx los enruta directamente (necesario para WebSocket). Los rewrites se fijan en el build (`API_INTERNAL_URL`).
13. **Zonas horarias**: todo en UTC (sesión MariaDB `+00:00`, `timezone: 'Z'` en mysql2); visualización en `America/Argentina/Buenos_Aires`.
