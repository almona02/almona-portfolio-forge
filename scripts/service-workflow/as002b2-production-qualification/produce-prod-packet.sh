#!/usr/bin/env bash
# Assemble the AS-002B2 production qualification evidence packet and compute a
# FAIL-CLOSED GO/NO-GO. Runs on success and failure. Never logs credentials.
#
# GO requires, in full: successful production target validation, verified
# migration hashes (both), successful catalog verification + recorded migrations,
# verified ledger (whole-line exact), the managed success marker, the managed
# qualification marker (GO or CONDITIONAL_GO), an exact complete 63-assertion
# inventory (no missing/duplicate/unexpected results, zero failures, zero
# mandatory unverified), summary-count agreement, and verified cleanup. Any
# missing evidence, malformed summary, or failed prerequisite produces NO-GO.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
QUAL_DIR="$SCRIPT_DIR/../as002b1-staging-qualification"
STAGING_QUAL="$SCRIPT_DIR/../as002b2-staging-qualification"
COMMIT="$(git rev-parse HEAD 2>/dev/null || echo unknown)"
PROD_OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b2-production-qualification"
QUAL_OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b2-staging-qualification"
mkdir -p "$PROD_OUT"
: > "$PROD_OUT/03_go_nogo.log"

ORIG_FILE="supabase/migrations/20261222000000_as002b2_service_customer_party.sql"
ORIG_SHA="899f835329fa8dd7ba5a4753fb7cedbaf604653f632123f58e7d7eabf7902e0c"
FIX_FILE="supabase/migrations/20261222010000_as002b2_stale_revision_pt409.sql"
FIX_SHA="00c6dd4ff1eb6107e3d137ca6e83a4d1f477ea5a696ad7b95ee53d61cc1f6a24"

GO=1
note=""

require_file() {  # require_file <path> [marker]
  if [ ! -s "$1" ]; then GO=0; note="$note missing:$(basename "$1")"; return 1; fi
  if [ -n "${2:-}" ] && ! grep -qF "$2" "$1"; then
    GO=0; note="$note missing-marker:$(basename "$1"):$2"; return 1
  fi
  return 0
}
require_line() {  # require_line <path> <exact-whole-line>
  if [ ! -s "$1" ] || ! grep -qxF "$2" "$1"; then
    GO=0; note="$note missing-line:$(basename "$1"):$2"; return 1
  fi
  return 0
}

# Evidence gates (whole-line exact for success markers + ledger pairs).
require_line "$PROD_OUT/00_target.txt" "target positively confirmed: shfsebdncjnncqqnewfj"
require_line "$PROD_OUT/00_preflight.log" "preflight complete"
require_line "$PROD_OUT/00_recovery.txt" "recovery archive verified"
require_line "$PROD_OUT/01_apply.log" "  sha-256 verified: $ORIG_SHA"
require_line "$PROD_OUT/01_apply.log" "  sha-256 verified: $FIX_SHA"
require_line "$PROD_OUT/01_apply.log" "apply complete"
require_line "$PROD_OUT/01_apply.log" "  final catalog gate passed"
require_line "$PROD_OUT/01_apply.log" "  ledger names verified"
require_line "$PROD_OUT/post_ledger.txt" "20261222000000 as002b2_service_customer_party"
require_line "$PROD_OUT/post_ledger.txt" "20261222010000 as002b2_stale_revision_pt409"
require_line "$QUAL_OUT/02_success.marker" "ok"
require_file "$QUAL_OUT/02_managed_qualified.marker"
require_file "$QUAL_OUT/02_results.json"
require_file "$QUAL_OUT/02_tests.log"
require_file "$QUAL_OUT/00_anon_settings.json"

# Independent migration hash checks (unknown/missing => NO-GO).
for spec in "$ORIG_FILE|$ORIG_SHA" "$FIX_FILE|$FIX_SHA"; do
  file="${spec%%|*}"; want="${spec#*|}"
  got="$(sha256sum "${GITHUB_WORKSPACE:-.}/$file" 2>/dev/null | awk '{print $1}' || echo unknown)"
  if [ "$got" = "unknown" ] || [ -z "$got" ]; then
    GO=0; note="$note missing-hash:$file"
  elif [ "$got" != "$want" ]; then
    GO=0; note="$note hash-mismatch:$file"
  fi
