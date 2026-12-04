# Instalación y despliegue (Ubuntu 24.04 / Debian 12)

Docker no es necesario. Requisitos: Node.js 22 LTS, pnpm 10, MariaDB 10.11, Redis 7, Nginx (o Nginx Proxy Manager), certificado TLS.

## 1. Sistema

```bash
sudo apt update && sudo apt install -y redis-server nginx git
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
sudo corepack enable && corepack prepare pnpm@10.28.0 --activate
sudo useradd --system --home /opt/intranet --shell /usr/sbin/nologin intranet
```

Redis: dejar `bind 127.0.0.1` y añadir `requirepass` (usar `REDIS_URL=redis://:clave@127.0.0.1:6379`).
MariaDB: `bind-address = 127.0.0.1` (o red privada/VPN si está en otra VPS). **Nunca** exponer el puerto 3306.

## 2. Código y dependencias

```bash
sudo -u intranet git clone <repositorio> /opt/intranet && cd /opt/intranet
sudo -u intranet pnpm install --frozen-lockfile
sudo -u intranet cp .env.example .env && sudo -u intranet chmod 600 .env   # completar valores
```

Generar secretos: `openssl rand -base64 32` (DATA_ENCRYPTION_KEY), `openssl rand -hex 32` (IP_HASH_SECRET, BRIDGE_SECRET).

## 3. Base de datos

1. Crear los usuarios SQL: editar contraseñas y ejecutar `scripts/sql/create-users.sql` como administrador.
2. **Copia de seguridad** de `mdp` antes de migrar (`mariadb-dump mdp > backup.sql`).
3. Migraciones (solo crean tablas `intranet_*`; no modifican tablas existentes):
   ```bash
   pnpm migrate          # aplica 0001…0007 y siembra permisos y roles
   pnpm migrate:status
   ```
4. Ejecutar las sentencias GRANT generadas para `intranet_app` (ver comentario en el script).

## 4. Build

```bash
pnpm --filter @intranet/api build
API_INTERNAL_URL=http://127.0.0.1:4000 pnpm --filter @intranet/web build   # los rewrites se fijan aquí
```

## 5. Primera cuenta CEO

```bash
pnpm create-ceo -- --username direccion --display "Dirección General" [--discord <ID>]
```
Muestra una contraseña temporal **una sola vez**. En el primer acceso se exige cambiarla y activar 2FA.
Con `--bm-admin-id N` se vincula a `bm_admin_users` (solo si esa cuenta tiene `grade = 100` y está activa; el script nunca modifica tablas de FiveM).
Desde la intranet, el CEO incorpora al resto del Staff (*Gestión de Staff → Incorporar*).

## 6. Servicios

systemd:
```bash
sudo cp deploy/intranet-api.service deploy/intranet-web.service /etc/systemd/system/
sudo mkdir -p /opt/intranet/logs && sudo chown intranet: /opt/intranet/logs
sudo systemctl daemon-reload && sudo systemctl enable --now intranet-api intranet-web
```
PM2 (alternativa): `pm2 start deploy/ecosystem.config.cjs && pm2 save && pm2 startup`.

## 7. Proxy inverso

- **Nginx**: `deploy/nginx.conf` (rutas `/api/` y `/socket.io/` directas a la API con soporte WebSocket).
- **Nginx Proxy Manager**: Proxy Host → `127.0.0.1:3000`, *Websockets Support* activado, SSL forzado, y en *Advanced* los bloques `location /api/` y `location /socket.io/` del archivo anterior.
- **Cloudflare**: modo SSL *Full (strict)*; restaurar la IP real en Nginx (`real_ip_header CF-Connecting-IP` + rangos oficiales). La API confía solo en el proxy local (`TRUST_PROXY=loopback`) y Nginx reescribe `X-Forwarded-For` con la IP real.
- Healthcheck: `GET /api/health`.

## 8. Recurso de FiveM

Ver `fivem/intranet_bridge/README.md`. Resumen:
```cfg
set intranet_bridge_url "https://intranet.tudominio.com"
set intranet_bridge_secret "<BRIDGE_SECRET>"
ensure intranet_bridge
```
Configurar `Config.BanAdapter` con las exports del recurso de baneos activo y limitar `BRIDGE_ALLOWED_IPS` a la IP del servidor FiveM.

## 9. GeoIP (opcional)

Descargar GeoLite2-Country (cuenta gratuita de MaxMind) a `GEOIP_DB_PATH`. Sin él, el país simplemente no se muestra.

## 10. Actualizaciones

```bash
git pull && pnpm install --frozen-lockfile && pnpm migrate && pnpm build && sudo systemctl restart intranet-api intranet-web
```

## 11. Verificación

```bash
pnpm lint && pnpm typecheck && pnpm test        # unitarias + integración (requiere MariaDB de pruebas)
pnpm test:e2e                                    # requiere build de la web con API_INTERNAL_URL=:4000
```
Las pruebas de integración crean y destruyen la base `mdp_it` (configurable con `IT_DB_*`); **nunca** apuntar a producción.
