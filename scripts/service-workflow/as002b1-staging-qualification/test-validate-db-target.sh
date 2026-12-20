#!/usr/bin/env bash
# Test matrix for validate-db-target.sh (positive + negative cases).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VALIDATE="$HERE/validate-db-target.sh"
PASS=0; FAIL=0

run() {  # run <case-name> <expected(ok|fail)> <db-url>
  local name="$1" expect="$2" url="$3"
  local out rc
  set +e
  out="$(STAGING_DB_URL="$url" STAGING_PROJECT_REF="apnmoevmvihfzcnttctx" PROD_PROJECT_REF="shfsebdncjnncqqnewfj" bash "$VALIDATE" 2>&1)"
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

run_lb() {  # run_lb <case-name> <expected(ok|fail)> <db-url>  (loopback/test mode)
  local name="$1" expect="$2" url="$3"
  local out rc
  set +e
  out="$(SKIP_DB_TARGET_VALIDATION=1 STAGING_DB_URL="$url" STAGING_PROJECT_REF="apnmoevmvihfzcnttctx" PROD_PROJECT_REF="shfsebdncjnncqqnewfj" bash "$VALIDATE" 2>&1)"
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

# Positive: exact direct staging hostname (with allowed sslmode param).
run "direct-staging" "ok" "postgresql://postgres:pass@db.apnmoevmvihfzcnttctx.supabase.co:5432/postgres"
# Positive: allowed sslmode query parameter is accepted.
run "direct-staging-sslmode" "ok" "postgresql://postgres:pass@db.apnmoevmvihfzcnttctx.supabase.co:5432/postgres?sslmode=require"
# Positive: legitimate pooler with ref in username.
run "pooler-staging" "ok" "postgresql://postgres.apnmoevmvihfzcnttctx:pass@aws-0-us-east-1.pooler.supabase.com:6543/postgres"
# Negative: production reference in direct host.
run "direct-production" "fail" "postgresql://postgres:pass@db.shfsebdncjnncqqnewfj.supabase.co:5432/postgres"
# Negative: production reference in pooler username.
run "pooler-production" "fail" "postgresql://postgres.shfsebdncjnncqqnewfj:pass@aws-0-us-east-1.pooler.supabase.com:6543/postgres"
# Negative: suffix-spoofed hostname.
run "suffix-spoof" "fail" "postgresql://postgres:pass@db.apnmoevmvihfzcnttctx.supabase.co.evil.com:5432/postgres"
# Negative: multiple hosts.
run "multiple-hosts" "fail" "postgresql://postgres:pass@db.apnmoevmvihfzcnttctx.supabase.co,db.evil.com:5432/postgres"
# Negative: multiple hosts following an explicit port.
run "multiple-hosts-after-port" "fail" "postgresql://postgres:pass@db.apnmoevmvihfzcnttctx.supabase.co:5432,db.evil.com/postgres"
# Negative: host override query param.
run "host-override" "fail" "postgresql://postgres:pass@db.apnmoevmvihfzcnttctx.supabase.co:5432/postgres?host=db.evil.com"
# Negative: URL-encoded host query parameter.
run "encoded-host-param" "fail" "postgresql://postgres:pass@db.apnmoevmvihfzcnttctx.supabase.co:5432/postgres?%68ost=db.evil.com"
# Negative: hostaddr override query param.
run "hostaddr-override" "fail" "postgresql://postgres:pass@db.apnmoevmvihfzcnttctx.supabase.co:5432/postgres?hostaddr=1.2.3.4"
# Negative: options override.
run "options-override" "fail" "postgresql://postgres:pass@db.apnmoevmvihfzcnttctx.supabase.co:5432/postgres?options=-c%20search_path=evil"
# Negative: URL-encoded options query parameter.
run "encoded-options-param" "fail" "postgresql://postgres:pass@db.apnmoevmvihfzcnttctx.supabase.co:5432/postgres?options%3D-c%20search_path%3Devil"
# Negative: malformed (no @).
run "malformed-no-at" "fail" "postgresql://db.apnmoevmvihfzcnttctx.supabase.co:5432/postgres"
# Negative: wrong .supabase.co subdomain (not db.).
run "wrong-subdomain" "fail" "postgresql://postgres:pass@evil.supabase.co:5432/postgres"
# Negative: unrecognized host.
run "unrecognized-host" "fail" "postgresql://postgres:pass@example.com:5432/postgres"

# --- Loopback/test-mode bypass (SKIP_DB_TARGET_VALIDATION=1) ---
# Positive: exact disposable loopback.
run_lb "loopback-127" "ok" "postgresql://postgres@127.0.0.1:55448/as002b1_recon"
# Positive: localhost loopback.
run_lb "loopback-localhost" "ok" "postgresql://postgres@localhost:5432/postgres"
# Negative: staging URL in loopback mode.
run_lb "loopback-rejects-staging" "fail" "postgresql://postgres:pass@db.apnmoevmvihfzcnttctx.supabase.co:5432/postgres"
# Negative: production URL in loopback mode.
run_lb "loopback-rejects-production" "fail" "postgresql://postgres:pass@db.shfsebdncjnncqqnewfj.supabase.co:5432/postgres"
# Negative: loopback with query parameter.
run_lb "loopback-rejects-query" "fail" "postgresql://postgres@127.0.0.1:5432/postgres?sslmode=require"
# Negative: loopback with encoded override.
run_lb "loopback-rejects-encoded" "fail" "postgresql://postgres@127.0.0.1:5432/postgres?%68ost=evil"
# Negative: loopback with multiple hosts.
run_lb "loopback-rejects-multi-host" "fail" "postgresql://postgres@127.0.0.1:5432,evil.com/postgres"
# Negative: non-loopback host in loopback mode.
run_lb "loopback-rejects-non-loopback" "fail" "postgresql://postgres@10.0.0.1:5432/postgres"

echo "REG test validate-db-target: pass=$PASS fail=$FAIL"
[ "$FAIL" = "0" ]