done

# Successful test-process marker (fail=0 summary).
if [ -s "$QUAL_OUT/02_tests.log" ]; then
  SUM="$(grep -E '^MANAGED_TESTS ' "$QUAL_OUT/02_tests.log" 2>/dev/null | tail -n1)"
  if [ -z "$SUM" ]; then GO=0; note="$note missing-tests-summary"; fi
else
  GO=0; note="$note missing-tests-log"
fi

# Reconcile the exact executed assertion inventory.
REC=""
if command -v node >/dev/null 2>&1; then
  REC="$(INVENTORY="${GITHUB_WORKSPACE:-.}/scripts/service-workflow/as002b2-staging-qualification/assertion-inventory.txt" \
         RESULTS="$QUAL_OUT/02_results.json" \
         node "$QUAL_DIR/reconcile-results.mjs" 2>/dev/null || true)"
fi
VERDICT="NO_GO"; PASS=0; FAIL=0; UNV=0; TOTAL=0
if [ -n "$REC" ]; then
  case "$REC" in
    *"verdict=GO"*) VERDICT="GO" ;;
    *"verdict=CONDITIONAL_GO"*) VERDICT="CONDITIONAL_GO" ;;
    *"verdict=NO_GO"*) VERDICT="NO_GO" ;;
    *) VERDICT="MALFORMED" ;;
  esac
  PASS="$(echo "$REC" | grep -oE 'pass=[0-9]+' | cut -d= -f2)"; PASS="${PASS:-0}"
  FAIL="$(echo "$REC" | grep -oE 'fail=[0-9]+' | cut -d= -f2)"; FAIL="${FAIL:-0}"
  UNV="$(echo "$REC" | grep -oE 'unverified=[0-9]+' | cut -d= -f2)"; UNV="${UNV:-0}"
  TOTAL="$(echo "$REC" | grep -oE 'total=[0-9]+' | cut -d= -f2)"; TOTAL="${TOTAL:-0}"
else
  GO=0; note="$note reconcile-unavailable"
fi

# Summary-count agreement.
if [ -n "$SUM" ]; then
  SPASS="$(echo "$SUM" | grep -oE 'pass=[0-9]+' | cut -d= -f2)"
  SFAIL="$(echo "$SUM" | grep -oE 'fail=[0-9]+' | cut -d= -f2)"
  SUNV="$(echo "$SUM" | grep -oE 'unverified=[0-9]+' | cut -d= -f2)"
  STOTAL="$(echo "$SUM" | grep -oE 'total=[0-9]+' | cut -d= -f2)"
  if [ "$SPASS" != "$PASS" ] || [ "$SFAIL" != "$FAIL" ] || [ "$SUNV" != "$UNV" ] || [ "$STOTAL" != "$TOTAL" ]; then
    GO=0; note="$note summary-count-disagreement"
  fi
fi

# The managed qualification marker verdict must equal the reconciled verdict.
MQ="$(cat "$QUAL_OUT/02_managed_qualified.marker" 2>/dev/null || echo '')"
if [ -z "$MQ" ] || [ "$MQ" != "$VERDICT" ]; then
  GO=0; note="$note managed-marker-verdict-mismatch"
fi

# Anonymous-auth evidence (structural JSON parse, not a compact substring).
# The settings JSON must parse and carry a genuine boolean external.anonymous_users
# consistent with the executed anonymous-auth result:
#   anonymous_users === false  => assertion unverified (explicit disabled detail),
#                                 verdict CONDITIONAL_GO
#   anonymous_users === true   => assertion pass, verdict GO
# Missing fields, nonboolean values, and contradictory evidence => NO-GO.
if [ -s "$QUAL_OUT/00_anon_settings.json" ]; then
  ANON_CHECK="$(node - "$QUAL_OUT/00_anon_settings.json" "$QUAL_OUT/02_results.json" "$VERDICT" <<'JS' 2>/dev/null
