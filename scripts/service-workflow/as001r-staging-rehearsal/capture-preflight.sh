#!/usr/bin/env bash
# AS-001R staging rehearsal — pre-flight capture (schema, ledger, recovery evidence).
# Reads STAGING_DB_URL from the environment. Never logs credentials.
set -euo pipefail

OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as001r-staging-rehearsal"
mkdir -p "$OUT"
: > "$OUT/00_preflight.log"

log() { echo "$@" | tee -a "$OUT/00_preflight.log"; }

log "capturing migration ledger"
psql "$STAGING_DB_URL" -Atc \
  "SELECT version || ' ' || COALESCE(name, '') FROM supabase_migrations.schema_migrations ORDER BY version" \
  > "$OUT/pre_ledger.txt" 2>>"$OUT/00_preflight.log"

log "capturing schema-only dump"
pg_dump "$STAGING_DB_URL" --schema-only --no-owner --no-privileges \
  > "$OUT/pre_schema.sql" 2>>"$OUT/00_preflight.log"

log "capturing storage bucket flags"
psql "$STAGING_DB_URL" -Atc \
  "SELECT id || ' public=' || public FROM storage.buckets ORDER BY id" \
  > "$OUT/pre_buckets.txt" 2>>"$OUT/00_preflight.log"

log "capturing RLS state for quotes/service_tickets/ticket_messages"
psql "$STAGING_DB_URL" -Atc \
  "SELECT c.relname || ' rls=' || c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('quotes','service_tickets','ticket_messages') ORDER BY 1" \
  > "$OUT/pre_rls.txt" 2>>"$OUT/00_preflight.log"

log "capturing portal_quote_lookup presence"
psql "$STAGING_DB_URL" -Atc \
  "SELECT COALESCE(to_regprocedure('public.portal_quote_lookup(text)')::text, 'absent')" \
  > "$OUT/pre_portal_quote_lookup.txt" 2>>"$OUT/00_preflight.log"

log "preflight complete"
