#!/usr/bin/env bash
# AS-002B1 staging qualification — apply the reviewed migration pipeline in
# dependency order with verify-before-mark and idempotent recovery.
#
#   1. Full-width ticket-number allocator prerequisite (existing 20261220003333)
#   2. Canonical create_service_ticket intake (existing 20261220010000)
#   3. Explicit RPC privilege remediation (20261221000000)
#
# Handles applied-but-unrecorded state (objects exist, ledger entry absent) by
# re-applying idempotently and re-verifying before recording. Never records a
# version whose effects are unverified. Distinguishes a failed ledger query from
# an absent version. Final gate runs the full 13-assertion catalog verification.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Fail-closed DB target validation (B4) before any connection. The validator
# enforces staging host identity, or — only when SKIP_DB_TARGET_VALIDATION=1 — an
# exact disposable loopback connection (no query/overrides/multi-host).
STAGING_PROJECT_REF="${STAGING_PROJECT_REF:-apnmoevmvihfzcnttctx}"
PROD_PROJECT_REF="${PROD_PROJECT_REF:-shfsebdncjnncqqnewfj}"
"$SCRIPT_DIR/validate-db-target.sh"

OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b1-staging-qualification"
mkdir -p "$OUT"
: > "$OUT/01_apply.log"

log() { echo "$@" | tee -a "$OUT/01_apply.log"; }

# shellcheck source=./catalog-verify.sh
source "$SCRIPT_DIR/catalog-verify.sh"

INTAKE_FILE="supabase/migrations/20261220010000_as002b1_create_service_ticket_rpc.sql"
INTAKE_EXPECTED_SHA="825ce1fc56e9f157b279e6c4593a51e42d8c77ee926c947e639c40769a2e24d2"

log "== canonical intake migration hash check =="
ACTUAL_SHA="$(sha256sum "${GITHUB_WORKSPACE:-.}/$INTAKE_FILE" | awk '{print $1}')"
if [ "$ACTUAL_SHA" != "$INTAKE_EXPECTED_SHA" ]; then
  echo "::error::intake migration SHA-256 mismatch (expected $INTAKE_EXPECTED_SHA, got $ACTUAL_SHA)"
  exit 1
fi
log "  sha-256 verified: $ACTUAL_SHA"

ledger_has() {  # ledger_has <version>; distinguishes failure from absence
  local v="$1" out rc
  set +e
  out="$(psql "$STAGING_DB_URL" -Atc "SELECT version FROM supabase_migrations.schema_migrations WHERE version='$v'" 2>>"$OUT/01_apply.log")"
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
      log "  already recorded and verified; skipping"
    else
      echo "::error::$version recorded but its effects are absent (ledger/catalog mismatch)"
      exit 1
    fi
  else
    log "  applying $file (idempotent)"
    psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -f "${GITHUB_WORKSPACE:-.}/$file" > "$OUT/apply_${version}.log" 2>&1
    if ! "$vfn" "$OUT/01_apply.log"; then
      echo "::error::$version verification failed; not recorded"
      exit 1
    fi
    psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -c \
      "INSERT INTO supabase_migrations.schema_migrations (version, statements, name) VALUES ('$version', '{}'::text[], '$name') ON CONFLICT (version) DO NOTHING" \
      > /dev/null 2>>"$OUT/01_apply.log"
    log "  recorded"
  fi
}

# Dependency order: allocator prerequisite -> intake -> privilege remediation.
run_migration "20261220003333" "as001r_ticket_number_full_width" \
  "supabase/migrations/20261220003333_as001r_ticket_number_full_width.sql" verify_fullwidth
run_migration "20261220010000" "as002b1_create_service_ticket_rpc" \
  "$INTAKE_FILE" verify_intake
run_migration "20261221000000" "as002b1_create_service_ticket_rpc_privilege_remediation" \
  "supabase/migrations/20261221000000_as002b1_create_service_ticket_rpc_privilege_remediation.sql" verify_remediation

log "== final catalog gate (all 13 assertions) =="
if ! verify_catalog "$OUT/01_apply.log"; then
  echo "::error::final catalog gate failed"
  exit 1
fi
log "  final catalog gate passed"

log "== ledger name verification =="
verify_ledger_pairs() {
  local pair v n got
  for pair in \
    "20261220003333 as001r_ticket_number_full_width" \
    "20261220010000 as002b1_create_service_ticket_rpc" \
    "20261221000000 as002b1_create_service_ticket_rpc_privilege_remediation"; do
    v="${pair%% *}"; n="${pair#* }"
    got="$(psql "$STAGING_DB_URL" -Atc "SELECT COALESCE(name,'') FROM supabase_migrations.schema_migrations WHERE version='$v'" 2>>"$OUT/01_apply.log")"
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

psql "$STAGING_DB_URL" -Atc \
  "SELECT version || ' ' || COALESCE(name, '') FROM supabase_migrations.schema_migrations ORDER BY version" \
  > "$OUT/post_ledger.txt" 2>>"$OUT/01_apply.log"
log "post-apply ledger captured"
log "apply complete"
