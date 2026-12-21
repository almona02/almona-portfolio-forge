#!/usr/bin/env bash
# Assemble the AS-002B1 closure production evidence packet and compute a FAIL-CLOSED
# GO/NO-GO. Runs on success and failure. Never logs credentials.
#
# Reads: production apply evidence (.artifacts/as002b1-closure-production),
# managed assertion results (.artifacts/as002b1-staging-qualification), and closure
# assertion results (.artifacts/as002b1-closure-staging).
#
# GO requires, in full: successful target validation, verified closure migration
# hashes, successful catalog verification + recorded migrations, verified ledger,
# exact complete managed + closure assertion inventories (no missing/duplicate/
# unexpected results, zero failures, zero mandatory unverified), and success
# markers. Any missing evidence produces NO-GO with a nonzero exit AFTER writing
# evidence.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
QUAL_DIR="$SCRIPT_DIR/../as002b1-staging-qualification"
COMMIT="$(git rev-parse HEAD 2>/dev/null || echo unknown)"
PROD_OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b1-closure-production"
QUAL_OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b1-staging-qualification"
CLOSURE_OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b1-closure-staging"
mkdir -p "$PROD_OUT"
: > "$PROD_OUT/03_go_nogo.log"

ENFORCE_FILE="supabase/migrations/20261221010000_as002b1_enforce_canonical_intake.sql"
ENFORCE_SHA="46719a2c0cbc11956a7b115306346de33832409eaf2f998280b56b1bef5c2870"
REMEDIATE_FILE="supabase/migrations/20261221020000_as002b1_closure_privilege_remediation.sql"
REMEDIATE_SHA="1dee37e6977ba5dcc08044bfa86a9293f3ae2be2b514a2e7d79c1855304f3e4b"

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
require_file "$PROD_OUT/00_target.txt" "target positively confirmed"
require_file "$PROD_OUT/01_apply.log" "sha-256 verified"
require_file "$PROD_OUT/01_apply.log" "apply complete"
require_file "$PROD_OUT/01_apply.log" "recorded"
require_file "$PROD_OUT/post_ledger.txt" "20261221010000"
require_file "$PROD_OUT/post_ledger.txt" "20261221020000"

# Successful test-process execution markers (a crashed/zero/failed run must not
# produce GO): each log must carry its summary line with fail=0.
require_marker() {  # require_marker <logfile> <summary-prefix>
  local log="$1" prefix="$2" line
  if [ ! -s "$log" ]; then
    GO=0; note="$note missing-log:$(basename "$log")"; return 1
  fi
  line="$(grep -E "^${prefix} " "$log" 2>/dev/null | tail -n1)"
  if [ -z "$line" ]; then
    GO=0; note="$note missing-marker:$(basename "$log"):$prefix"; return 1
  fi
  if ! echo "$line" | grep -qE 'fail=0( |$)'; then
    GO=0; note="$note failed-marker:$(basename "$log"):$prefix"; return 1
  fi
  return 0
}
require_marker "$QUAL_OUT/02_tests.log" "MANAGED_TESTS"
require_marker "$CLOSURE_OUT/02_tests.log" "CLOSURE_TESTS"

# Explicit success markers written ONLY after each test process exits 0.
require_file "$QUAL_OUT/02_success.marker" "ok"
require_file "$CLOSURE_OUT/02_success.marker" "ok"

# Managed qualification marker written ONLY after full reconciliation + the
# provider-disabled check succeed.
require_file "$QUAL_OUT/02_managed_qualified.marker"

# Results JSON must exist and be parseable (reconciliation re-verifies contents).
require_file "$QUAL_OUT/02_results.json"
require_file "$CLOSURE_OUT/02_results.json"

