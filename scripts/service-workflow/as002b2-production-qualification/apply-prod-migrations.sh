#!/usr/bin/env bash
# AS-002B2 production qualification — apply the two reviewed migrations to the
# production target in dependency order with verify-before-mark and idempotent
# recovery. Never records a version whose effects are unverified.
#
#   1. 20261222000000_as002b2_service_customer_party  (original, byte-frozen)
#   2. 20261222010000_as002b2_stale_revision_pt409     (forward remediation)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PARENT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
STAGING_QUAL="$PARENT_DIR/as002b2-staging-qualification"
PROD_CUTOVER="$PARENT_DIR/as002b1-production-cutover"

# Fail-closed PRODUCTION target validation before any connection.
PROD_PROJECT_REF="${PROD_PROJECT_REF:-shfsebdncjnncqqnewfj}"
STAGING_PROJECT_REF="${STAGING_PROJECT_REF:-apnmoevmvihfzcnttctx}"
"$PROD_CUTOVER/validate-prod-target.sh"

# catalog-verify.sh reads STAGING_DB_URL; alias the production URL to it.
export STAGING_DB_URL="${PROD_DB_URL}"

OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b2-production-qualification"
mkdir -p "$OUT"
: > "$OUT/01_apply.log"

log() { echo "$@" | tee -a "$OUT/01_apply.log"; }

# shellcheck source=../as002b2-staging-qualification/catalog-verify.sh
source "$STAGING_QUAL/catalog-verify.sh"

ORIG_VERSION="20261222000000"
ORIG_NAME="as002b2_service_customer_party"
ORIG_FILE="supabase/migrations/20261222000000_as002b2_service_customer_party.sql"
ORIG_SHA="899f835329fa8dd7ba5a4753fb7cedbaf604653f632123f58e7d7eabf7902e0c"

FIX_VERSION="20261222010000"
FIX_NAME="as002b2_stale_revision_pt409"
FIX_FILE="supabase/migrations/20261222010000_as002b2_stale_revision_pt409.sql"
FIX_SHA="00c6dd4ff1eb6107e3d137ca6e83a4d1f477ea5a696ad7b95ee53d61cc1f6a24"

log "== AS-002B2 migration hash checks =="
for spec in "$ORIG_FILE|$ORIG_SHA" "$FIX_FILE|$FIX_SHA"; do
  file="${spec%%|*}"; want="${spec#*|}"
  got="$(sha256sum "${GITHUB_WORKSPACE:-.}/$file" | awk '{print $1}')"
  if [ "$got" != "$want" ]; then
    echo "::error::migration SHA-256 mismatch for $file (expected $want, got $got)"
    exit 1
  fi
  log "  sha-256 verified: $got"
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
ledger_name() {
  psql "$PROD_DB_URL" -Atc "SELECT COALESCE(name,'') FROM supabase_migrations.schema_migrations WHERE version='$1'" 2>>"$OUT/01_apply.log"
}

run_migration() {  # run_migration <version> <name> <file> <verify-fn>
  local version="$1" name="$2" file="$3" vfn="$4"
  log "== $version $name =="
  if ledger_has "$version"; then
    if [ "$(ledger_name "$version")" != "$name" ]; then
      echo "::error::ledger name mismatch for $version (got '$(ledger_name "$version")', want '$name')"
      exit 1
    fi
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

run_migration "$ORIG_VERSION" "$ORIG_NAME" "$ORIG_FILE" verify_catalog
run_migration "$FIX_VERSION" "$FIX_NAME" "$FIX_FILE" verify_remediation

log "== final catalog gate =="
if ! verify_catalog "$OUT/01_apply.log"; then
  echo "::error::final catalog gate failed"
  exit 1
fi
if ! verify_remediation "$OUT/01_apply.log"; then
  echo "::error::final remediation gate failed"
  exit 1
fi
log "  final catalog gate passed"

log "== ledger name verification =="
for pair in "$ORIG_VERSION $ORIG_NAME" "$FIX_VERSION $FIX_NAME"; do
  v="${pair%% *}"; n="${pair#* }"
  got="$(ledger_name "$v")"
  if [ "$got" = "$n" ]; then
    log "  ok: $v $n"
  else
    echo "::error::ledger name mismatch for $v (got '$got', want '$n')"
    exit 1
  fi
done
log "  ledger names verified"

psql "$PROD_DB_URL" -Atc \
  "SELECT version || ' ' || COALESCE(name, '') FROM supabase_migrations.schema_migrations ORDER BY version" \
  > "$OUT/post_ledger.txt" 2>>"$OUT/01_apply.log"
log "post-apply ledger captured"
log "apply complete"
