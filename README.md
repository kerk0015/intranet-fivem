# Maleanteo RP - Intranet

Intranet de uso interno para administrar el servidor FiveM Roleplay de Maleanteo RP (ESX + ox_inventory). Sirve para gestionar
jugadores, facciones, mafias, bienes, economía IC, Staff/RRHH, reportes, códigos VIP, sanciones y auditoría. Se conecta en tiempo
real con el juego mediante el recurso `intranet_bridge`.

> ⚠️ **Antes de instalar**: en los recursos del servidor se encontró una puerta trasera («Blum Panel», `9ns1.com`).
> Sigue la sección 0 de [docs/fivem-integracion.md](docs/fivem-integracion.md) y rota los secretos.

## Módulos

| Módulo | Ruta | Descripción |
|---|---|---|
| Dashboard | `/dashboard` | Jugadores en vivo, estado del bridge e indicadores. |
| Jugadores | `/jugadores` | Ficha del personaje, inventario, bienes, historial y pestaña **Administración**: coins, limpiar inventario, vehículos, prisión. |
| Facciones | `/facciones` | Trabajos y jefaturas (el jefe es quien tiene el grado máximo de `job_grades`). |
| Mafias | `/mafias` | mrv_mafias: crear la mafia con sus puntos del mapa, integrantes (el jefe es quien tiene `rank 1`), vehículos, stash e historial. |
| Reportes en vivo | `/reportes` | Tomar, transferir, responder en el juego, notas internas, cerrar, historial y aviso en Discord. |
| Códigos VIP | `/vip/codigos` | Generación de lotes y canje IC con `/canjear`, sin entregas duplicadas y seguro ante concurrencia. |
| Staff | `/staff`, `/staff/rangos-ic` | RRHH y rangos IC a través de bm_lib, con protección contra la escalada de privilegios. |
| Estadísticas | `/estadisticas` | Tiempo de juego calculado a partir de sesiones reales. |
| Operaciones | `/operaciones` | Estado en vivo de cada acción enviada a FiveM. |
| Auditoría | `/auditoria` | Registro encadenado con hash y filtros por módulo, actor, entidad y fechas. |
| Dirección / Seguridad / Sistema | `/direccion`, `/seguridad`, `/sistema` | Roles, permisos, sesiones y salud del sistema. |

## Stack

- **Web**: Next.js 16, React 19, Tailwind CSS 4, Radix/shadcn, TanStack Query/Table, Recharts.
- **API**: Fastify 5, Zod, Socket.IO, Redis, MariaDB 10.11 (mysql2), Argon2id, TOTP, Discord OAuth2.
- **FiveM**: Lua (ESX, ox_inventory, OneSync) con el recurso `intranet_bridge`.

Todo el proyecto usa TypeScript estricto.

## Estructura

```
apps/api               API REST + tiempo real (Socket.IO)
apps/web               Interfaz web (español, modo oscuro)
packages/shared        Reglas de dominio (identificadores, permisos, jefaturas, VIP, navegación)
packages/database      Pools SQL y migrador versionado con checksums
packages/auth          Contraseñas, TOTP, cifrado, firma HMAC del bridge
fivem/intranet_bridge  Recurso de FiveM (acciones, reportes, canje VIP)
fivem/integrations     Exports para recursos existentes (mafia/intranet_api.lua)
migrations/            Tablas intranet_* (0001–0008)
scripts/               Utilidades (reset de base de pruebas, escáner de puertas traseras)
tests/                 Integración (MariaDB), E2E (Playwright), esquema sintético
docs/                  Documentación
deploy/                Nginx, systemd, PM2
```

## Requisitos

- Node.js ≥ 22.12 y pnpm 10
- MariaDB 10.11 con la base de FiveM (`mdp`), **no expuesta a Internet**
- Redis (opcional en desarrollo, recomendado en producción)
- Servidor FiveM con `oxmysql`, `es_extended`, `ox_inventory`, `bm_lib` y `bm_bans`

## Inicio rápido (desarrollo)

```bash
pnpm install
cp .env.example .env          # NODE_ENV=development, COOKIE_SECURE=false, PUBLIC_URL=http://localhost:3000
pnpm migrate                  # crea solo tablas intranet_*
pnpm create-ceo -- --username direccion --display "Dirección General"
pnpm --filter @intranet/api dev   # :4000 (Swagger en /api/docs fuera de producción)
pnpm --filter @intranet/web dev   # :3000
```

