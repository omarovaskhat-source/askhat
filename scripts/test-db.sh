#!/usr/bin/env bash
# Applies all migrations to a throwaway local Postgres database and runs the SQL scenario tests.
# Usage: scripts/test-db.sh   (needs a local Postgres; PSQL env var overrides the client command)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB="${TEST_DB:-senim_test}"
PSQL="${PSQL:-psql}"
$PSQL -v ON_ERROR_STOP=1 -q -d postgres -c "drop database if exists $DB" -c "create database $DB"
run() { $PSQL -v ON_ERROR_STOP=1 -q -X -d "$DB" -f "$1"; }
run "$ROOT/supabase/tests/00_supabase_stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do echo "migrate: $(basename "$f")"; run "$f"; done
for f in "$ROOT"/supabase/tests/[1-9]*.sql; do echo "test:    $(basename "$f")"; run "$f"; done
echo "OK"