# Independent migration hash checks (unknown/missing => NO-GO).
for spec in "$ENFORCE_FILE|$ENFORCE_SHA" "$REMEDIATE_FILE|$REMEDIATE_SHA"; do
  file="${spec%%|*}"; want="${spec#*|}"
  got="$(sha256sum "${GITHUB_WORKSPACE:-.}/$file" 2>/dev/null | awk '{print $1}' || echo unknown)"
  if [ "$got" = "unknown" ] || [ -z "$got" ]; then
    GO=0; note="$note missing-hash:$file"
  elif [ "$got" != "$want" ]; then
    GO=0; note="$note hash-mismatch:$file"
  fi
done

# Reconcile the executed assertion inventories (managed + closure).
reconcile() {  # reconcile <inventory> <results>
  if command -v node >/dev/null 2>&1; then
    INVENTORY="$1" RESULTS="$2" node "$QUAL_DIR/reconcile-results.mjs" 2>/dev/null || true
  else
    echo ""
  fi
}

REC_MANAGED="$(reconcile \
  "${GITHUB_WORKSPACE:-.}/scripts/service-workflow/as002b1-staging-qualification/assertion-inventory.txt" \
  "$QUAL_OUT/02_results.json")"
REC_CLOSURE="$(reconcile \
  "${GITHUB_WORKSPACE:-.}/scripts/service-workflow/as002b1-closure-staging/assertion-inventory-closure.txt" \
  "$CLOSURE_OUT/02_results.json")"

verdict_of() { echo "$1" | sed -nE 's/^RECONCILE verdict=([A-Z_]+).*/\1/p'; }
count_of() { echo "$1" | grep -oE "$2=[0-9]+" | head -1 | cut -d= -f2; }

VERDICT_M="$(verdict_of "$REC_MANAGED")"; VERDICT_M="${VERDICT_M:-NO_GO}"
VERDICT_C="$(verdict_of "$REC_CLOSURE")"; VERDICT_C="${VERDICT_C:-NO_GO}"

# The managed qualification marker verdict must equal the reconciled verdict.
MQ="$(cat "$QUAL_OUT/02_managed_qualified.marker" 2>/dev/null || echo '')"
if [ -z "$MQ" ] || [ "$MQ" != "$VERDICT_M" ]; then
  GO=0; note="$note managed-marker-verdict-mismatch"
fi
FAIL_M="$(count_of "$REC_MANAGED" fail)"; FAIL_M="${FAIL_M:-0}"
FAIL_C="$(count_of "$REC_CLOSURE" fail)"; FAIL_C="${FAIL_C:-0}"
UNV_M="$(count_of "$REC_MANAGED" unverified)"; UNV_M="${UNV_M:-0}"
TOTAL_M="$(count_of "$REC_MANAGED" total)"; TOTAL_M="${TOTAL_M:-0}"
TOTAL_C="$(count_of "$REC_CLOSURE" total)"; TOTAL_C="${TOTAL_C:-0}"

# Reconcile the summary-line counts against the JSON-derived reconcile counts.
check_counts() {
  local sum="$1" rec="$2"
  local sp sf st su rp rf rt ru
  sp="$(echo "$sum" | grep -oE 'pass=[0-9]+' | head -1 | cut -d= -f2)"
  sf="$(echo "$sum" | grep -oE 'fail=[0-9]+' | head -1 | cut -d= -f2)"
  st="$(echo "$sum" | grep -oE 'total=[0-9]+' | head -1 | cut -d= -f2)"
  su="$(echo "$sum" | grep -oE 'unverified=[0-9]+' | head -1 | cut -d= -f2)"
  rp="$(echo "$rec" | grep -oE 'pass=[0-9]+' | head -1 | cut -d= -f2)"
  rf="$(echo "$rec" | grep -oE 'fail=[0-9]+' | head -1 | cut -d= -f2)"
  rt="$(echo "$rec" | grep -oE 'total=[0-9]+' | head -1 | cut -d= -f2)"
  ru="$(echo "$rec" | grep -oE 'unverified=[0-9]+' | head -1 | cut -d= -f2)"
  [ -n "$sp" ] && [ "$sp" = "$rp" ] && [ "$sf" = "$rf" ] && [ "$st" = "$rt" ] && [ "${su:-0}" = "${ru:-0}" ]
}
SUM_M="$(grep -E '^MANAGED_TESTS ' "$QUAL_OUT/02_tests.log" 2>/dev/null | tail -n1)"
SUM_C="$(grep -E '^CLOSURE_TESTS ' "$CLOSURE_OUT/02_tests.log" 2>/dev/null | tail -n1)"
if ! check_counts "$SUM_M" "$REC_MANAGED"; then GO=0; note="$note count-mismatch-managed"; fi
if ! check_counts "$SUM_C" "$REC_CLOSURE"; then GO=0; note="$note count-mismatch-closure"; fi

