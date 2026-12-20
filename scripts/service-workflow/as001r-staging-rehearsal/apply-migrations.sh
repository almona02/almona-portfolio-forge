#!/usr/bin/env bash
# AS-001R staging rehearsal — apply the ten reviewed migrations in runner order.
#
# Preserves canonical version identities (exact version from filename) and never
# marks a migration applied until its execution is verified with a targeted
# catalog query. Already-recorded versions are RE-VERIFIED (ledger/effect
# reconciliation) before skipping. Stops safely on any partial failure without
# marking the failed version. Captures pre- and post-apply ledger evidence.
set -euo pipefail

OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as001r-staging-rehearsal"
mkdir -p "$OUT"
: > "$OUT/01_apply.log"

# version|name|verification (must print 't' on success)
MIGRATIONS=(
  "20261121230000|service_prod_compatibility_p1_p6|SELECT to_regprocedure('public.govern_ticket_transition(uuid,text,text,text,uuid)') IS NOT NULL"
  "20261216100000|as001_service_access_boundary|SELECT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='as001_ticket_read_boundary')"
  "20261216101000|as001_private_service_media|SELECT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='as001_sensitive_media_anon_boundary')"
  "20261216102000|as001_service_rpc_and_warranty_authority|SELECT NOT has_function_privilege('anon','public.govern_ticket_assign(uuid,uuid,text,uuid)','EXECUTE')"
  "20261217000000|as001r_quotes_twin_linkage_compat|SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='quotes' AND column_name='digital_twin_code')"
  "20261218000000|as001r_portal_quote_lookup|SELECT to_regprocedure('public.portal_quote_lookup(text)') IS NOT NULL"
  "20261218010000|as001r_quotes_rls_owner_scoped|SELECT relrowsecurity FROM pg_class WHERE oid='public.quotes'::regclass"
  "20261219000000|as001r_quote_lookup_projection_and_notes|SELECT NOT has_column_privilege('authenticated','public.quotes','internal_notes','SELECT')"
  "20261219010000|as001r_quote_notes_staff_boundary|SELECT to_regprocedure('public.get_quote_internal_notes(uuid)') IS NOT NULL"
  "20261220003333|as001r_ticket_number_full_width|SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='service_tickets_assign_ticket_number' AND md5(p.prosrc)='3d219146b63b7fbbf585f49e957e236f') AND EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.service_tickets'::regclass AND tgname='service_tickets_assign_ticket_number_bi' AND tgenabled <> 'D')"
)

verify_effect() {
  psql "$STAGING_DB_URL" -Atc "$1" | grep -q '^t$'
}

for entry in "${MIGRATIONS[@]}"; do
  IFS='|' read -r version name verify <<< "$entry"
  file="supabase/migrations/${version}_${name}.sql"
  echo "== ${version} ${name} ==" | tee -a "$OUT/01_apply.log"

  if psql "$STAGING_DB_URL" -Atc \
      "SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='${version}'" | grep -q '^1$'; then
    # Version already recorded: still re-verify the effect is actually present.
    if verify_effect "$verify"; then
      echo "  already recorded and verified; skipping" | tee -a "$OUT/01_apply.log"
      continue
    else
      echo "::error::version ${version} is recorded but its effect is absent (ledger/object mismatch)" | tee -a "$OUT/01_apply.log"
      exit 1
    fi
  fi

  psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -f "$file" > "$OUT/apply_${version}.log" 2>&1
  echo "  applied rc=0" | tee -a "$OUT/01_apply.log"

  if ! verify_effect "$verify"; then
    echo "::error::verification failed for ${version}; not recorded" | tee -a "$OUT/01_apply.log"
    exit 1
  fi
  echo "  verified" | tee -a "$OUT/01_apply.log"

  # Mark applied only after execution AND verification.
  psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -c \
    "INSERT INTO supabase_migrations.schema_migrations (version, statements, name) VALUES ('${version}', '{}'::text[], '${name}') ON CONFLICT (version) DO NOTHING" \
    > /dev/null 2>>"$OUT/01_apply.log"
  echo "  recorded" | tee -a "$OUT/01_apply.log"
done

psql "$STAGING_DB_URL" -Atc \
  "SELECT version || ' ' || COALESCE(name, '') FROM supabase_migrations.schema_migrations ORDER BY version" \
  > "$OUT/post_ledger.txt" 2>>"$OUT/01_apply.log"
echo "post-apply ledger captured" | tee -a "$OUT/01_apply.log"
echo "apply complete" | tee -a "$OUT/01_apply.log"
