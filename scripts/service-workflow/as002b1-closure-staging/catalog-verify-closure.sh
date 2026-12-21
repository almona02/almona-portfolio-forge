#!/usr/bin/env bash
# Shared catalog verification for the AS-002B1 closure migrations
# (20261221010000_as002b1_enforce_canonical_intake and
#  20261221020000_as002b1_closure_privilege_remediation).
# Sourced by apply-closure-migrations.sh and the local tests.
#
# Verification is CATALOG-ONLY: it never invokes the SECURITY DEFINER helpers,
# never requires admin_private schema USAGE (the accepted scheduler schema-USAGE
# limitation is preserved), never enables the connected scheduler and never
# triggers scheduled work. Real full-chain scheduler execution stays covered by
# Muse-Spark's disposable verification.
#
# Each query must print exactly 't'. Reads STAGING_DB_URL from the environment.
set -euo pipefail

# The seven private scheduler helpers reconciled by 20261221020000 (exact
# composite-type signature for generate_one_coverage_occurrence).
HELPER_SIGS=(
  "admin_private.create_coverage_preventive_ticket(uuid,uuid,text,uuid,text,uuid,integer,date)"
  "admin_private.generate_one_coverage_occurrence(public.service_machine_coverages,integer,date,uuid,text)"
  "admin_private.coverage_scheduler_generate_slice(date,uuid,integer,uuid,integer)"
  "admin_private.coverage_scheduler_assert_operator()"
  "admin_private.coverage_scheduler_lock_keys()"
  "admin_private.coverage_scheduler_resolve_continuation(text,uuid,integer)"
  "admin_private.coverage_scheduler_last_continuation()"
)

# Roles to confirm have NO direct EXECUTE on each private helper.
DENIED_ROLES=(anon authenticated service_role)

# The authorized scheduler entry point (preserved, service_role-only).
SCHEDULER_ENTRY="admin_private.coverage_scheduler_clock_wake(date)"

run_group() {  # run_group <label> <array-name> <logfile>
  local label="$1" arr="$2" logfile="${3:-/dev/null}"
  local -n entries="$arr"
  local all_ok=1 name query val
  for entry in "${entries[@]}"; do
    IFS='|' read -r name query <<< "$entry"
    if ! val="$(psql "$STAGING_DB_URL" -Atc "$query" 2>>"$logfile")"; then
      echo "  QUERY-ERROR: $name" | tee -a "$logfile" >/dev/null
      all_ok=0; continue
    fi
    if [ "$val" = "t" ]; then
      echo "  ok: $name" | tee -a "$logfile" >/dev/null
    else
      echo "  MISSING: $name (got '$val')" | tee -a "$logfile" >/dev/null
      all_ok=0
    fi
  done
  [ "$all_ok" = "1" ]
}

# Build the closure catalog verification array. Each entry is "label|query".
VERIFY_CLOSURE=(
  "service_tickets INSERT revoked from authenticated|SELECT NOT has_table_privilege('authenticated', 'public.service_tickets', 'INSERT')"
  "service_tickets INSERT revoked from anon|SELECT NOT has_table_privilege('anon', 'public.service_tickets', 'INSERT')"
  "service_tickets INSERT revoked from service_role|SELECT NOT has_table_privilege('service_role', 'public.service_tickets', 'INSERT')"
  "service_tickets column INSERT revoked from authenticated|SELECT NOT has_any_column_privilege('authenticated', 'public.service_tickets', 'INSERT')"
  "service_tickets column INSERT revoked from anon|SELECT NOT has_any_column_privilege('anon', 'public.service_tickets', 'INSERT')"
  "service_tickets column INSERT revoked from service_role|SELECT NOT has_any_column_privilege('service_role', 'public.service_tickets', 'INSERT')"
  "service_tickets SELECT preserved for authenticated|SELECT has_table_privilege('authenticated', 'public.service_tickets', 'SELECT')"
  "customer_feedback column UPDATE preserved|SELECT has_column_privilege('authenticated', 'public.service_tickets', 'customer_feedback', 'UPDATE')"
  "status column UPDATE revoked|SELECT NOT has_column_privilege('authenticated', 'public.service_tickets', 'status', 'UPDATE')"
  "canonical create_service_ticket present|SELECT to_regprocedure('public.create_service_ticket(text,text,text,text,text,text,text,text,text,uuid,text,text,text,jsonb,uuid,uuid,uuid,text,uuid,text)') IS NOT NULL"
  "authorized scheduler entry present|SELECT to_regprocedure('admin_private.coverage_scheduler_clock_wake(date)') IS NOT NULL"
  "authorized scheduler entry service_role EXECUTE preserved|SELECT has_function_privilege('service_role', 'admin_private.coverage_scheduler_clock_wake(date)'::regprocedure, 'EXECUTE')"
  "authorized scheduler entry not authenticated|SELECT NOT has_function_privilege('authenticated', 'admin_private.coverage_scheduler_clock_wake(date)'::regprocedure, 'EXECUTE')"
)

# Append per-helper existence + denied-EXECUTE entries.
for sig in "${HELPER_SIGS[@]}"; do
  short="${sig#admin_private.}"
  VERIFY_CLOSURE+=("helper present: $short|SELECT to_regprocedure('$sig') IS NOT NULL")
  for role in "${DENIED_ROLES[@]}"; do
    VERIFY_CLOSURE+=("helper no $role EXECUTE: $short|SELECT NOT has_function_privilege('$role', '$sig'::regprocedure, 'EXECUTE')")
  done
  # PUBLIC (grantee 0) must be absent via the effective ACL (default + explicit).
  VERIFY_CLOSURE+=("helper no PUBLIC EXECUTE: $short|SELECT NOT EXISTS (SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl WHERE p.oid = '$sig'::regprocedure AND acl.privilege_type = 'EXECUTE' AND acl.grantee = 0)")
done

verify_closure() { run_group closure VERIFY_CLOSURE "$1"; }
