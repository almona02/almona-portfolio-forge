#!/usr/bin/env bash
# Assemble the Muse Spark verification packet. Identifies the ACTUAL checked-out
# commit (git rev-parse HEAD), not the PR merge SHA. Runs on success and failure.
set -euo pipefail

COMMIT="$(git rev-parse HEAD 2>/dev/null || echo unknown)"
OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as001r-staging-rehearsal"
mkdir -p "$OUT"
cd "$OUT"

emit() { if [ -f "$1" ]; then cat "$1"; else echo "(missing)"; fi; }

{
  echo "# AS-001R Staging Rehearsal — Muse Spark Verification Packet"
  echo
  echo "- **Candidate (checked-out commit):** ${COMMIT}"
  echo "- **Target:** almona02-staging (\`apnmoevmvihfzcnttctx\`)"
  echo "- **Run:** ${GITHUB_RUN_ID:-manual} @ $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "- **Source:** feat/as001r-cutover-qualification"
  echo
  echo "## Migration apply (verify-before-mark)"
  echo '```'
  emit 01_apply.log
  echo '```'
  echo
  echo "## Managed Auth/PostgREST/Storage + field-visibility tests"
  echo '```'
  emit 02_tests.log
  echo '```'
  echo
  echo "## Pre-rehearsal ledger (last 20 entries)"
  echo '```'
  if [ -f pre_ledger.txt ]; then tail -n 20 pre_ledger.txt; else echo "(missing)"; fi
  echo '```'
  echo
  echo "## Pre-rehearsal RLS state"
  echo '```'
  emit pre_rls.txt
  echo '```'
  echo
  echo "## Pre-rehearsal storage buckets"
  echo '```'
  emit pre_buckets.txt
  echo '```'
} > AS-001R_STAGING_REHEARSAL_PACKET.md

sha256sum AS-001R_STAGING_REHEARSAL_PACKET.md > AS-001R_STAGING_REHEARSAL_PACKET.sha256
echo "packet written: $OUT/AS-001R_STAGING_REHEARSAL_PACKET.md"
