#!/usr/bin/env bash
# AS-002B1 closure production — apply the two reviewed closure migrations to the
# production target in dependency order with verify-before-mark and idempotent
# recovery. Never records a version whose effects are unverified. NEVER replays
# the historical intake/allocator migrations.
#
#   1. 20261221010000_as002b1_enforce_canonical_intake
#   2. 20261221020000_as002b1_closure_privilege_remediation
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PARENT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
CLOSURE_STAGING="$PARENT_DIR/as002b1-closure-staging"
PROD_CUTOVER="$PARENT_DIR/as002b1-production-cutover"

# Fail-closed PRODUCTION target validation before any connection.
PROD_PROJECT_REF="${PROD_PROJECT_REF:-shfsebdncjnncqqnewfj}"
STAGING_PROJECT_REF="${STAGING_PROJECT_REF:-apnmoevmvihfzcnttctx}"
"$PROD_CUTOVER/validate-prod-target.sh"

# catalog-verify-closure.sh reads STAGING_DB_URL; alias the production URL to it.
export STAGING_DB_URL="${PROD_DB_URL}"

OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b1-closure-production"
mkdir -p "$OUT"
: > "$OUT/01_apply.log"

log() { echo "$@" | tee -a "$OUT/01_apply.log"; }

# shellcheck source=../as002b1-closure-staging/catalog-verify-closure.sh
source "$CLOSURE_STAGING/catalog-verify-closure.sh"

ENFORCE_FILE="supabase/migrations/20261221010000_as002b1_enforce_canonical_intake.sql"
ENFORCE_SHA="46719a2c0cbc11956a7b115306346de33832409eaf2f998280b56b1bef5c2870"
REMEDIATE_FILE="supabase/migrations/20261221020000_as002b1_closure_privilege_remediation.sql"
REMEDIATE_SHA="1dee37e6977ba5dcc08044bfa86a9293f3ae2be2b514a2e7d79c1855304f3e4b"

# Migration-specific effects verified before the ledger records each version.
VERIFY_ENFORCE=(
  "authenticated INSERT revoked|SELECT NOT has_table_privilege('authenticated', 'public.service_tickets', 'INSERT')"
  "anon INSERT revoked|SELECT NOT has_table_privilege('anon', 'public.service_tickets', 'INSERT')"
  "service_tickets_insert_own policy dropped|SELECT NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='service_tickets' AND policyname='service_tickets_insert_own')"
)

VERIFY_REMEDIATE=(
  "service_role INSERT revoked|SELECT NOT has_table_privilege('service_role', 'public.service_tickets', 'INSERT')"
  "authorized scheduler entry present|SELECT to_regprocedure('admin_private.coverage_scheduler_clock_wake(date)') IS NOT NULL"
  "authorized scheduler entry service_role EXECUTE preserved|SELECT has_function_privilege('service_role', 'admin_private.coverage_scheduler_clock_wake(date)'::regprocedure, 'EXECUTE')"
)

# Per-helper denied-EXECUTE assertions for the remediation migration.
for sig in "${HELPER_SIGS[@]}"; do
  short="${sig#admin_private.}"
  VERIFY_REMEDIATE+=("helper present: $short|SELECT to_regprocedure('$sig') IS NOT NULL")
  for role in "${DENIED_ROLES[@]}"; do
    VERIFY_REMEDIATE+=("helper no $role EXECUTE: $short|SELECT NOT has_function_privilege('$role', '$sig'::regprocedure, 'EXECUTE')")
  done
done

verify_enforce() { run_group enforce VERIFY_ENFORCE "$1"; }
verify_remediate() { run_group remediate VERIFY_REMEDIATE "$1"; }

log "== closure migration hash checks =="
for spec in "$ENFORCE_FILE|$ENFORCE_SHA" "$REMEDIATE_FILE|$REMEDIATE_SHA"; do
  file="${spec%%|*}"; want="${spec#*|}"
  got="$(sha256sum "${GITHUB_WORKSPACE:-.}/$file" | awk '{print $1}')"
  if [ "$got" != "$want" ]; then
    echo "::error::migration SHA-256 mismatch for $file (expected $want, got $got)"
    exit 1
  fi
  log "  sha-256 verified: $file"
done

ledger_has() {  # ledger_has <version>; distinguishes failure from absence
  local v="$1" out rc
  set +e
  out="$(psql "$PROD_DB_URL" -Atc "SELECT version FROM supabase_migrations.schema_migrations WHERE version='$v'" 2>>"$OUT/01_apply.log")"
  rc=$?
  set -e
  if [ "$rc" -ne 0 ]; then
    echo "::error::ledger query failed (rc=$rc); cannot determine migration state"
    exit 1
  fi
  [ "$out" = "$v" ]
}

run_migration() {  # run_migration <version> <name> <file> <verify-fn>
  local version="$1" name="$2" file="$3" vfn="$4"
  log "== $version $name =="
  if ledger_has "$version"; then
    if "$vfn" "$OUT/01_apply.log"; then
      log "  already recorded and re-verified; skipping"
    else
      echo "::error::$version recorded but its effects are absent (ledger/catalog mismatch)"
      exit 1
    fi
  else
    log "  applying $file (idempotent)"
    psql "$PROD_DB_URL" -v ON_ERROR_STOP=1 -f "${GITHUB_WORKSPACE:-.}/$file" > "$OUT/apply_${version}.log" 2>&1
    if ! "$vfn" "$OUT/01_apply.log"; then
      echo "::error::$version verification failed; not recorded"
      exit 1
    fi
    psql "$PROD_DB_URL" -v ON_ERROR_STOP=1 -c \
      "INSERT INTO supabase_migrations.schema_migrations (version, statements, name) VALUES ('$version', '{}'::text[], '$name') ON CONFLICT (version) DO NOTHING" \
      > /dev/null 2>>"$OUT/01_apply.log"
    log "  recorded"
  fi
}

run_migration "20261221010000" "as002b1_enforce_canonical_intake" "$ENFORCE_FILE" verify_enforce
run_migration "20261221020000" "as002b1_closure_privilege_remediation" "$REMEDIATE_FILE" verify_remediate

log "== final closure catalog gate =="
if ! verify_closure "$OUT/01_apply.log"; then
  echo "::error::final closure catalog gate failed"
  exit 1
fi
log "  final closure catalog gate passed"

log "== ledger name verification =="
verify_ledger_pairs() {
  local pair v n got
  for pair in \
    "20261221010000 as002b1_enforce_canonical_intake" \
    "20261221020000 as002b1_closure_privilege_remediation"; do
    v="${pair%% *}"; n="${pair#* }"
    got="$(psql "$PROD_DB_URL" -Atc "SELECT COALESCE(name,'') FROM supabase_migrations.schema_migrations WHERE version='$v'" 2>>"$OUT/01_apply.log")"
    if [ "$got" = "$n" ]; then
      log "  ok: $v $n"
    else
      echo "::error::ledger name mismatch for $v (got '$got', want '$n')"
      return 1
    fi
  done
}
if ! verify_ledger_pairs; then
  exit 1
fi
log "  ledger names verified"

psql "$PROD_DB_URL" -Atc \
  "SELECT version || ' ' || COALESCE(name, '') FROM supabase_migrations.schema_migrations ORDER BY version" \
  > "$OUT/post_ledger.txt" 2>>"$OUT/01_apply.log"
log "post-apply ledger captured"
log "apply complete"
