#!/usr/bin/env bash
# Two-session database concurrency test for the save-integrity expected-revision predicate.
# Run against a disposable database only:
#   SUPABASE_DB_URL="postgres://..." bash supabase/tests/fabricator_save_concurrency_test.sh
#
# Deliberately coordinates the sessions so the competing UPDATE provably waits on the
# winner's row lock (not a timing race):
#   1. Session 1 opens a transaction, UPDATEs the row (taking the row lock), then holds
#      it with pg_sleep(2) before COMMIT.
#   2. After 0.5s (session 1 is now guaranteed to hold the lock), Session 2 issues the
#      same UPDATE, which blocks on the row lock.
#   3. We verify Session 2 is blocked (wait_event_type = 'Lock') before Session 1 commits.
#   4. Session 1 commits (qc_revision 3→4); Session 2's UPDATE re-evaluates its WHERE and
#      matches zero rows.
set -euo pipefail

DB_URL="${SUPABASE_DB_URL:?set SUPABASE_DB_URL}"
OWNER='00000000-0000-0000-0000-000000000001'

portable_uuid() {
  if [[ -r /proc/sys/kernel/random/uuid ]]; then
    cat /proc/sys/kernel/random/uuid
    return
  fi
  if command -v uuidgen >/dev/null 2>&1; then
    uuidgen | tr '[:upper:]' '[:lower:]'
    return
  fi
  # PowerShell (Windows) / .NET
  if command -v powershell.exe >/dev/null 2>&1; then
    powershell.exe -NoProfile -Command '[guid]::NewGuid().ToString()' | tr -d '\r'
    return
  fi
  python -c 'import uuid; print(uuid.uuid4())'
}

PROJECT="$(portable_uuid)"
POS="$(portable_uuid)"
if [[ -z "$PROJECT" || -z "$POS" ]]; then
  echo "FAIL: could not generate fixture UUIDs"; exit 1
fi

LOG_DIR="${TMPDIR:-/tmp}/fabricator_save_concurrency_$$"
mkdir -p "$LOG_DIR"
LOG1="$LOG_DIR/saveconc_1.log"
LOG2="$LOG_DIR/saveconc_2.log"
cleanup() {
  rm -rf "$LOG_DIR" 2>/dev/null || true
  psql "$DB_URL" -v ON_ERROR_STOP=1 -q -c "DELETE FROM public.fabricator_positions_v2 WHERE id = '$POS';" >/dev/null 2>&1 || true
  psql "$DB_URL" -v ON_ERROR_STOP=1 -q -c "DELETE FROM public.fabricator_projects_v2 WHERE id = '$PROJECT';" >/dev/null 2>&1 || true
}
trap cleanup EXIT

psql "$DB_URL" -v ON_ERROR_STOP=1 -q <<SQL
INSERT INTO public.fabricator_projects_v2 (id, owner_user_id, project_code, project_name, client_name, system_pack_id)
  VALUES ('$PROJECT', '$OWNER', 'SAVECONC-$PROJECT', 'Concurrency', 'Client', 'rock60');
INSERT INTO public.fabricator_positions_v2 (id, project_id, owner_user_id, pos_number, type, overall_width_mm, overall_height_mm, qc_revision)
  VALUES ('$POS', '$PROJECT', '$OWNER', '1', 'window', 1200, 1400, 3);
SQL

UPDATE_WHERE="id = '$POS' AND owner_user_id = '$OWNER' AND project_id = '$PROJECT' AND qc_revision = 3"

# Session 1: takes the row lock, reports ROW_COUNT, holds for 2 seconds, then commits.
psql "$DB_URL" -v ON_ERROR_STOP=1 -tAqc "BEGIN; DO \$\$ DECLARE r int; BEGIN UPDATE public.fabricator_positions_v2 SET overall_width_mm = 1300 WHERE $UPDATE_WHERE; GET DIAGNOSTICS r = ROW_COUNT; RAISE NOTICE 'ROW_COUNT=%', r; IF r <> 1 THEN RAISE EXCEPTION 'session1 expected 1 row, got %', r; END IF; END \$\$; SELECT pg_sleep(2); COMMIT;" >"$LOG1" 2>&1 &
P1=$!

sleep 0.5

# Session 2: starts while Session 1 holds the lock; blocks, then matches zero rows.
psql "$DB_URL" -v ON_ERROR_STOP=1 -tAqc "DO \$\$ DECLARE r int; BEGIN UPDATE public.fabricator_positions_v2 SET overall_width_mm = 1400 WHERE $UPDATE_WHERE; GET DIAGNOSTICS r = ROW_COUNT; RAISE NOTICE 'ROW_COUNT=%', r; END \$\$;" >"$LOG2" 2>&1 &
P2=$!

# Verify Session 2 is actually blocked on Session 1's row lock before it can proceed.
sleep 0.3
BLOCKED="$(psql "$DB_URL" -v ON_ERROR_STOP=1 -tAc "SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query ILIKE '%fabricator_positions_v2%';")"
if [[ -z "$BLOCKED" || "$BLOCKED" -lt 1 ]]; then
  echo "FAIL: no session observed waiting on a row lock (BLOCKED=${BLOCKED:-empty}); overlap not proven"
  kill "$P1" "$P2" 2>/dev/null || true
  wait "$P1" 2>/dev/null || true
  wait "$P2" 2>/dev/null || true
  exit 1
fi

set +e
wait "$P1"; E1=$?
wait "$P2"; E2=$?
set -e

if [ "$E1" -ne 0 ] || [ "$E2" -ne 0 ]; then
  echo "FAIL: a session exited non-zero (E1=$E1 E2=$E2)"
  echo "--- session1 ---"; cat "$LOG1" || true
  echo "--- session2 ---"; cat "$LOG2" || true
  exit 1
fi

C1="$(grep -o 'ROW_COUNT=[0-9]*' "$LOG1" | head -1 | cut -d= -f2 || true)"
C2="$(grep -o 'ROW_COUNT=[0-9]*' "$LOG2" | head -1 | cut -d= -f2 || true)"
FINAL_REV="$(psql "$DB_URL" -v ON_ERROR_STOP=1 -tAc "SELECT qc_revision FROM public.fabricator_positions_v2 WHERE id = '$POS';" | tr -d '[:space:]')"
FINAL_W="$(psql "$DB_URL" -v ON_ERROR_STOP=1 -tAc "SELECT overall_width_mm FROM public.fabricator_positions_v2 WHERE id = '$POS';" | tr -d '[:space:]')"

# Exactly one session reports 1; the other 0. Final revision must be 4; winner width 1300.
if { [ "$C1" = "1" ] && [ "$C2" = "0" ]; } || { [ "$C1" = "0" ] && [ "$C2" = "1" ]; }; then
  if [ "$FINAL_REV" = "4" ] && [ "$FINAL_W" = "1300" ]; then
    echo "PASS: lock contention observed (BLOCKED=$BLOCKED); rows $C1/$C2; final qc_revision=$FINAL_REV width=$FINAL_W"
  else
    echo "FAIL: row-counts ok ($C1/$C2) but final qc_revision=$FINAL_REV width=$FINAL_W (expected 4/1300)"; exit 1
  fi
else
  echo "FAIL: expected exactly one of (1,0), got ($C1,$C2), final qc_revision=$FINAL_REV width=$FINAL_W"; exit 1
fi
