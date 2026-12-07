#!/usr/bin/env bash
# Spins up a throwaway local Postgres, applies the Supabase stub, every
# migration, and seed.sql, then runs the integration test suite against it.
# Needs Postgres server binaries (initdb/pg_ctl) on PATH or in /usr/lib/postgresql/*/bin.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="$(dirname "$(command -v initdb 2>/dev/null || ls /usr/lib/postgresql/*/bin/initdb | tail -1)")"
DATA="$(mktemp -d)"
PORT="${PGPORT_TEST:-54329}"
trap '"$PGBIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DATA"' EXIT

"$PGBIN/initdb" -D "$DATA" -U postgres -A trust >/dev/null
"$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k $DATA -c listen_addresses=''" -w start >/dev/null
URL="postgresql://postgres@/postgres?host=$DATA&port=$PORT"

psql "$URL" -v ON_ERROR_STOP=1 -q -f "$ROOT/src/tests/integration/fixtures/supabase-stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  psql "$URL" -v ON_ERROR_STOP=1 -q -f "$f"
done
psql "$URL" -v ON_ERROR_STOP=1 -q -f "$ROOT/supabase/seed.sql"
echo "Migrations + seed applied cleanly."

cd "$ROOT"
TEST_DATABASE_URL="$URL" npx vitest run src/tests/integration
