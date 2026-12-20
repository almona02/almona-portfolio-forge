#!/usr/bin/env bash
# AS-002B1 staging qualification — apply the single reviewed migration with
# verify-before-mark. Never replays historical migrations.
#
# - Fail-closed DB target validation (B4).
# - Verifies the migration file SHA-256 (exact expected hash).
# - If the version is already recorded, RE-VERIFIES the exact catalog effects
#   (shared catalog-verify.sh) before skipping; stops on any mismatch.
# - Applies with ON_ERROR_STOP, then verifies exact catalog effects before
#   recording the version.
# - Distinguishes a failed ledger query from an absent version.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Fail-closed DB target validation (B4) before any connection.
STAGING_PROJECT_REF="${STAGING_PROJECT_REF:-apnmoevmvihfzcnttctx}"
PROD_PROJECT_REF="${PROD_PROJECT_REF:-shfsebdncjnncqqnewfj}"
"$SCRIPT_DIR/validate-db-target.sh"

OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b1-staging-qualification"
mkdir -p "$OUT"
: > "$OUT/01_apply.log"

log() { echo "$@" | tee -a "$OUT/01_apply.log"; }

VERSION="20261220010000"
NAME="as002b1_create_service_ticket_rpc"
FILE="supabase/migrations/${VERSION}_${NAME}.sql"
EXPECTED_SHA="825ce1fc56e9f157b279e6c4593a51e42d8c77ee926c947e639c40769a2e24d2"

# shellcheck source=./catalog-verify.sh
source "$SCRIPT_DIR/catalog-verify.sh"

log "== migration hash check =="
ACTUAL_SHA="$(sha256sum "$FILE" | awk '{print $1}')"
log "  expected: $EXPECTED_SHA"
log "  actual:   $ACTUAL_SHA"
if [ "$ACTUAL_SHA" != "$EXPECTED_SHA" ]; then
  echo "::error::migration SHA-256 mismatch"
  exit 1
fi
log "  sha-256 verified"

# Distinguish a failed ledger query from an absent version.
set +e
ledger_out="$(psql "$STAGING_DB_URL" -Atc "SELECT version FROM supabase_migrations.schema_migrations WHERE version='${VERSION}'" 2>>"$OUT/01_apply.log")"
ledger_rc=$?
set -e
if [ "$ledger_rc" -ne 0 ]; then
  echo "::error::ledger query failed (rc=$ledger_rc); cannot determine migration state"
  exit 1
fi

if [ "$ledger_out" = "$VERSION" ]; then
  log "version ${VERSION} already recorded; re-verifying catalog effects"
  if verify_catalog "$OUT/01_apply.log"; then
    log "  already recorded and verified; skipping"
  else
    echo "::error::version ${VERSION} is recorded but its effects are absent (ledger/catalog mismatch)"
    exit 1
  fi
else
  log "applying ${FILE}"
  psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -f "$FILE" > "$OUT/apply_${VERSION}.log" 2>&1
  log "  applied rc=0"

  if ! verify_catalog "$OUT/01_apply.log"; then
    echo "::error::catalog verification failed for ${VERSION}; not recorded"
    exit 1
  fi
  log "  verified"

  psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -c \
    "INSERT INTO supabase_migrations.schema_migrations (version, statements, name) VALUES ('${VERSION}', '{}'::text[], '${NAME}') ON CONFLICT (version) DO NOTHING" \
    > /dev/null 2>>"$OUT/01_apply.log"
  log "  recorded"
fi

psql "$STAGING_DB_URL" -Atc \
  "SELECT version || ' ' || COALESCE(name, '') FROM supabase_migrations.schema_migrations ORDER BY version" \
  > "$OUT/post_ledger.txt" 2>>"$OUT/01_apply.log"
log "post-apply ledger captured"
log "apply complete"
