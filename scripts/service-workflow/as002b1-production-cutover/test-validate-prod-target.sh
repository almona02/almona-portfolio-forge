#!/usr/bin/env bash
# Test matrix for validate-prod-target.sh (production target guard).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VALIDATE="$HERE/validate-prod-target.sh"
PASS=0; FAIL=0

run() {
  local name="$1" expect="$2" url="$3" out rc
  set +e
  out="$(PROD_DB_URL="$url" PROD_PROJECT_REF="shfsebdncjnncqqnewfj" STAGING_PROJECT_REF="apnmoevmvihfzcnttctx" bash "$VALIDATE" 2>&1)"
  rc=$?
  set -e
  if [ "$expect" = "ok" ] && [ $rc -eq 0 ]; then
    echo "PASS $name ($out)"; PASS=$((PASS+1))
  elif [ "$expect" = "fail" ] && [ $rc -ne 0 ]; then
    echo "PASS $name (rejected)"; PASS=$((PASS+1))
  else
    echo "FAIL $name (rc=$rc expect=$expect: $out)"; FAIL=$((FAIL+1))
  fi
}

run "prod-direct" "ok" "postgresql://postgres:pass@db.shfsebdncjnncqqnewfj.supabase.co:5432/postgres"
run "prod-pooler" "ok" "postgresql://postgres.shfsebdncjnncqqnewfj:pass@aws-0-us-east-1.pooler.supabase.com:6543/postgres"
run "staging-direct" "fail" "postgresql://postgres:pass@db.apnmoevmvihfzcnttctx.supabase.co:5432/postgres"
run "staging-pooler" "fail" "postgresql://postgres.apnmoevmvihfzcnttctx:pass@aws-0-us-east-1.pooler.supabase.com:6543/postgres"
run "suffix-spoof" "fail" "postgresql://postgres:pass@db.shfsebdncjnncqqnewfj.supabase.co.evil.com:5432/postgres"
run "multi-host" "fail" "postgresql://postgres:pass@db.shfsebdncjnncqqnewfj.supabase.co:5432,evil.com/postgres"
run "host-override" "fail" "postgresql://postgres:pass@db.shfsebdncjnncqqnewfj.supabase.co:5432/postgres?host=evil.com"
run "encoded-override" "fail" "postgresql://postgres:pass@db.shfsebdncjnncqqnewfj.supabase.co:5432/postgres?%68ost=evil.com"

echo "REG test validate-prod-target: pass=$PASS fail=$FAIL"
[ "$FAIL" = "0" ]
