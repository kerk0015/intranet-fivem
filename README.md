# Maleanteo RP - Intranet

Intranet corporativa de uso interno para administrar un servidor FiveM Roleplay (ESX + ox_inventory): jugadores, facciones, mafias, bienes, economía IC, Staff/RRHH, sanciones, tickets, bitácoras, herramientas corporativas y panel de Dirección, con integración en tiempo real mediante el recurso `intranet_bridge`.

**Stack**: Next.js 16 (App Router) · React 19 · TypeScript estricto · Tailwind CSS 4 · Radix/shadcn · TanStack Query/Table · Recharts · Motion · React Hook Form + Zod · Sonner — Fastify 5 · Socket.IO · Redis · MariaDB 10.11 (mysql2) · Argon2id · TOTP · Discord OAuth2 (arctic) · OpenAPI — Lua (ESX, OneSync).

## Estructura

```
apps/api            API REST + tiempo real
apps/web            Interfaz web (español, modo oscuro por defecto)
packages/shared     Reglas de dominio puras (identificadores, permisos, jerarquía, jefaturas, inventario)
packages/database   Pools SQL y migrador versionado
packages/auth       Contraseñas, TOTP, cifrado, firma del bridge
fivem/intranet_bridge  Recurso de FiveM
migrations/         Tablas intranet_* (0001–0007)
tests/              Integración (MariaDB), E2E (Playwright), fixtures sintéticos
docs/               Análisis de BD, arquitectura, seguridad, despliegue, OpenAPI, informe final
deploy/             Nginx, systemd, PM2
```

## Inicio rápido (desarrollo)

```bash
pnpm install
cp .env.example .env            # completar (en desarrollo: NODE_ENV=development, COOKIE_SECURE=false, PUBLIC_URL=http://localhost:3000)
pnpm migrate                    # crea solo tablas intranet_*
pnpm create-ceo -- --username direccion --display "Dirección General"
pnpm --filter @intranet/api dev # :4000  (Swagger UI en /api/docs fuera de producción)
pnpm --filter @intranet/web dev # :3000
```

Producción: ver **[docs/deployment.md](docs/deployment.md)**. Login con Discord: **[docs/discord-auth.md](docs/discord-auth.md)**. Recurso de FiveM: **[fivem/intranet_bridge/README.md](fivem/intranet_bridge/README.md)**.

## Calidad

```bash
pnpm lint         # ESLint, 0 avisos
pnpm typecheck    # 5 paquetes
pnpm test         # 63 unitarias + 44 de integración contra MariaDB real (base temporal mdp_it)
pnpm test:e2e     # 7 escenarios Playwright (escritorio y móvil)
pnpm build
```

## Documentación

- [Análisis de la base de datos](docs/database-analysis.md)
- [Arquitectura y decisiones](docs/architecture.md)
- [Seguridad](docs/security.md)
- [Despliegue](docs/deployment.md)
- [Login con Discord (OAuth2)](docs/discord-auth.md)
- [API (OpenAPI 3)](docs/openapi.json)
- [Progreso](PROGRESS.md) · [Informe final](docs/final-report.md) · [Reglas del proyecto](CLAUDE.md)
