#!/usr/bin/env bash
# AS-002B2 staging qualification — apply the reviewed migrations in dependency
# order with verify-before-mark and explicit reconciliation states:
#
#   1. 20261222000000_as002b2_service_customer_party.sql  (original, byte-frozen)
#   2. 20261222010000_as002b2_stale_revision_pt409.sql     (forward remediation)
#
#   State A — ledger absent AND objects absent     -> apply, verify, record.
#   State B — exact recorded version/name AND valid catalog -> verify and skip.
#   State C — ledger/catalog disagreement          -> stop safely with evidence.
#   State D — applied-but-unrecorded (objects present, ledger absent)
#             -> re-apply idempotently, re-verify, then record.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

STAGING_PROJECT_REF="${STAGING_PROJECT_REF:-apnmoevmvihfzcnttctx}"
PROD_PROJECT_REF="${PROD_PROJECT_REF:-shfsebdncjnncqqnewfj}"
bash "$SCRIPT_DIR/../as002b1-staging-qualification/validate-db-target.sh"

OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b2-staging-qualification"
mkdir -p "$OUT"
: > "$OUT/01_apply.log"

log() { echo "$@" | tee -a "$OUT/01_apply.log"; }

# shellcheck source=./catalog-verify.sh
source "$SCRIPT_DIR/catalog-verify.sh"

ORIG_VERSION="20261222000000"
ORIG_NAME="as002b2_service_customer_party"
ORIG_FILE="supabase/migrations/20261222000000_as002b2_service_customer_party.sql"
ORIG_SHA="899f835329fa8dd7ba5a4753fb7cedbaf604653f632123f58e7d7eabf7902e0c"

FIX_VERSION="20261222010000"
FIX_NAME="as002b2_stale_revision_pt409"
FIX_FILE="supabase/migrations/20261222010000_as002b2_stale_revision_pt409.sql"
FIX_SHA="00c6dd4ff1eb6107e3d137ca6e83a4d1f477ea5a696ad7b95ee53d61cc1f6a24"

log "== original migration hash check =="
ACTUAL_SHA="$(sha256sum "${GITHUB_WORKSPACE:-.}/$ORIG_FILE" | awk '{print $1}')"
if [ "$ACTUAL_SHA" != "$ORIG_SHA" ]; then
  echo "::error::original migration SHA-256 mismatch (expected $ORIG_SHA, got $ACTUAL_SHA)"
  exit 1
fi
log "  sha-256 verified: $ACTUAL_SHA"

log "== remediation migration hash check =="
FIX_ACTUAL_SHA="$(sha256sum "${GITHUB_WORKSPACE:-.}/$FIX_FILE" | awk '{print $1}')"
if [ "$FIX_ACTUAL_SHA" != "$FIX_SHA" ]; then
  echo "::error::remediation migration SHA-256 mismatch (expected $FIX_SHA, got $FIX_ACTUAL_SHA)"
  exit 1
fi
log "  sha-256 verified: $FIX_ACTUAL_SHA"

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
ledger_name() {  # ledger_name <version>
  psql "$STAGING_DB_URL" -Atc "SELECT COALESCE(name,'') FROM supabase_migrations.schema_migrations WHERE version='$1'" 2>>"$OUT/01_apply.log"
}
objects_present() {
  local v
  v="$(psql "$STAGING_DB_URL" -Atc "SELECT to_regprocedure('public.register_service_customer_party(uuid,text,text,text,text,text,text,text,uuid[],text)') IS NOT NULL" 2>>"$OUT/01_apply.log")"
  [ "$v" = "t" ]
}

apply_one() {  # apply_one <version> <name> <file> <verify-fn> [objects-probe]
  local version="$1" name="$2" file="$3" vfn="$4" probe="${5:-}"
  log "== $version $name =="
  if ledger_has "$version"; then
    local rec_name
    rec_name="$(ledger_name "$version")"
    if [ "$rec_name" != "$name" ]; then
      log "RECONCILE disagreement: recorded name '$rec_name' != '$name'"
      echo "::error::ledger/catalog disagreement: version $version recorded as '$rec_name' (expected '$name')"
      exit 1
    fi
    if "$vfn" "$OUT/01_apply.log"; then
      log "RECONCILE skip: version $version '$name' recorded and verified"
    else
      log "RECONCILE disagreement: version $version recorded but verification failed"
      echo "::error::ledger/catalog disagreement: $version recorded but effects absent"
      exit 1
    fi
  else
    if [ -n "$probe" ] && "$probe"; then
      log "RECONCILE recovery: objects present but version $version not recorded (applied-but-unrecorded)"
    else
      log "RECONCILE fresh: objects absent and version $version not recorded"
    fi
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

# Original (verify full catalog) then remediation (verify PT409).
apply_one "$ORIG_VERSION" "$ORIG_NAME" "$ORIG_FILE" verify_catalog objects_present
apply_one "$FIX_VERSION" "$FIX_NAME" "$FIX_FILE" verify_remediation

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

psql "$STAGING_DB_URL" -Atc \
  "SELECT version || ' ' || COALESCE(name, '') FROM supabase_migrations.schema_migrations ORDER BY version" \
  > "$OUT/post_ledger.txt" 2>>"$OUT/01_apply.log"
log "post-apply ledger captured"
log "apply complete"
