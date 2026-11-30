#!/usr/bin/env bash
# Recrea una base de datos de PRUEBAS local con el ESQUEMA (sin datos) del dump y aplica las migraciones.
# Uso: scripts/reset-test-db.sh /ruta/a/intranet.sql [nombre_db]
# NUNCA ejecutar contra producción: elimina y recrea la base indicada.
set -euo pipefail
DUMP="${1:?Ruta al dump intranet.sql}"
DB="${2:-mdp_test}"
case "$DB" in mdp|production|prod) echo "Nombre de base no permitido para pruebas: $DB" >&2; exit 1;; esac
mariadb -e "DROP DATABASE IF EXISTS \`$DB\`; CREATE DATABASE \`$DB\` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;"
# Solo sentencias CREATE TABLE: los datos privados del dump no se importan.
{ echo "SET FOREIGN_KEY_CHECKS=0;"; awk '/^CREATE TABLE/{p=1} p{print} /^\) ENGINE/{p=0}' "$DUMP"; } | mariadb "$DB"
echo "✔ Esquema importado en $DB ($(mariadb -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB'") tablas)"
