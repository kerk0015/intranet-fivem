# Inicio de sesión con Discord (OAuth2)

Guía para habilitar el botón **«Continuar con Discord»** de Maleanteo RP - Intranet.

> **Importante:** Discord solo **verifica la identidad**. Pertenecer al servidor de Discord **nunca** da acceso
> a la intranet: la persona debe tener antes una cuenta interna autorizada (ver §5).

---

## 1. Crear la aplicación en Discord

1. Entrar en <https://discord.com/developers/applications> con la cuenta de Dirección (o de un equipo de Discord
   donde estén los responsables técnicos) → **New Application** → nombre `Maleanteo RP - Intranet`.
2. En **General Information** se puede subir el icono; ese nombre e icono son los que verá el Staff al autorizar.
3. Ir a **OAuth2**:
   - Copiar el **Client ID**.
   - En **Client Secret** pulsar **Reset Secret** y copiarlo (solo se muestra una vez). **No lo pegues en Discord,
     tickets ni capturas**; va únicamente en el `.env` del servidor.
   - En **Redirects** → **Add Redirect** y escribir **exactamente** la URL pública del callback:

     ```
     https://intranet.tudominio.com/api/auth/discord/callback
     ```

     Debe coincidir carácter por carácter con `DISCORD_REDIRECT_URI` (protocolo, dominio, sin barra final).
     Para desarrollo local se puede añadir una segunda: `http://localhost:3000/api/auth/discord/callback`.
   - Guardar cambios.

No hace falta crear un bot ni marcar la aplicación como pública/privada para el login: la intranet solo usa el
flujo *Authorization Code* con los scopes `identify` (y `guilds` si se activa la comprobación del §3).

## 2. Configurar la API

Editar el `.env` de la raíz del proyecto (en producción `/opt/intranet/.env`, permisos `600`):

```dotenv
DISCORD_CLIENT_ID=123456789012345678
DISCORD_CLIENT_SECRET=<secreto copiado del portal>
DISCORD_REDIRECT_URI=https://intranet.tudominio.com/api/auth/discord/callback
DISCORD_GUILD_ID=                 # opcional, ver §3
DISCORD_REQUIRE_GUILD=false       # opcional, ver §3
```

Comprobar también que estén bien estos valores generales (afectan a cookies y redirecciones):

```dotenv
PUBLIC_URL=https://intranet.tudominio.com
COOKIE_SECURE=true                # false solo en desarrollo con http://localhost
```

Reiniciar la API:

```bash
sudo systemctl restart intranet-api        # o: pm2 restart intranet-api
```

El login con Discord queda habilitado **solo si las tres variables** `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`
y `DISCORD_REDIRECT_URI` tienen valor. Si falta alguna, el botón no aparece y `/api/auth/discord` responde 404.
No hace falta recompilar la web: el frontend lo detecta en `GET /api/auth/me` (`features.discord`).

## 3. (Opcional) Exigir pertenencia al servidor de Discord

Para rechazar además a quien **no esté** en el Discord de Maleanteo RP:

1. En Discord activar *Ajustes → Avanzado → Modo desarrollador*, clic derecho sobre el servidor → **Copiar ID del servidor**.
2. En el `.env`:

   ```dotenv
   DISCORD_GUILD_ID=<ID del servidor>
   DISCORD_REQUIRE_GUILD=true
   ```

3. Reiniciar la API. A partir de ahí se pide también el scope `guilds`.

Es un requisito **adicional**: quien está en el Discord pero no tiene cuenta interna sigue sin entrar.

## 4. Proxy inverso

`/api/` debe llegar a la API (puerto 4000). Con `deploy/nginx.conf` o la configuración de Nginx Proxy Manager de
[`deployment.md`](deployment.md) §7 ya funciona. Si se usa Cloudflare no hace falta ninguna regla especial;
solo evitar reglas de caché sobre `/api/*`.

## 5. Dar acceso a una persona

La intranet acepta un login de Discord únicamente si el ID de Discord (17–20 dígitos) corresponde a una cuenta
interna activa. Hay tres formas de asociarlo:

