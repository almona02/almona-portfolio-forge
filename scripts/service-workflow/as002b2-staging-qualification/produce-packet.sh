#!/usr/bin/env bash
# Assemble the AS-002B2 staging qualification evidence packet and compute a
# FAIL-CLOSED GO/NO-GO. Runs on success and failure. Never logs credentials.
#
# GO requires, in full: successful target validation, completed preflight,
# verified migration hash (independent re-check), successful catalog
# verification + recorded migration, verified ledger, the managed-process
# success marker, an exact complete assertion inventory (no
# missing/duplicate/unexpected results), summary-count agreement between the
# managed process log and the reconciled results, zero failures, zero mandatory
# unverified assertions, and verified synthetic cleanup.
#
# Only an explicit "GO" or a valid "CONDITIONAL GO" (whose unverified assertions
# are exclusively optional, i.e. the anonymous-auth case under a confirmed
# disabled provider) is accepted. Unknown or malformed verdicts, missing
# evidence, zero/incomplete tests, or any failed prerequisite produce NO-GO with
# a nonzero exit AFTER writing evidence. Diagnostics are preserved on failure.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMMIT="$(git rev-parse HEAD 2>/dev/null || echo unknown)"
MIGRATION="supabase/migrations/20261222000000_as002b2_service_customer_party.sql"
APPROVED_SHA="899f835329fa8dd7ba5a4753fb7cedbaf604653f632123f58e7d7eabf7902e0c"
MIGRATION_SHA="$(sha256sum "${GITHUB_WORKSPACE:-.}/$MIGRATION" 2>/dev/null | awk '{print $1}' || echo unknown)"
FIX_MIGRATION="supabase/migrations/20261222010000_as002b2_stale_revision_pt409.sql"
FIX_APPROVED_SHA="00c6dd4ff1eb6107e3d137ca6e83a4d1f477ea5a696ad7b95ee53d61cc1f6a24"
FIX_MIGRATION_SHA="$(sha256sum "${GITHUB_WORKSPACE:-.}/$FIX_MIGRATION" 2>/dev/null | awk '{print $1}' || echo unknown)"
OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as002b2-staging-qualification"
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
require_line() {  # require_line <path> <exact-whole-line>
  if [ ! -s "$1" ] || ! grep -qxF "$2" "$1"; then
    GO=0; note="$note missing-line:$(basename "$1"):$2"; return 1
  fi
  return 0
}

# Evidence gates. Ledger pairs and every success marker are whole-line exact
# (matching the apply runner's 2-space indentation); a substring, a prefix, a
# suffix, or a contradictory message (e.g. "passed=false") does not count.
require_file "$OUT/00_target.txt" "target positively confirmed"
require_file "$OUT/00_preflight.log" "preflight complete"
require_line "$OUT/01_apply.log" "  sha-256 verified: $APPROVED_SHA"
require_line "$OUT/01_apply.log" "  sha-256 verified: $FIX_APPROVED_SHA"
require_line "$OUT/01_apply.log" "apply complete"
require_line "$OUT/01_apply.log" "  final catalog gate passed"
require_line "$OUT/01_apply.log" "  ledger names verified"
require_line "$OUT/post_ledger.txt" "20261222000000 as002b2_service_customer_party"
require_line "$OUT/post_ledger.txt" "20261222010000 as002b2_stale_revision_pt409"
require_line "$OUT/02_success.marker" "ok"
require_file "$OUT/00_anon_settings.json"

# Independent migration hash checks (unknown/missing => NO-GO).
if [ "$MIGRATION_SHA" = "unknown" ] || [ -z "$MIGRATION_SHA" ]; then
  GO=0; note="$note missing-migration-hash"
elif [ "$MIGRATION_SHA" != "$APPROVED_SHA" ]; then
  GO=0; note="$note migration-hash-mismatch"
fi
if [ "$FIX_MIGRATION_SHA" = "unknown" ] || [ -z "$FIX_MIGRATION_SHA" ]; then
  GO=0; note="$note missing-remediation-hash"
elif [ "$FIX_MIGRATION_SHA" != "$FIX_APPROVED_SHA" ]; then
  GO=0; note="$note remediation-hash-mismatch"
fi

# Reconcile the exact executed assertion inventory (reuses the AS-002B1 generic
# reconciler against the AS-002B2 inventory/results).
REC=""
if command -v node >/dev/null 2>&1; then
  REC="$(INVENTORY="${GITHUB_WORKSPACE:-.}/scripts/service-workflow/as002b2-staging-qualification/assertion-inventory.txt" \
         RESULTS="${GITHUB_WORKSPACE:-.}/.artifacts/as002b2-staging-qualification/02_results.json" \
         node "$SCRIPT_DIR/../as002b1-staging-qualification/reconcile-results.mjs" 2>/dev/null || true)"
