-- Preserve the production warranty RPC signature and its response row.
-- Staging may omit production warranties entirely. A half-installed contract fails.
BEGIN;

DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS signature, p.proname
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND (
      p.proname LIKE 'govern_ticket_%'
      OR p.proname IN ('link_ticket_machine', 'register_machine_identity',
                       'revoke_ticket_share', 'create_ticket_share',
                       'auto_assign_ticket', 'recalculate_sla_for_ticket',
                       'refresh_ticket_sla_daily_metrics')
    )
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', fn.signature);
    IF fn.proname IN ('auto_assign_ticket', 'recalculate_sla_for_ticket',
                      'refresh_ticket_sla_daily_metrics') THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', fn.signature);
    END IF;
  END LOOP;

  IF to_regclass('public.warranty_registrations') IS NULL
     AND to_regclass('public.warranty_plans') IS NULL THEN
    RETURN;
  END IF;
  IF to_regclass('public.warranty_registrations') IS NULL
     OR to_regclass('public.warranty_plans') IS NULL THEN
    RAISE EXCEPTION 'Incomplete warranty schema; restore the production contract before AS-001';
  END IF;

  EXECUTE $ddl$
    CREATE OR REPLACE FUNCTION public.confirm_warranty_sale(
      _warranty_id uuid, _serial text, _duration_override integer DEFAULT NULL
    ) RETURNS public.warranty_registrations
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
    AS $body$
    DECLARE
      actor uuid := admin_private.as001_actor();
      result public.warranty_registrations;
    BEGIN
      IF actor IS NULL
         OR coalesce(admin_private.caller_role(), '') NOT IN ('admin', 'sales_rep') THEN
        RAISE EXCEPTION 'Warranty sale confirmation requires sales or admin authority'
          USING ERRCODE = '42501';
      END IF;

      SELECT * INTO result FROM public.warranty_registrations
      WHERE id = _warranty_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Warranty not found'; END IF;

      -- A retry of the same confirmation returns the accepted sale without moving its dates.
      IF result.sale_confirmed THEN
        IF result.machine_serial_number IS DISTINCT FROM _serial
           OR (_duration_override IS NOT NULL AND result.duration_months IS DISTINCT FROM _duration_override) THEN
          RAISE EXCEPTION 'Confirmed warranty requires a separate correction';
        END IF;
        RETURN result;
      END IF;

      UPDATE public.warranty_registrations wr SET
        machine_serial_number = _serial,
        sale_confirmed = true,
        sale_confirmed_at = now(),
        sale_confirmed_by = actor,
        warranty_start_date = current_date,
        duration_months = coalesce(_duration_override, wr.duration_months,
          (SELECT default_duration_months FROM public.warranty_plans WHERE id = wr.plan_id), 12),
        status = 'active'
      WHERE wr.id = _warranty_id
      RETURNING * INTO result;
      RETURN result;
    END;
    $body$
  $ddl$;
  REVOKE EXECUTE ON FUNCTION public.confirm_warranty_sale(uuid, text, integer) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.confirm_warranty_sale(uuid, text, integer) TO authenticated;
END;
$$;

COMMIT;
