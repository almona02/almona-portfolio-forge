-- Requires the reviewed service RC migrations through 20261121230000.
BEGIN;

CREATE FUNCTION admin_private.as001_actor()
RETURNS uuid LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$
  SELECT CASE WHEN auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'true'
    THEN auth.uid() END;
$$;
REVOKE ALL ON FUNCTION admin_private.as001_actor() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_private.as001_actor() TO authenticated;

CREATE FUNCTION admin_private.as001_is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT admin_private.as001_actor() IS NOT NULL
     AND admin_private.caller_role() = 'admin';
$$;
REVOKE ALL ON FUNCTION admin_private.as001_is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_private.as001_is_admin() TO authenticated;

-- Restrictive predicates intersect with historical permissive policies.
CREATE POLICY as001_ticket_read_boundary ON public.service_tickets
AS RESTRICTIVE FOR SELECT TO authenticated USING (
  admin_private.as001_actor() IS NOT NULL
  AND admin_private.can_read_ticket_workflow(id)
);
CREATE POLICY as001_ticket_intake_boundary ON public.service_tickets
AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (
  admin_private.as001_actor() IS NOT NULL
  AND (user_id = admin_private.as001_actor()
       OR admin_private.caller_role() IN ('admin', 'support'))
  AND status::text = 'open'
  AND assigned_to IS NULL AND assigned_by IS NULL AND assigned_at IS NULL
  AND NOT coalesce(escalated, false) AND escalated_at IS NULL
  AND resolved_at IS NULL AND closed_at IS NULL AND resolution_summary IS NULL
);
REVOKE DELETE, TRUNCATE ON public.service_tickets FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.service_tickets, public.ticket_messages FROM PUBLIC, anon;

-- Existing RPCs own service transitions. Preserve the explicit legacy feedback action.
REVOKE UPDATE ON public.service_tickets FROM PUBLIC, anon, authenticated;
-- Table-level revocation does not remove independently granted column privileges.
DO $$
DECLARE
  columns text;
BEGIN
  SELECT string_agg(quote_ident(attname), ', ') INTO columns
  FROM pg_attribute
  WHERE attrelid = 'public.service_tickets'::regclass
    AND attnum > 0 AND NOT attisdropped;
  EXECUTE format('REVOKE UPDATE (%s) ON public.service_tickets FROM PUBLIC, anon, authenticated', columns);
END;
$$;
GRANT UPDATE (customer_satisfaction_rating, customer_feedback) ON public.service_tickets TO authenticated;
CREATE POLICY as001_ticket_feedback_boundary ON public.service_tickets
AS RESTRICTIVE FOR UPDATE TO authenticated
USING (user_id = admin_private.as001_actor() AND status::text IN ('resolved', 'closed'))
WITH CHECK (user_id = admin_private.as001_actor() AND status::text IN ('resolved', 'closed'));

CREATE POLICY as001_message_read_boundary ON public.ticket_messages
AS RESTRICTIVE FOR SELECT TO authenticated USING (
  admin_private.as001_actor() IS NOT NULL
  AND admin_private.can_read_ticket_workflow(ticket_id)
  AND (
    (NOT coalesce(is_internal_note, false) AND message_type IS DISTINCT FROM 'internal_note')
    OR public.st_assigned_or_staff(ticket_id)
  )
);
CREATE POLICY as001_message_write_boundary ON public.ticket_messages
AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (
  author_id = admin_private.as001_actor()
  AND admin_private.can_read_ticket_workflow(ticket_id)
  AND (
    (NOT coalesce(is_internal_note, false) AND message_type IS DISTINCT FROM 'internal_note')
    OR public.st_assigned_or_staff(ticket_id)
  )
);
REVOKE UPDATE, DELETE, TRUNCATE ON public.ticket_messages FROM PUBLIC, anon, authenticated;

-- Shield remains isolated from service authorization. Existing records are retained.
DROP POLICY IF EXISTS shield_approvals_all_anon ON public.shield_approvals;
REVOKE ALL ON public.shield_approvals FROM PUBLIC, anon, authenticated;
CREATE POLICY as001_shield_read_boundary ON public.shield_approvals
AS RESTRICTIVE FOR SELECT TO authenticated USING (admin_private.as001_is_admin());
CREATE POLICY as001_shield_admin_read ON public.shield_approvals
FOR SELECT TO authenticated USING (admin_private.as001_is_admin());
GRANT SELECT ON public.shield_approvals TO authenticated;

-- The legacy SLA aggregate projection is optional on staging.
DO $$
BEGIN
  IF to_regclass('public.ticket_sla_daily_metrics') IS NOT NULL THEN
    DROP POLICY IF EXISTS as001_sla_staff_read ON public.ticket_sla_daily_metrics;
    REVOKE SELECT ON public.ticket_sla_daily_metrics FROM PUBLIC, anon;
    CREATE POLICY as001_sla_role_boundary ON public.ticket_sla_daily_metrics
      AS RESTRICTIVE FOR SELECT TO authenticated
      USING (admin_private.as001_actor() IS NOT NULL
             AND admin_private.caller_role() IN ('admin', 'support'));
    CREATE POLICY as001_sla_staff_read ON public.ticket_sla_daily_metrics
      FOR SELECT TO authenticated
      USING (admin_private.as001_actor() IS NOT NULL
             AND admin_private.caller_role() IN ('admin', 'support'));
  END IF;
END;
$$;

COMMIT;
