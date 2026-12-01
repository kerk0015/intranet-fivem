# Seguridad

## Controles implementados

| Amenaza | Control | Dónde |
|---|---|---|
| SQL Injection | Consultas parametrizadas; ordenamiento por lista blanca; `LIKE` escapado; validación Zod de parámetros (p. ej. identifier = 40 hex) | `packages/database`, rutas |
| XSS | React escapa todo; ningún `dangerouslySetInnerHTML`; documentos y notas se muestran como texto; CSP estricta | `apps/web/next.config.ts`, helmet en API |
| CSRF | Cookie `SameSite=Lax` + double-submit (`intranet_csrf` ↔ cabecera `X-CSRF-Token`) + verificación de `Origin` | `plugins/security.ts` |
| Fuerza bruta | Rate limit global (300/min) y por ruta (login 10/min por IP, 30/15 min por usuario); bloqueo progresivo (5 intentos → 15 min, duplicando hasta 24 h); hash ficticio para igualar tiempos | `routes/auth.ts`, `packages/auth/lockout.ts` |
| Robo de sesión | Token opaco de 256 bits; solo su SHA-256 en BD; HttpOnly + Secure; expiración absoluta e inactividad; revocación individual, remota, total; desconexión del socket | `lib/session.ts` |
| Contraseñas | Argon2id (64 MiB, t=3); mínimo 12 caracteres; cambio obligatorio de la temporal; formatos legacy rechazados | `packages/auth/password.ts` |
| 2FA | TOTP (RFC 6238) con anti-reutilización del código; códigos de recuperación hasheados; obligatoria desde Head Staff (configurable solo entre 30 y 80) | `routes/auth.ts` |
| IDOR | Recursos verificados contra el usuario (tareas, expedientes confidenciales, sesiones propias, licencias) | rutas |
| Escalamiento | Sin automodificación; solo sobre jerarquía inferior; no asignar grado ≥ propio; CEO↔CEO con aprobación de un tercero; protección del último CEO; no conceder permisos no poseídos ni exclusivos de CEO | `packages/shared/hierarchy.ts`, `routes/staff.ts` |
| Enumeración de esquema | Auth/permisos antes de validar el cuerpo | `preValidation` |
| Bridge | HMAC-SHA256 sobre timestamp+nonce+método+ruta+hash del cuerpo; ventana de 60 s; nonce de un solo uso (Redis); allowlist de IP opcional; `eventId` idempotente; lista cerrada de acciones con payload validado | `routes/bridge.ts`, `packages/auth/bridge-signature.ts` |
| Acciones duplicadas | Clave de idempotencia por acción/objetivo/payload/ventana de 2 min; comprobación de baneo activo | `lib/actions.ts` |
| WebSockets | Autenticación por cookie en el handshake, verificación de Origin, salas por usuario y por permiso | `lib/realtime.ts` |
| Datos sensibles | IPs cifradas (AES-256-GCM) + enmascaradas + HMAC; secreto TOTP cifrado; claves fuera de BD; redacción de claves sensibles en auditoría y logs | `lib/ip.ts`, `lib/audit.ts` |
| Auditoría | Registro encadenado por hash; triggers que impiden UPDATE/DELETE; lecturas sensibles auditadas | `migrations/0006_audit.sql` |
| Mínimo privilegio SQL | Usuarios separados RO / app / migraciones / RW acotado por columnas | `scripts/sql/create-users.sql` |

## Datos excluidos por diseño

Contraseñas y PIN (`administradores`, `users.pincode`, `tor_accounts`, `twitter_accounts`), conversaciones del teléfono (`phone_*`), códigos canjeables, pagos (`compras_info`), `bans.ip/tokens`. El CEO no puede ver contraseñas, tokens ni secretos: no existe endpoint que los devuelva.

## Retención (configurable en *Configuración general*)

- Historial de accesos: 30 días (7–365).
- IP cifradas: 14 días (1–90); después solo queda la IP enmascarada.
- Conexiones de FiveM: 60 días.
- Sesiones expiradas: 30 días.

La revelación de una IP completa exige `security.manage` + `connections.view_sensitive`, un motivo y queda auditada.

## Purga de auditoría (procedimiento del DBA, fuera de la aplicación)

La aplicación no puede borrar auditoría. Si una política legal exige purgar registros antiguos:
1. Exportar y archivar los registros a purgar.
2. `DROP TRIGGER trg_intranet_audit_no_delete;` → `DELETE ... WHERE created_at < ...;` → recrear el trigger (`migrations/0006_audit.sql`).
3. La verificación de cadena fallará en el primer registro conservado: documentar el corte. Estas sentencias quedan en el binlog.

## Recomendaciones pendientes (requieren autorización)

- Vaciar `administradores` (contraseñas en texto plano) y `intranet_sessions` (IP en claro).
- Rotar cualquier credencial que coincida con las del dump.
- No exponer MariaDB a Internet; usar `bind-address=127.0.0.1` o túnel/VPN si está en otra VPS.
