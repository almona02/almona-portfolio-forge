#!/usr/bin/env bash
# AS-001R staging rehearsal — assemble the Muse Spark verification packet.
set -euo pipefail

OUT="${GITHUB_WORKSPACE:-.}/.artifacts/as001r-staging-rehearsal"
cd "$OUT"

{
  echo "# AS-001R Staging Rehearsal — Muse Spark Verification Packet"
  echo
  echo "- **Candidate:** ${GITHUB_SHA:-local}"
  echo "- **Target:** almona02-staging (\`apnmoevmvihfzcnttctx\`)"
  echo "- **Run:** ${GITHUB_RUN_ID:-manual} @ $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "- **Source:** feat/as001r-cutover-qualification"
  echo
  echo "## Migration apply (verify-before-mark)"
  echo '```'
  cat 01_apply.log
  echo '```'
  echo
  echo "## Managed Auth/PostgREST/Storage + internal_notes tests"
  echo '```'
  cat 02_tests.log
  echo '```'
  echo
  echo "## Pre-rehearsal ledger (last 20 entries)"
  echo '```'
  tail -n 20 pre_ledger.txt
  echo '```'
  echo
  echo "## Pre-rehearsal RLS state"
  echo '```'
  cat pre_rls.txt
  echo '```'
  echo
  echo "## Pre-rehearsal storage buckets"
  echo '```'
  cat pre_buckets.txt
  echo '```'
} > AS-001R_STAGING_REHEARSAL_PACKET.md

sha256sum AS-001R_STAGING_REHEARSAL_PACKET.md > AS-001R_STAGING_REHEARSAL_PACKET.sha256
echo "packet written: $OUT/AS-001R_STAGING_REHEARSAL_PACKET.md"
