#!/bin/sh
set -eu

# Execute a partir de api/: ./scripts/backup.sh
BACKUP_DIR="${BACKUP_DIR:-/var/backups/nutri-lorena}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DB_FILE="$BACKUP_DIR/db-$STAMP.dump"
STORAGE_FILE="$BACKUP_DIR/storage-$STAMP.tar.gz"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

DB_TMP="$DB_FILE.tmp"
STORAGE_TMP="$STORAGE_FILE.tmp"
cleanup() {
  rm -f "$DB_TMP" "$STORAGE_TMP"
}
trap cleanup EXIT

docker compose --env-file .env exec -T db \
  pg_dump -U "${POSTGRES_USER:-nutri}" -d "${POSTGRES_DB:-nutri}" -Fc > "$DB_TMP"
docker run --rm \
  -v nutri-lorena-app_storage-data:/data:ro \
  -v "$BACKUP_DIR:/backup" \
  alpine tar czf "/backup/$(basename "$STORAGE_TMP")" -C /data .

chmod 600 "$DB_TMP" "$STORAGE_TMP"
mv "$DB_TMP" "$DB_FILE"
mv "$STORAGE_TMP" "$STORAGE_FILE"
find "$BACKUP_DIR" -type f -mtime +30 -delete
echo "Backup concluído: $STAMP"
