#!/usr/bin/env bash
# AS-002B2 staging qualification — apply the single reviewed migration
# (20261222000000_as002b2_service_customer_party.sql) with verify-before-mark
# and explicit reconciliation states.
#
#   State A — ledger absent AND objects absent   -> apply, verify, record.
#   State B — exact recorded version/name AND valid catalog -> verify and skip.
#   State C — ledger/catalog disagreement (recorded but catalog invalid, or
#             objects present while ledger absent/renamed) -> stop safely with
#             explicit reconciliation evidence; never blindly replay history.
#   State D — applied-but-unrecorded (objects present, ledger entry absent)
#             -> re-apply idempotently, re-verify, then record (never records an
#             unverified version). Distinguished from a failed ledger query.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Fail-closed DB target validation before any connection (reuses the AS-002B1
# generic validator via explicit bash invocation).
STAGING_PROJECT_REF="${STAGING_PROJECT_REF:-apnmoevmvihfzcnttctx}"
PROD_PROJECT_REF="${PROD_PROJECT_REF:-shfsebdncjnncqqnewfj}"
bash "$SCRIPT_DIR/../as002b1-staging-qualification/validate-db-target.sh"

OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b2-staging-qualification"
mkdir -p "$OUT"
: > "$OUT/01_apply.log"

log() { echo "$@" | tee -a "$OUT/01_apply.log"; }

# shellcheck source=./catalog-verify.sh
source "$SCRIPT_DIR/catalog-verify.sh"

VERSION="20261222000000"
NAME="as002b2_service_customer_party"
FILE="supabase/migrations/20261222000000_as002b2_service_customer_party.sql"
EXPECTED_SHA="899f835329fa8dd7ba5a4753fb7cedbaf604653f632123f58e7d7eabf7902e0c"

log "== AS-002B2 migration hash check =="
ACTUAL_SHA="$(sha256sum "${GITHUB_WORKSPACE:-.}/$FILE" | awk '{print $1}')"
if [ "$ACTUAL_SHA" != "$EXPECTED_SHA" ]; then
  echo "::error::AS-002B2 migration SHA-256 mismatch (expected $EXPECTED_SHA, got $ACTUAL_SHA)"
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
ledger_name() {  # ledger_name <version>
  psql "$STAGING_DB_URL" -Atc "SELECT COALESCE(name,'') FROM supabase_migrations.schema_migrations WHERE version='$1'" 2>>"$OUT/01_apply.log"
}
# Objects-present probe: the migration's canonical RPC exists (pre-record state).
objects_present() {
  local v
  v="$(psql "$STAGING_DB_URL" -Atc "SELECT to_regprocedure('public.register_service_customer_party(uuid,text,text,text,text,text,text,text,uuid[],text)') IS NOT NULL" 2>>"$OUT/01_apply.log")"
  [ "$v" = "t" ]
}

RECONCILIATION=""
if ledger_has "$VERSION"; then
  REC_NAME="$(ledger_name "$VERSION")"
  if [ "$REC_NAME" != "$NAME" ]; then
    # State C — recorded under a different name.
    log "RECONCILE disagreement: recorded name '$REC_NAME' != '$NAME'"
    echo "::error::ledger/catalog disagreement: version $VERSION recorded as '$REC_NAME' (expected '$NAME')"
    exit 1
  fi
  if verify_catalog "$OUT/01_apply.log"; then
    log "RECONCILE skip: version $VERSION '$NAME' recorded and catalog verified"
    RECONCILIATION="recorded-verified-skip"
  else
    # State C — recorded but its effects are absent.
    log "RECONCILE disagreement: version $VERSION recorded but catalog verification failed"
    echo "::error::ledger/catalog disagreement: $VERSION recorded but effects absent (see catalog gate)"
    exit 1
  fi
else
  if objects_present; then
    log "RECONCILE recovery: objects present but version $VERSION not recorded (applied-but-unrecorded)"
    RECONCILIATION="applied-but-unrecorded-recovery"
  else
    log "RECONCILE fresh: objects absent and version $VERSION not recorded"
    RECONCILIATION="fresh-apply"
  fi
  log "  applying $FILE (idempotent)"
  psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -f "${GITHUB_WORKSPACE:-.}/$FILE" > "$OUT/apply_${VERSION}.log" 2>&1
  if ! verify_catalog "$OUT/01_apply.log"; then
    echo "::error::$VERSION verification failed; not recorded"
    exit 1
  fi
  psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -c \
    "INSERT INTO supabase_migrations.schema_migrations (version, statements, name) VALUES ('$VERSION', '{}'::text[], '$NAME') ON CONFLICT (version) DO NOTHING" \
    > /dev/null 2>>"$OUT/01_apply.log"
  log "  recorded ($RECONCILIATION)"
fi

log "== final catalog gate =="
if ! verify_catalog "$OUT/01_apply.log"; then
  echo "::error::final catalog gate failed"
  exit 1
fi
log "  final catalog gate passed"

log "== ledger name verification =="
got="$(ledger_name "$VERSION")"
if [ "$got" = "$NAME" ]; then
  log "  ok: $VERSION $NAME"
else
  echo "::error::ledger name mismatch for $VERSION (got '$got', want '$NAME')"
  exit 1
fi
log "  ledger names verified"

psql "$STAGING_DB_URL" -Atc \
  "SELECT version || ' ' || COALESCE(name, '') FROM supabase_migrations.schema_migrations ORDER BY version" \
  > "$OUT/post_ledger.txt" 2>>"$OUT/01_apply.log"
log "post-apply ledger captured"
log "apply complete (reconciliation=$RECONCILIATION)"
