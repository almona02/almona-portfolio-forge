#!/usr/bin/env bash
# One credential-free/exact-replay concurrency contract. No connected database URL is accepted.
set -euo pipefail
: "${RC_LOCAL_PASSWORD:?disposable password required}"
: "${RC_NUMBERING_DIR:?output directory required}"
: "${RC_NUMBERING_EVIDENCE_DIR:?evidence directory required}"
case "$REPLAY_CONTAINER:$REPLAY_DB" in
  as001r-image-contract:rc_tail_contract|as001r-rc-replay:rc_replay) ;;
  *) echo 'Refusing a non-disposable numbering target' >&2; exit 1 ;;
esac
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$REPLAY_CONTAINER")" = none
localpw="$RC_LOCAL_PASSWORD"
local_psql() { docker exec -i --user root -e PGPASSWORD="$localpw" "$REPLAY_CONTAINER" psql -X -qAt -h 127.0.0.1 -U supabase_admin -d "$REPLAY_DB" -v ON_ERROR_STOP=1 "$@"; }
baseline="$(local_psql -c 'SELECT last_value FROM public.service_ticket_number_seq' </dev/null)"
[[ "$baseline" =~ ^[0-9]+$ ]]
dir="$RC_NUMBERING_DIR"
mkdir -p "$dir" "$RC_NUMBERING_EVIDENCE_DIR"
pids=()
for i in $(seq 1 16); do
  id="$(printf '40000000-0000-4000-8000-%012d' "$i")"
  (
    local_psql -v ticket_id="$id" <<'SQL'
BEGIN;
SET LOCAL statement_timeout='20s';
SET LOCAL request.jwt.claim.role='service_role';
SET LOCAL request.jwt.claims='{"role":"service_role"}';
DO $pause$ BEGIN PERFORM pg_sleep(0.5); END $pause$;
INSERT INTO public.service_tickets(id,user_id,title,type,priority,status) VALUES
  (:'ticket_id'::uuid,'00000000-0000-4000-8000-000000000001','RC concurrent numbering','technical','medium','open')
RETURNING ticket_number;
DO $hold$ BEGIN PERFORM pg_sleep(0.25); END $hold$;
COMMIT;
SQL
  ) > "$dir/$i.out" 2> "$dir/$i.err" &
  pids+=("$!")
done
failed=0
for i in "${!pids[@]}"; do
  if ! wait "${pids[$i]}"; then
    printf 'Concurrent session %s failed\n' "$((i+1))"
    cat "$dir/$((i+1)).err"
    failed=1
  fi
done
test "$failed" = 0
python3 - "$baseline" "$dir" <<'PY'
import pathlib,re,sys
baseline=int(sys.argv[1]); d=pathlib.Path(sys.argv[2])
values=[(d/f'{i}.out').read_text().strip() for i in range(1,17)]
assert all(re.fullmatch(r'TKT-[0-9]{4}-[0-9]{6,}',v) for v in values), values
suffixes=sorted(int(v.rsplit('-',1)[1]) for v in values)
assert suffixes==list(range(baseline+1,baseline+17)), suffixes
assert len(set(values))==16
print('CONCURRENT_NUMBERING pass=16 fail=0 consecutive=true full_width=true')
PY
local_psql -c "SELECT count(*)=16 AND count(DISTINCT ticket_number)=16 FROM public.service_tickets WHERE id::text LIKE '40000000-0000-4000-8000-%'" </dev/null | grep -qx t
printf 'CONCURRENT_NUMBERING pass=16 fail=0 consecutive=true full_width=true\n' | tee "$RC_NUMBERING_EVIDENCE_DIR/concurrent_numbering.log"

