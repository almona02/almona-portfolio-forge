-- AS-002B1 closure (R2): reconcile direct INSERT + private scheduler-helper EXECUTE.
-- Forward-only. No connected apply is performed by this work order.
--
-- Rationale
-- ---------
-- 1) service_role direct INSERT on public.service_tickets is no longer required:
--    - the backend now creates tickets through the user-scoped canonical
--      public.create_service_ticket RPC (SECURITY DEFINER), and
--    - the scheduled coverage writer (admin_private.create_coverage_preventive_ticket)
--      runs SECURITY DEFINER as its owner, not as service_role.
--    Revoking INSERT closes the last direct-INSERT bypass while leaving
--    service_role SELECT/UPDATE and all SECURITY DEFINER writers intact.
--
-- 2) admin_private.create_coverage_preventive_ticket is a SECURITY DEFINER writer
--    that Postgres granted EXECUTE to PUBLIC by default. Combined with the slice0
--    `GRANT USAGE ON SCHEMA admin_private TO authenticated`, this exposed a direct
--    ticket-creation bypass to anon/authenticated. Revoke EXECUTE from
--    PUBLIC/anon/authenticated; it remains reachable only through the SECURITY
--    DEFINER scheduler chain (coverage_scheduler_clock_wake is already
--    service_role-only via 20261121220000).
--
-- 3) The same default-PUBLIC-EXECUTE exposure applies to the private scheduler
--    helpers. R2 adds admin_private.generate_one_coverage_occurrence (composite
--    first argument), which is SECURITY DEFINER, accepts a caller-supplied
--    p_actor_role, and is invoked by the governed generator. Its default PUBLIC
--    EXECUTE let an unauthorized direct caller invoke it and spoof
--    actor_role='admin'. Revoke EXECUTE from PUBLIC, anon, authenticated and
--    service_role (covering inherited PUBLIC privileges and any explicit grant).
--
-- The authorized scheduler entry point (admin_private.coverage_scheduler_clock_wake)
-- is NOT changed and stays service_role-only. Nested SECURITY DEFINER execution
-- is unaffected: SECURITY DEFINER functions run as their owner, so the governed
-- scheduler chain still reaches these helpers.
--
-- Function revokes are guarded with to_regprocedure so the migration is
-- idempotent and replay-safe regardless of which scheduler helpers are present.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Item 2: close the service_role direct-INSERT bypass on tickets.
REVOKE INSERT ON TABLE public.service_tickets FROM service_role;

-- Item 4: remove direct EXECUTE from the private scheduler helpers.
DO $$
DECLARE
  sig text;
BEGIN
  FOREACH sig IN ARRAY ARRAY[
    'admin_private.create_coverage_preventive_ticket(uuid,uuid,text,uuid,text,uuid,integer,date)',
    'admin_private.generate_one_coverage_occurrence(public.service_machine_coverages, integer, date, uuid, text)',
    'admin_private.coverage_scheduler_generate_slice(date,uuid,integer,uuid,integer)',
    'admin_private.coverage_scheduler_assert_operator()',
    'admin_private.coverage_scheduler_lock_keys()',
    'admin_private.coverage_scheduler_resolve_continuation(text,uuid,integer)',
    'admin_private.coverage_scheduler_last_continuation()'
  ]
  LOOP
    IF to_regprocedure(sig) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', sig);
    END IF;
  END LOOP;
END $$;

COMMIT;