# Combine verdicts: both must be GO (or CONDITIONAL_GO for the managed, which has
# optional assertions). The closure inventory is fully mandatory (GO only).
REC_FINAL="NO-GO"
if [ "$GO" = "1" ]; then
  if { [ "$VERDICT_M" = "GO" ] || [ "$VERDICT_M" = "CONDITIONAL_GO" ]; } && [ "$VERDICT_C" = "GO" ]; then
    REC_FINAL="GO"
    [ "$VERDICT_M" = "CONDITIONAL_GO" ] && REC_FINAL="CONDITIONAL GO (managed unverified=$UNV_M)"
  fi
fi

{
  echo "recommendation: $REC_FINAL (managed total=$TOTAL_M fail=$FAIL_M unverified=$UNV_M; closure total=$TOTAL_C fail=$FAIL_C)"
  echo "reconcile-managed: ${REC_MANAGED:-none}"
  echo "reconcile-closure: ${REC_CLOSURE:-none}"
  echo "enforce-migration-sha: $(sha256sum "${GITHUB_WORKSPACE:-.}/$ENFORCE_FILE" 2>/dev/null | awk '{print $1}' || echo unknown)"
  echo "remediate-migration-sha: $(sha256sum "${GITHUB_WORKSPACE:-.}/$REMEDIATE_FILE" 2>/dev/null | awk '{print $1}' || echo unknown)"
  echo "notes: ${note:-none}"
} | tee "$PROD_OUT/03_go_nogo.log"

cd "$PROD_OUT"
emit() { if [ -f "$1" ]; then cat "$1"; else echo "(missing)"; fi; }
{
  echo "# AS-002B1 Closure Production Qualification — Verification Packet"
  echo
  echo "- **Candidate (checked-out commit):** ${COMMIT}"
  echo "- **Target:** production (\`shfsebdncjnncqqnewfj\`)"
  echo "- **Run:** ${GITHUB_RUN_ID:-manual} @ $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "- **Migrations:** \`$ENFORCE_FILE\`, \`$REMEDIATE_FILE\`"
  echo
  echo "## Recommendation: **${REC_FINAL}**"
  echo
  echo "## Reconciliation (managed)"
  echo "\`${REC_MANAGED:-none}\`"
  echo
  echo "## Reconciliation (closure)"
  echo "\`${REC_CLOSURE:-none}\`"
  echo
  echo "## Migration apply (verify-before-mark)"
  echo '```'
  emit 01_apply.log
  echo '```'
  echo
  echo "## Post-qualification ledger (last 25 entries)"
  echo '```'
  if [ -f post_ledger.txt ]; then tail -n 25 post_ledger.txt; else echo "(missing)"; fi
  echo '```'
} > AS-002B1_CLOSURE_PRODUCTION_PACKET.md

sha256sum AS-002B1_CLOSURE_PRODUCTION_PACKET.md > AS-002B1_CLOSURE_PRODUCTION_PACKET.sha256
echo "packet written: $PROD_OUT/AS-002B1_CLOSURE_PRODUCTION_PACKET.md"
echo "recommendation: $REC_FINAL (managed total=$TOTAL_M fail=$FAIL_M unverified=$UNV_M; closure total=$TOTAL_C fail=$FAIL_C)"

# NO-GO must produce a nonzero exit after writing evidence.
[ "$REC_FINAL" != "NO-GO" ]
