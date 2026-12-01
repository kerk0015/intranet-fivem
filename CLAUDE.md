# CLAUDE.md · Reglas del proyecto

Intranet interna para un servidor FiveM (ESX + ox_inventory). Todo en español. Ver `docs/architecture.md` y `docs/database-analysis.md`.

## Reglas inquebrantables

- **No modificar ni borrar tablas o registros existentes de la base `mdp`** sin autorización explícita. Las tablas nuevas usan el prefijo `intranet_` y se crean solo mediante migraciones versionadas en `migrations/` (nunca editar una migración ya aplicada: el migrador valida checksums; crear `0007_...`).
- **Nunca versionar ni importar `intranet.sql`** (contiene datos privados). Las pruebas usan `tests/fixtures/fivem-schema.sql` (solo estructura) y datos sintéticos.
- No inventar columnas: consultar `docs/database-analysis.md` o el esquema antes de escribir SQL. Cada columna de mafias solo en la tabla donde existe.
- Consultas siempre parametrizadas; ordenamiento por lista blanca; `IN (?)` con `queryList` (las sentencias preparadas no expanden arrays).
- Permisos siempre en el backend: `config: { permission }` en cada ruta. Ocultar en la UI no es seguridad.
- Acciones importantes: motivo obligatorio + confirmación (`ConfirmReason`) + `audit()`.
- No exponer contraseñas, PIN, tokens, códigos canjeables, IP completas, conversaciones del teléfono ni `compras_info`.
- Nunca presentar datos ficticios como reales: si no hay fuente, devolver `null` y explicar el motivo.
- Diferenciar datos en vivo (bridge, Redis) de persistidos (SQL) en la UI (`SourceBadge`).
- No escribir en tablas de FiveM desde la intranet salvo con `FIVEM_DB_WRITES_ENABLED` y para los casos documentados; las acciones sobre jugadores conectados pasan por `intranet_bridge`.

## Reglas de dominio

- Jefe de facción = grado numérico máximo de `job_grades` para su trabajo (job y job2; alias fuera de servicio solo si están verificados en `intranet_job_settings`). Nunca por etiqueta.
- Jefe de mafia = integrante con `rank === 1`. Nunca `MAX(rank)` ni `level`. `jefe_id` solo para detectar inconsistencias.
- Grado efectivo: `bm_admin_users.grade` (cuentas vinculadas) redondeado hacia abajo a 0/30/50/80/90/100.
- Identificadores: siempre `normalizeIdentifier()`; un valor en rango SteamID64 nunca es Discord.
- MariaDB devuelve ya parseadas las columnas `CHECK (JSON_VALID(col))`: usar `asJson()`/`jsonText()`.
- Fechas en UTC; visualización en `America/Argentina/Buenos_Aires`.

## Comandos

```
pnpm install · pnpm migrate · pnpm create-ceo -- --username X
pnpm --filter @intranet/api dev   |  pnpm --filter @intranet/web dev
pnpm lint · pnpm typecheck · pnpm test · pnpm test:e2e · pnpm build
scripts/reset-test-db.sh <dump> mdp_test   # esquema local de pruebas (sin datos)
```

## Convenciones

- TypeScript estricto. Paquetes compartidos con imports sin extensión (Turbopack/tsx/tsup).
- Páginas de Next solo exportan el componente por defecto; componentes reutilizables en `src/components`.
- Gráficos: paleta `--chart-1..5` (validada para daltonismo); sin doble eje; leyenda con ≥2 series.
- Nuevas tablas: `DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3)` (la sesión usa `+00:00`), `utf8mb4_unicode_ci`.