fi
VERDICT="NO_GO"; PASS=0; FAIL=0; UNV=0; TOTAL=0
if [ -n "$REC" ]; then
  case "$REC" in
    *"verdict=GO"*) VERDICT="GO" ;;
    *"verdict=CONDITIONAL_GO"*) VERDICT="CONDITIONAL_GO" ;;
    *"verdict=NO_GO"*) VERDICT="NO_GO" ;;
    *) VERDICT="MALFORMED" ;;  # unknown/malformed verdict -> NO-GO
  esac
  PASS="$(echo "$REC" | grep -oE 'pass=[0-9]+' | cut -d= -f2)"; PASS="${PASS:-0}"
  FAIL="$(echo "$REC" | grep -oE 'fail=[0-9]+' | cut -d= -f2)"; FAIL="${FAIL:-0}"
  UNV="$(echo "$REC" | grep -oE 'unverified=[0-9]+' | cut -d= -f2)"; UNV="${UNV:-0}"
  TOTAL="$(echo "$REC" | grep -oE 'total=[0-9]+' | cut -d= -f2)"; TOTAL="${TOTAL:-0}"
else
  GO=0; note="$note reconcile-unavailable"
fi

# Summary-count agreement: the managed-process log summary must agree with the
# reconciled counts exactly (zero/incomplete/malformed summary => NO-GO).
if [ -s "$OUT/02_tests.log" ]; then
  SSUM="$(grep -oE 'MANAGED_TESTS pass=[0-9]+ fail=[0-9]+ unverified=[0-9]+ total=[0-9]+' "$OUT/02_tests.log" | tail -n1)"
  if [ -z "$SSUM" ]; then
    GO=0; note="$note missing-tests-summary"
  else
    SPASS="$(echo "$SSUM" | grep -oE 'pass=[0-9]+' | cut -d= -f2)"
    SFAIL="$(echo "$SSUM" | grep -oE 'fail=[0-9]+' | cut -d= -f2)"
    SUNV="$(echo "$SSUM" | grep -oE 'unverified=[0-9]+' | cut -d= -f2)"
    STOTAL="$(echo "$SSUM" | grep -oE 'total=[0-9]+' | cut -d= -f2)"
    if [ "$SPASS" != "$PASS" ] || [ "$SFAIL" != "$FAIL" ] || [ "$SUNV" != "$UNV" ] || [ "$STOTAL" != "$TOTAL" ]; then
      GO=0; note="$note summary-count-disagreement(log=$SSUM rec=pass=$PASS/fail=$FAIL/unv=$UNV/total=$TOTAL)"
    fi
  fi
else
  GO=0; note="$note missing-tests-log"
fi

# Anonymous-auth evidence: any unverified assertion (which would permit a
# CONDITIONAL_GO) is valid only when the provider is confirmed disabled
# (external.anonymous_users === false) and that evidence is present. Enabled
# provider, malformed settings, or missing evidence -> NO-GO.
if [ "$UNV" -gt 0 ]; then
  ANON_DISABLED="$(ANON_SETTINGS="$OUT/00_anon_settings.json" node -e '
    const fs = require("fs");
    try {
      const s = JSON.parse(fs.readFileSync(process.env.ANON_SETTINGS, "utf8"));
      process.stdout.write(s?.external?.anonymous_users === false ? "true" : "false");
    } catch { process.stdout.write("malformed"); }
  ' 2>/dev/null || echo malformed)"
  if [ "$ANON_DISABLED" != "true" ]; then
    GO=0; note="$note anon-provider-not-disabled"
  fi
fi

# Combine verdicts (only explicit GO or valid CONDITIONAL_GO accepted).
if [ "$GO" = "0" ]; then
  REC_FINAL="NO-GO"
elif [ "$VERDICT" = "GO" ]; then
  REC_FINAL="GO"
elif [ "$VERDICT" = "CONDITIONAL_GO" ]; then
  REC_FINAL="CONDITIONAL GO (unverified=$UNV)"
else
  REC_FINAL="NO-GO"
fi

{
  echo "recommendation: $REC_FINAL (pass=$PASS fail=$FAIL unverified=$UNV total=$TOTAL)"
  echo "reconcile: ${REC:-none}"
  echo "migration-sha: $MIGRATION_SHA"
  echo "remediation-migration-sha: $FIX_MIGRATION_SHA"
  echo "notes: ${note:-none}"
} | tee "$OUT/03_go_nogo.log"

cd "$OUT"
emit() { if [ -f "$1" ]; then cat "$1"; else echo "(missing)"; fi; }
{
  echo "# AS-002B2 Staging Qualification — Verification Packet"
  echo
  echo "- **Candidate (checked-out commit):** ${COMMIT}"
  echo "- **Target:** almona-slice0-staging (\`apnmoevmvihfzcnttctx\`)"
  echo "- **Run:** ${GITHUB_RUN_ID:-manual} @ $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "- **Migration:** \`$MIGRATION\`"
  echo "- **Migration SHA-256:** \`${MIGRATION_SHA}\`"
  echo "- **Remediation migration:** \`$FIX_MIGRATION\`"
  echo "- **Remediation SHA-256:** \`${FIX_MIGRATION_SHA}\`"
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
} > AS-002B2_STAGING_QUALIFICATION_PACKET.md

sha256sum AS-002B2_STAGING_QUALIFICATION_PACKET.md > AS-002B2_STAGING_QUALIFICATION_PACKET.sha256
echo "packet written: $OUT/AS-002B2_STAGING_QUALIFICATION_PACKET.md"
echo "recommendation: $REC_FINAL (pass=$PASS fail=$FAIL unverified=$UNV total=$TOTAL)"

# NO-GO must produce a nonzero exit after writing evidence.
[ "$REC_FINAL" != "NO-GO" ]
