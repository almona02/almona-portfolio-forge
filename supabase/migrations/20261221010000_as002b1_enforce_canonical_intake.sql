-- AS-002B1 closure: enforce canonical ticket intake; eliminate legacy direct-INSERT bypasses.
-- Forward-only. Canonical intake (public.create_service_ticket) and scheduled coverage
-- generation (admin_private.create_coverage_preventive_ticket) are SECURITY DEFINER and
-- unaffected. SELECT/UPDATE remain for read and governed lifecycle paths.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Remove effective direct INSERT from the authenticated transport role.
REVOKE INSERT ON TABLE public.service_tickets FROM authenticated;

-- Drop the permissive direct-insert policy (owner-or-admin/support WITH CHECK).
DROP POLICY IF EXISTS service_tickets_insert_own ON public.service_tickets;

-- Defense-in-depth: ensure anonymous has no insert path.
REVOKE INSERT ON TABLE public.service_tickets FROM anon;

COMMIT;