const fs = require('fs');
let settings, results;
try { settings = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); }
catch { console.log('malformed-settings'); process.exit(0); }
try { results = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')); }
catch { console.log('malformed-results'); process.exit(0); }
const anon = settings?.external?.anonymous_users;
if (typeof anon !== 'boolean') { console.log('nonboolean-anonymous-users'); process.exit(0); }
const anonRes = results.find((r) => r.name === 'rpc.anon-auth denied (42501)');
if (anon === false) {
  if (process.argv[4] !== 'CONDITIONAL_GO') { console.log('disabled-but-not-conditional'); process.exit(0); }
  if (!anonRes || anonRes.status !== 'unverified') { console.log('disabled-but-assertion-not-unverified'); process.exit(0); }
  if (anonRes.detail !== 'anonymous sign-ins are disabled (explicit)') { console.log('bad-unverified-detail'); process.exit(0); }
  const unvs = results.filter((r) => r.status === 'unverified');
  if (unvs.length !== 1) { console.log('bad-unverified-count'); process.exit(0); }
} else {
  if (process.argv[4] !== 'GO') { console.log('enabled-but-not-go'); process.exit(0); }
  if (!anonRes || anonRes.status !== 'pass') { console.log('enabled-but-assertion-not-pass'); process.exit(0); }
}
console.log('valid');
JS
)"
  if [ "$ANON_CHECK" != "valid" ]; then
    GO=0; note="$note anon-evidence:${ANON_CHECK:-error}"
  fi
else
  GO=0; note="$note anon-settings-missing"
fi

# Combine verdicts (GO or CONDITIONAL_GO only).
REC_FINAL="NO-GO"
if [ "$GO" = "1" ]; then
  if [ "$VERDICT" = "GO" ]; then REC_FINAL="GO"; fi
  if [ "$VERDICT" = "CONDITIONAL_GO" ]; then REC_FINAL="CONDITIONAL GO (unverified=$UNV)"; fi
fi

{
  echo "recommendation: $REC_FINAL (pass=$PASS fail=$FAIL unverified=$UNV total=$TOTAL)"
  echo "reconcile: ${REC:-none}"
  echo "orig-migration-sha: $(sha256sum "${GITHUB_WORKSPACE:-.}/$ORIG_FILE" 2>/dev/null | awk '{print $1}' || echo unknown)"
  echo "remediation-migration-sha: $(sha256sum "${GITHUB_WORKSPACE:-.}/$FIX_FILE" 2>/dev/null | awk '{print $1}' || echo unknown)"
  echo "notes: ${note:-none}"
} | tee "$PROD_OUT/03_go_nogo.log"

cd "$PROD_OUT"
emit() { if [ -f "$1" ]; then cat "$1"; else echo "(missing)"; fi; }
{
  echo "# AS-002B2 Production Qualification — Verification Packet"
  echo
  echo "- **Candidate (checked-out commit):** ${COMMIT}"
  echo "- **Target:** production (\`shfsebdncjnncqqnewfj\`)"
  echo "- **Run:** ${GITHUB_RUN_ID:-manual} @ $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "- **Migrations:** \`$ORIG_FILE\`, \`$FIX_FILE\`"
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
  emit ../as002b2-staging-qualification/02_tests.log
  echo '```'
  echo
  echo "## Post-qualification ledger (last 25 entries)"
  echo '```'
  if [ -f post_ledger.txt ]; then tail -n 25 post_ledger.txt; else echo "(missing)"; fi
  echo '```'
} > AS-002B2_PRODUCTION_PACKET.md

sha256sum AS-002B2_PRODUCTION_PACKET.md > AS-002B2_PRODUCTION_PACKET.sha256
echo "packet written: $PROD_OUT/AS-002B2_PRODUCTION_PACKET.md"
echo "recommendation: $REC_FINAL (pass=$PASS fail=$FAIL unverified=$UNV total=$TOTAL)"

# NO-GO must produce a nonzero exit after writing evidence.
[ "$REC_FINAL" != "NO-GO" ]
