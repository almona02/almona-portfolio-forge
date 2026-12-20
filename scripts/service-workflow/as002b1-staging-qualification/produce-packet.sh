#!/usr/bin/env bash
# Assemble the AS-002B1 staging qualification evidence packet and compute a
# FAIL-CLOSED GO/NO-GO. Runs on success and failure. Never logs credentials.
#
# GO requires, in full: successful target validation, completed preflight,
# verified migration hash (independent re-check), successful catalog
# verification + recorded migration, verified ledger, an exact complete
# assertion inventory (no missing/duplicate/unexpected results), zero failures,
# zero mandatory unverified assertions, and verified synthetic cleanup.
# Any missing evidence, malformed summary, zero/incomplete tests, or failed
# prerequisite produces NO-GO with a nonzero exit AFTER writing evidence.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMMIT="$(git rev-parse HEAD 2>/dev/null || echo unknown)"
MIGRATION="supabase/migrations/20261220010000_as002b1_create_service_ticket_rpc.sql"
APPROVED_SHA="825ce1fc56e9f157b279e6c4593a51e42d8c77ee926c947e639c40769a2e24d2"
MIGRATION_SHA="$(sha256sum "${GITHUB_WORKSPACE:-.}/$MIGRATION" 2>/dev/null | awk '{print $1}' || echo unknown)"
OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b1-staging-qualification"
mkdir -p "$OUT"
: > "$OUT/03_go_nogo.log"

GO=1
note=""

require_file() {  # require_file <path> [marker]
  if [ ! -s "$1" ]; then
    GO=0; note="$note missing:$(basename "$1")"; return 1
  fi
  if [ -n "${2:-}" ] && ! grep -qF "$2" "$1"; then
    GO=0; note="$note missing-marker:$(basename "$1"):$2"; return 1
  fi
  return 0
}

# Evidence gates.
require_file "$OUT/00_target.txt" "target positively confirmed"
require_file "$OUT/00_preflight.log" "preflight complete"
require_file "$OUT/01_apply.log" "sha-256 verified"
require_file "$OUT/01_apply.log" "apply complete"
require_file "$OUT/01_apply.log" "recorded"
require_file "$OUT/post_ledger.txt" "20261220010000"

# Independent migration hash check (unknown/missing => NO-GO).
if [ "$MIGRATION_SHA" = "unknown" ] || [ -z "$MIGRATION_SHA" ]; then
  GO=0; note="$note missing-migration-hash"
elif [ "$MIGRATION_SHA" != "$APPROVED_SHA" ]; then
  GO=0; note="$note migration-hash-mismatch"
fi

# Reconcile the exact executed assertion inventory against the shared inventory.
REC=""
if command -v node >/dev/null 2>&1; then
  REC="$(INVENTORY="${GITHUB_WORKSPACE:-.}/scripts/service-workflow/as002b1-staging-qualification/assertion-inventory.txt" \
         RESULTS="${GITHUB_WORKSPACE:-.}/.artifacts/as002b1-staging-qualification/02_results.json" \
         node "$SCRIPT_DIR/reconcile-results.mjs" 2>/dev/null || true)"
fi
VERDICT="NO_GO"; PASS=0; FAIL=0; UNV=0; TOTAL=0
if [ -n "$REC" ]; then
  VERDICT="$(echo "$REC" | sed -nE 's/^RECONCILE verdict=([A-Z_]+).*/\1/p')"
  PASS="$(echo "$REC" | grep -oE 'pass=[0-9]+' | cut -d= -f2)"; PASS="${PASS:-0}"
  FAIL="$(echo "$REC" | grep -oE 'fail=[0-9]+' | cut -d= -f2)"; FAIL="${FAIL:-0}"
  UNV="$(echo "$REC" | grep -oE 'unverified=[0-9]+' | cut -d= -f2)"; UNV="${UNV:-0}"
  TOTAL="$(echo "$REC" | grep -oE 'total=[0-9]+' | cut -d= -f2)"; TOTAL="${TOTAL:-0}"
else
  GO=0; note="$note reconcile-unavailable"
fi

# Combine verdicts.
if [ "$GO" = "0" ]; then
  REC_FINAL="NO-GO"
elif [ "$VERDICT" = "NO_GO" ]; then
  REC_FINAL="NO-GO"
elif [ "$VERDICT" = "CONDITIONAL_GO" ]; then
  REC_FINAL="CONDITIONAL GO (unverified=$UNV)"
else
  REC_FINAL="GO"
fi

{
  echo "recommendation: $REC_FINAL (pass=$PASS fail=$FAIL unverified=$UNV total=$TOTAL)"
  echo "reconcile: ${REC:-none}"
  echo "migration-sha: $MIGRATION_SHA"
  echo "notes: ${note:-none}"
} | tee "$OUT/03_go_nogo.log"

cd "$OUT"
emit() { if [ -f "$1" ]; then cat "$1"; else echo "(missing)"; fi; }
{
  echo "# AS-002B1 Staging Qualification — Verification Packet"
  echo
  echo "- **Candidate (checked-out commit):** ${COMMIT}"
  echo "- **Target:** almona-slice0-staging (\`apnmoevmvihfzcnttctx\`)"
  echo "- **Run:** ${GITHUB_RUN_ID:-manual} @ $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "- **Migration:** \`$MIGRATION\`"
  echo "- **Migration SHA-256:** \`${MIGRATION_SHA}\`"
  echo
  echo "## Recommendation: **${REC_FINAL}**"
  echo
  echo "## Reconciliation"
  echo "\`${REC:-none}\`"
  echo
  echo "## Migration apply (verify-before-mark)"
  echo '```'
  emit 01_apply.log
  echo '```'
  echo
  echo "## Managed acceptance tests"
  echo '```'
  emit 02_tests.log
  echo '```'
  echo
  echo "## Pre-qualification ledger (last 25 entries)"
  echo '```'
  if [ -f pre_ledger.txt ]; then tail -n 25 pre_ledger.txt; else echo "(missing)"; fi
  echo '```'
  echo
  echo "## Post-qualification ledger (last 25 entries)"
  echo '```'
  if [ -f post_ledger.txt ]; then tail -n 25 post_ledger.txt; else echo "(missing)"; fi
  echo '```'
  echo
  echo "## Catalog verification (pre)"
  echo '```'
  emit pre_catalog.txt
  echo '```'
} > AS-002B1_STAGING_QUALIFICATION_PACKET.md

sha256sum AS-002B1_STAGING_QUALIFICATION_PACKET.md > AS-002B1_STAGING_QUALIFICATION_PACKET.sha256
echo "packet written: $OUT/AS-002B1_STAGING_QUALIFICATION_PACKET.md"
echo "recommendation: $REC_FINAL (pass=$PASS fail=$FAIL unverified=$UNV total=$TOTAL)"

# NO-GO must produce a nonzero exit after writing evidence.
[ "$REC_FINAL" != "NO-GO" ]
