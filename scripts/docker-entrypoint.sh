#!/bin/sh
set -e

node scripts/prepare-database.cjs

if [ -f .cpanel-database.env ]; then
  DATABASE_URL=$(cat .cpanel-database.env | tr -d '\r')
  export DATABASE_URL
fi

# prisma generate already ran at build time; only regenerate when the client is missing.
# Re-running generate on every start copies large engine binaries and can fail with
# errno -122 (EDQUOT / disk quota) on tight cPanel containers.
prisma_generate_if_needed() {
  if [ -d node_modules/.prisma/client ] && [ -d node_modules/@prisma/client ]; then
    echo "Prisma client already present — skipping generate"
    return 0
  fi
  echo "Prisma client missing — running generate"
  if ! node scripts/prisma-run.cjs generate; then
    echo "ERROR: prisma generate failed (often errno -122 = disk quota exceeded)."
    echo "Free disk/inode quota in cPanel, then redeploy. See docs/CPANEL-DEPLOY.md"
    return 1
  fi
}

case "${DATABASE_URL:-}" in
  mysql://*|mysqls://*)
    echo "=== wordpress-bot startup (mysql) ==="
    mkdir -p storage/uploads/themes storage/uploads/logos storage/uploads/design-references
    export UPLOAD_THEMES_DIR="${UPLOAD_THEMES_DIR:-$PWD/storage/uploads/themes}"
    export UPLOAD_LOGOS_DIR="${UPLOAD_LOGOS_DIR:-$PWD/storage/uploads/logos}"
    export UPLOAD_DESIGN_REFERENCES_DIR="${UPLOAD_DESIGN_REFERENCES_DIR:-$PWD/storage/uploads/design-references}"
    prisma_generate_if_needed
    node scripts/prisma-run.cjs db push --accept-data-loss
    ;;
  *)
DATA_ROOT="${RAILWAY_VOLUME_MOUNT_PATH:-/data}"

mkdir -p "$DATA_ROOT/prisma" "$DATA_ROOT/uploads/themes" "$DATA_ROOT/uploads/logos" "$DATA_ROOT/uploads/design-references"
chmod -R u+rwX "$DATA_ROOT" 2>/dev/null || true

export UPLOAD_THEMES_DIR="${UPLOAD_THEMES_DIR:-$DATA_ROOT/uploads/themes}"
export UPLOAD_LOGOS_DIR="${UPLOAD_LOGOS_DIR:-$DATA_ROOT/uploads/logos}"
export UPLOAD_DESIGN_REFERENCES_DIR="${UPLOAD_DESIGN_REFERENCES_DIR:-$DATA_ROOT/uploads/design-references}"
export DATABASE_URL="file:${DATA_ROOT}/prisma/prod.db"

echo "=== wordpress-bot startup ==="
echo "RAILWAY_VOLUME_MOUNT_PATH=${RAILWAY_VOLUME_MOUNT_PATH:-<not set>}"
if [ -n "$RAILWAY_ENVIRONMENT" ] || [ -n "$RAILWAY_PROJECT_ID" ]; then
  if [ -z "$RAILWAY_VOLUME_MOUNT_PATH" ]; then
    echo "WARNING: No Railway volume — SQLite config and uploads will NOT survive redeploys. Mount a volume at /data."
  fi
fi
echo "DATA_ROOT=${DATA_ROOT}"
echo "DATABASE_URL=${DATABASE_URL}"
echo "UPLOAD_THEMES_DIR=${UPLOAD_THEMES_DIR}"
echo "UPLOAD_LOGOS_DIR=${UPLOAD_LOGOS_DIR}"
ls -la "$DATA_ROOT" 2>/dev/null || echo "Cannot list ${DATA_ROOT}"
ls -la "$DATA_ROOT/prisma" 2>/dev/null || echo "Cannot list ${DATA_ROOT}/prisma"

prisma_generate_if_needed
node scripts/prisma-run.cjs db push
touch "${DATA_ROOT}/prisma/.write-test" && rm -f "${DATA_ROOT}/prisma/.write-test"
    ;;
esac

# Docker/Railway set HOSTNAME to the container id; Next binds to that unless we override.
export HOSTNAME=0.0.0.0
export PORT="${PORT:-3000}"

echo "Starting Next.js on ${HOSTNAME}:${PORT}"

exec npx next start -H 0.0.0.0 -p "$PORT"
