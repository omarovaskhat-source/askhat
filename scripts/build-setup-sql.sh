#!/usr/bin/env bash
# Rebuilds supabase/setup.sql (all migrations in one file for the Supabase SQL Editor).
set -euo pipefail
cd "$(dirname "$0")/.."
{
  echo "-- Senim: полная установка базы одним запросом (все миграции из supabase/migrations по порядку)."
  echo "-- Выполнять ОДИН раз в новом пустом проекте Supabase: SQL Editor -> New query -> вставить -> Run."
  echo "-- Файл собран автоматически, правки вносите в supabase/migrations/*.sql."
  for f in supabase/migrations/*.sql; do
    echo
    echo "-- ===================== $(basename "$f") ====================="
    cat "$f"
  done
} > supabase/setup.sql