| Cómo | Quién | Detalle |
|---|---|---|
| **Al incorporar** | CEO / Gestión de Staff | *Gestión de Staff → Incorporar*, campo **Discord ID**. |
| **Vía `bm_admin_users`** | Automático | Si la cuenta interna está vinculada a una fila de `bm_admin_users` **activa** cuyo `discord_id` coincide y la cuenta todavía no tiene Discord, se vincula sola en el primer login. |
| **Desde el perfil** | La propia persona | Entra con usuario y contraseña → *Mi perfil* → **Vincular con Discord**. |

Primera cuenta CEO con Discord desde la consola:

```bash
pnpm create-ceo -- --username direccion --display "Dirección General" --discord 123456789012345678
```

Un mismo ID de Discord no puede quedar vinculado a dos cuentas (al intentarlo se vuelve a `/perfil?discord=already_linked`).
Cada vinculación queda en la auditoría (`identity.link_discord`) y en el historial de accesos.

## 6. Cómo funciona el flujo

```
Navegador ──GET /api/auth/discord──▶ API  (genera state, cookie intranet_oauth_state 10 min + Redis)
          ◀── redirección a discord.com/oauth2/authorize
Discord   ──GET /api/auth/discord/callback?code&state──▶ API
             · valida state (cookie + Redis, un solo uso)
             · canjea el code y lee /users/@me (y /users/@me/guilds si §3)
             · busca la cuenta interna autorizada (§5), comprueba bloqueo y estado
             · crea la sesión (cookie HttpOnly) y registra el acceso
          ◀── /login/verificacion (si tiene 2FA) o /dashboard
```

- El **2FA sigue siendo obligatorio** si la cuenta lo tiene activado: Discord no lo sustituye.
- No se guardan los tokens de acceso de Discord; solo el ID y el avatar.
- Rutas limitadas a 20 peticiones/minuto por IP.

## 7. Mensajes de error en `/login`

| `?error=` | Significado | Qué revisar |
|---|---|---|
| `not_authorized` | No existe cuenta interna con ese Discord (o no está en el servidor de Discord con §3 activo). | Vincular el Discord ID (§5). Ver *Seguridad → Historial de accesos* (evento `oauth_denied`). |
| `access_revoked` | La cuenta existe pero está suspendida, destituida o inactiva. | *Gestión de Staff*. |
| `locked` | Cuenta bloqueada temporalmente por intentos fallidos. | Esperar a que expire o usar *Restablecer acceso* en la ficha de Staff. |
| `oauth_state` | El intento caducó (>10 min), se canceló en Discord o se abrió en otra pestaña/navegador. | Reintentar. Si se repite siempre: `COOKIE_SECURE=true` con http, o dominio distinto entre `PUBLIC_URL` y `DISCORD_REDIRECT_URI`. |
| `discord_api` | Discord rechazó el código o no respondió. | Client Secret incorrecto/regenerado, Redirect no registrado, salida a `discord.com` bloqueada. Ver logs de la API. |
| `discord_disabled` | Faltan variables `DISCORD_*`. | §2 y reiniciar la API. |

Errores en la propia pantalla de Discord:

- **«Invalid OAuth2 redirect_uri»**: la URL del `.env` no coincide exactamente con la registrada en *Redirects*.
- **«Invalid client»**: `DISCORD_CLIENT_ID` equivocado.

## 8. Comprobación rápida

```bash
# 1) La API ve la configuración (debe devolver 302 hacia discord.com):
curl -sI https://intranet.tudominio.com/api/auth/discord | grep -i '^location'

# 2) Logs de la API durante un intento:
journalctl -u intranet-api -f | grep -i discord
```

Después: cerrar sesión, pulsar **Continuar con Discord**, autorizar y verificar que se llega al panel
(o a la verificación 2FA).

## 9. Seguridad

- El Client Secret vive solo en el `.env` (`chmod 600`). Si se filtra: *Reset Secret* en el portal, actualizar `.env`, reiniciar la API.
- Nunca se crean cuentas automáticamente a partir de Discord ni se asignan rangos por roles de Discord.
- Revocar el acceso de alguien en la intranet invalida sus sesiones al instante, aunque siga en el Discord.
- Los intentos rechazados quedan registrados sin exponer la IP completa en los listados.