Para una base de pruebas local que solo tenga la estructura, sin datos: `scripts/reset-test-db.sh <dump> mdp_test`.

## Configuración (`.env`)

| Grupo | Variables |
|---|---|
| Base FiveM (solo lectura) | `FIVEM_DB_HOST`, `FIVEM_DB_NAME`, `FIVEM_DB_READ_USER`, `FIVEM_DB_READ_PASSWORD` (`FIVEM_DB_WRITES_ENABLED=false` por defecto) |
| Base intranet | `INTRANET_DB_*`, `INTRANET_MIGRATION_DB_*` |
| Sesión y cifrado | `DATA_ENCRYPTION_KEY`, `IP_HASH_SECRET`, `CODE_HASH_SECRET`, `SESSION_*`, `COOKIE_SECURE` |
| Bridge | `BRIDGE_ID`, `BRIDGE_SECRET` (el mismo valor que `intranet_bridge_secret` en `server.cfg`), `BRIDGE_ALLOWED_IPS` |
| Discord OAuth | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_REDIRECT_URI`, `DISCORD_GUILD_ID` |
| Discord avisos | `DISCORD_WEBHOOK_{REPORTS,VIP,ECONOMY,VEHICLES,SANCTIONS,MAFIAS,STAFF,INVENTORY}` |

Los secretos y webhooks se guardan **solo en el backend** y nunca se envían al navegador. Ver `.env.example` para el detalle.

## Conexión con FiveM

1. Copia `fivem/intranet_bridge` a `resources/` y añade lo siguiente a `server.cfg`:
   ```cfg
   set intranet_bridge_url "https://intranet.tudominio.com"
   set intranet_bridge_secret "MISMO_VALOR_QUE_BRIDGE_SECRET"
   set intranet_mafia_resource "mafia"
   set intranet_reports_resource "reports"
   ensure intranet_bridge
   ```
2. Copia `fivem/integrations/mafia/server/intranet_api.lua` en `mafia/server/`.
3. Añade el parche de 4 líneas al recurso `reports`.
4. En la consola de FiveM debe aparecer `Conectado con la intranet`.

Guía completa, con la tabla de acciones, las vulnerabilidades de los recursos y lo que falta (prisión):
**[docs/fivem-integracion.md](docs/fivem-integracion.md)**.

## Seguridad

- Los permisos se comprueban siempre en el backend (`config: { permission }` en cada ruta).
- Las acciones importantes piden motivo y confirmación y quedan en la auditoría encadenada.
- La intranet no escribe directamente en las tablas de FiveM: las acciones pasan por el bridge, con firma HMAC.
- Contraseñas con Argon2id, TOTP obligatorio, códigos VIP guardados como HMAC, IPs con hash y sin IPs completas en listados ni en Discord.
- **Nunca versiones el volcado de la base (`intranet*.sql`) ni los ZIP de recursos**: contienen datos privados y webhooks.
- Escáner de puertas traseras (solo lectura): `node scripts/scan-fivem-backdoors.mjs /ruta/a/resources`

## Calidad

```bash
pnpm lint         # ESLint, 0 avisos
pnpm typecheck
pnpm test         # 118 pruebas (unitarias + integración contra MariaDB con datos sintéticos)
pnpm test:e2e     # Playwright (escritorio y móvil)
pnpm build
```

## Producción

Ver **[docs/deployment.md](docs/deployment.md)** (Nginx, systemd/PM2, HTTPS). Haz una copia de seguridad de la base y luego
ejecuta `pnpm migrate`: las migraciones solo crean tablas `intranet_*` y nunca modifican las de FiveM.

## Documentación

- [Auditoría integral (informe)](docs/auditoria-integral.md)
- [Integración con FiveM](docs/fivem-integracion.md)
- [Análisis de la base de datos](docs/database-analysis.md)
- [Arquitectura](docs/architecture.md) · [Seguridad](docs/security.md) · [Despliegue](docs/deployment.md)
- [Login con Discord](docs/discord-auth.md) · [API (OpenAPI)](docs/openapi.json)
- [Progreso](PROGRESS.md) · [Informe final](docs/final-report.md) · [Reglas del proyecto](CLAUDE.md)
