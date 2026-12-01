#!/bin/sh
set -eu

if [ "$#" -ne 2 ]; then
  echo "Uso: $0 <arquivo-db.dump> <arquivo-storage.tar.gz>" >&2
  exit 2
fi

DB_DUMP="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
STORAGE_ARCHIVE="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"

DB_VOLUME="nutri-lorena-restore_db"
STORAGE_VOLUME="nutri-lorena-restore_storage"
CONTAINER="nutri-lorena-restore-db"

docker volume create "$DB_VOLUME" >/dev/null
docker volume create "$STORAGE_VOLUME" >/dev/null
docker rm -f "$CONTAINER" >/dev/null 2>&1 || true

cleanup() {
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  docker volume rm "$DB_VOLUME" "$STORAGE_VOLUME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker run -d --name "$CONTAINER" \
  -e POSTGRES_USER=restore \
  -e POSTGRES_PASSWORD=restore-only \
  -e POSTGRES_DB=restore_test \
  -v "$DB_VOLUME:/var/lib/postgresql/data" \
  postgres:17-alpine >/dev/null

for i in $(seq 1 30); do
  if docker exec "$CONTAINER" pg_isready -U restore -d restore_test >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$CONTAINER" pg_isready -U restore -d restore_test >/dev/null

docker run --rm \
  -v "$(dirname "$DB_DUMP"):/backup:ro" \
  --network "container:$CONTAINER" \
  postgres:17-alpine \
  sh -c "PGPASSWORD=restore-only pg_restore -h 127.0.0.1 -U restore -d restore_test --clean --if-exists '/backup/$(basename "$DB_DUMP")'"

docker run --rm \
  -v "$STORAGE_VOLUME:/data" \
  -v "$(dirname "$STORAGE_ARCHIVE"):/backup:ro" \
  alpine sh -c "find /data -mindepth 1 -delete && tar xzf '/backup/$(basename "$STORAGE_ARCHIVE")' -C /data"

echo "Restauração concluída em volumes temporários isolados."
