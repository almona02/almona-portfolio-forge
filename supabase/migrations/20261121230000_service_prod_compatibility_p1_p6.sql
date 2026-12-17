-- Production compatibility migration (P1-P6) for first-pilot cutover.
-- Preserves production enums (ticket_status, ticket_priority, ticket_type,
-- ticket_category, message_type, user_role, sector_type), required business
-- triggers (enforce_ticket_production_boundary_trigger, trg_set_digital_twin_code,
-- admin_audit_ticket_change), and non-target buckets/policies while closing
-- exact legacy policy/trigger/enum-assignment gaps identified on shfsebdncjnncqqnewfj.
-- Replay-safe on both enum-typed production and text-typed staging schemas.

BEGIN;

-- =============================================================================
-- P1 + P2: Drop exact legacy public.service_tickets policies & tighten grants
-- Preserves: service_tickets_select_own_or_staff, service_tickets_insert_own,
--            service_tickets_update_scoped (Package B / 20261112170000).
-- =============================================================================
DROP POLICY IF EXISTS service_ticket_select ON public.service_tickets;
DROP POLICY IF EXISTS service_tickets_select_own ON public.service_tickets;
DROP POLICY IF EXISTS "Staff can view all tickets" ON public.service_tickets;
DROP POLICY IF EXISTS "Staff can create tickets" ON public.service_tickets;
DROP POLICY IF EXISTS allow_service_ticket_insert_roles ON public.service_tickets;
DROP POLICY IF EXISTS "Users can create their own tickets" ON public.service_tickets;
DROP POLICY IF EXISTS "Staff can update tickets (FSM enforced by trigger)" ON public.service_tickets;
DROP POLICY IF EXISTS "Users can update own ticket contact fields only" ON public.service_tickets;
DROP POLICY IF EXISTS service_ticket_update_roles ON public.service_tickets;
DROP POLICY IF EXISTS service_ticket_delete_roles ON public.service_tickets;

REVOKE ALL ON TABLE public.service_tickets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.service_tickets TO authenticated;

-- Defense-in-depth: remove unused anon table privileges on related service tables.
REVOKE ALL ON TABLE public.ticket_messages FROM anon;
REVOKE ALL ON TABLE public.machines FROM anon;
REVOKE ALL ON TABLE public.profiles FROM anon;

-- =============================================================================
-- P3: Preserve production enums; cast text parameters/variables at write sites
-- in govern_ticket_transition, govern_ticket_assign, govern_ticket_set_priority,
-- and admin_private.create_coverage_preventive_ticket.
-- =============================================================================
DO $$
DECLARE
  v_status_type text;
  v_prio_type text;
  v_status_cast text;
  v_prio_cast text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod)
    INTO v_status_type
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname = 'service_tickets'
    AND a.attname = 'status'
    AND NOT a.attisdropped;

  SELECT format_type(a.atttypid, a.atttypmod)
    INTO v_prio_type
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname = 'service_tickets'
    AND a.attname = 'priority'
    AND NOT a.attisdropped;

  v_status_cast := CASE WHEN COALESCE(v_status_type, 'text') = 'text' THEN '' ELSE '::' || v_status_type END;
  v_prio_cast := CASE WHEN COALESCE(v_prio_type, 'text') = 'text' THEN '' ELSE '::' || v_prio_type END;

  -- 1) public.govern_ticket_transition(uuid, text, text, text, uuid)
  EXECUTE format($fn$
    CREATE OR REPLACE FUNCTION public.govern_ticket_transition(
      p_ticket_id uuid,
      p_to_status text,
      p_rationale text,
      p_resolution_summary text,
      p_actor_id uuid
    )
    RETURNS public.service_tickets
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, public, admin_private
    AS $body$
    DECLARE
      v_actor record;
      v_uid uuid;
      v_role text;
      v_ticket public.service_tickets;
      v_next public.service_tickets;
      v_summary text;
      v_idempotent boolean := false;
    BEGIN
      SELECT * INTO v_actor FROM admin_private.workflow_resolve_actor(p_actor_id);
      v_uid := v_actor.uid;
      v_role := v_actor.role;

      IF p_to_status IS NULL OR p_to_status = 'pending_approval' THEN
        RAISE EXCEPTION 'Status not permitted' USING ERRCODE = '22023';
      END IF;

      SELECT * INTO v_ticket FROM public.service_tickets WHERE id = p_ticket_id FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Ticket not found' USING ERRCODE = 'P0002';
      END IF;

      v_idempotent := (
        v_ticket.status::text = p_to_status
        AND p_to_status IN ('resolved', 'closed')
      );

      IF v_role IN ('admin', 'support') THEN
        NULL;
      ELSIF v_role = 'technician' THEN
        IF v_ticket.assigned_to IS DISTINCT FROM v_uid THEN
          RAISE EXCEPTION 'Technician may only transition assigned tickets' USING ERRCODE = '42501';
        END IF;
        IF v_idempotent THEN
          RAISE EXCEPTION 'Technician transition not permitted' USING ERRCODE = '42501';
        END IF;
        IF NOT (
          (v_ticket.status::text = 'assigned' AND p_to_status IN ('in_progress', 'awaiting_parts', 'cancelled'))
          OR (v_ticket.status::text = 'in_progress' AND p_to_status IN ('awaiting_parts', 'awaiting_customer', 'resolved'))
          OR (v_ticket.status::text = 'awaiting_parts' AND p_to_status IN ('in_progress', 'cancelled'))
          OR (v_ticket.status::text = 'awaiting_customer' AND p_to_status IN ('in_progress', 'resolved'))
        ) THEN
          RAISE EXCEPTION 'Technician transition not permitted' USING ERRCODE = '42501';
        END IF;
      ELSE
        RAISE EXCEPTION 'Not permitted' USING ERRCODE = '42501';
      END IF;

      IF v_idempotent THEN
        RETURN v_ticket;
      END IF;

      IF NOT public.is_valid_ticket_status_transition(v_ticket.status::text, p_to_status) THEN
        RAISE EXCEPTION 'Invalid ticket status transition: %% -> %%', v_ticket.status, p_to_status
          USING ERRCODE = 'check_violation';
      END IF;

      IF v_ticket.status::text = 'resolved' AND p_to_status = 'in_progress' THEN
        RAISE EXCEPTION 'resolved→in_progress is only allowed via required job creation'
          USING ERRCODE = 'check_violation';
      END IF;

      PERFORM admin_private.assert_ticket_workflow_allows_resolve_close(v_ticket, p_to_status);

      IF v_ticket.workflow_activated_at IS NOT NULL AND p_to_status IN ('resolved', 'closed') THEN
        v_summary := nullif(trim(COALESCE(p_resolution_summary, v_ticket.resolution_summary, '')), '');
        IF v_summary IS NULL THEN
          RAISE EXCEPTION 'Workflow prerequisites unsatisfied for %%:%%', p_to_status,
            E'\nresolution_summary_missing: Ticket resolution summary is required before resolve/close'
            USING ERRCODE = 'check_violation';
        END IF;
      END IF;

      UPDATE public.service_tickets t
      SET
        status = p_to_status%s,
        updated_at = now(),
        resolution_summary = CASE
          WHEN p_to_status IN ('resolved', 'closed') THEN COALESCE(p_resolution_summary, t.resolution_summary)
          ELSE t.resolution_summary
        END,
        resolved_at = CASE
          WHEN p_to_status = 'resolved' THEN COALESCE(t.resolved_at, now())
          WHEN p_to_status = 'in_progress' THEN NULL
          ELSE t.resolved_at
        END,
        closed_at = CASE
          WHEN p_to_status = 'closed' THEN COALESCE(t.closed_at, now())
          ELSE t.closed_at
        END,
        first_response_at = CASE
          WHEN t.first_response_at IS NULL AND t.status::text = 'open' AND p_to_status IN ('assigned', 'in_progress')
            THEN now()
          ELSE t.first_response_at
        END,
        assigned_to = CASE
          WHEN p_to_status = 'cancelled' AND t.status::text = 'assigned' AND v_role = 'technician'
            THEN NULL
          ELSE t.assigned_to
        END
      WHERE t.id = p_ticket_id
      RETURNING * INTO v_next;

      INSERT INTO public.ticket_governance_audit(ticket_id, actor_id, action, from_status, to_status, assigned_to, details)
      VALUES (
        p_ticket_id,
        v_uid,
        'status_transition',
        v_ticket.status::text,
        p_to_status,
        v_next.assigned_to,
        jsonb_build_object('rationale', p_rationale, 'role', v_role)
      );

      IF v_ticket.workflow_activated_at IS NOT NULL AND p_to_status IN ('resolved', 'closed') THEN
        PERFORM admin_private.workflow_audit(
          p_ticket_id, 'ticket', p_ticket_id, v_uid, v_role,
          'workflow_resolve_close', v_ticket.status::text, p_to_status, p_rationale,
          jsonb_build_object(
            'resolution_summary_present', true,
            'note', 'Closure does not clear safety restrictions or imply return-to-service'
          )
        );
      END IF;

      RETURN v_next;
    END;
    $body$;
  $fn$, v_status_cast);

  -- 2) public.govern_ticket_assign(uuid, uuid, text, uuid)
  EXECUTE format($fn$
    CREATE OR REPLACE FUNCTION public.govern_ticket_assign(
      p_ticket_id uuid,
      p_assignee_id uuid,
      p_rationale text,
      p_actor_id uuid
    )
    RETURNS public.service_tickets
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, public
    AS $body$
    DECLARE
      v_uid uuid := admin_private.caller_uid();
      v_role text;
      v_assignee_role text;
      v_ticket public.service_tickets%%ROWTYPE;
      v_next public.service_tickets%%ROWTYPE;
      v_to_status text;
    BEGIN
      IF v_uid IS NULL THEN
        IF NOT admin_private.is_service_role_request() THEN
          RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
        END IF;
        IF p_actor_id IS NULL THEN
          RAISE EXCEPTION 'Actor required for service-role governance' USING ERRCODE = '22023';
        END IF;
        v_uid := p_actor_id;
      ELSIF p_actor_id IS NOT NULL AND p_actor_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'Actor impersonation not permitted' USING ERRCODE = '42501';
      END IF;

      SELECT p.role::text INTO v_role FROM public.profiles p WHERE p.id = v_uid;
      IF v_role IS DISTINCT FROM 'admin' AND v_role IS DISTINCT FROM 'support' THEN
        RAISE EXCEPTION 'Only admin/support may assign tickets' USING ERRCODE = '42501';
      END IF;
      IF p_assignee_id IS NULL THEN
        RAISE EXCEPTION 'Assignee required' USING ERRCODE = '22023';
      END IF;

      SELECT p.role::text INTO v_assignee_role FROM public.profiles p WHERE p.id = p_assignee_id;
      IF v_assignee_role IS NULL OR v_assignee_role NOT IN ('technician', 'admin', 'support') THEN
        RAISE EXCEPTION 'Assignee must be a staff profile' USING ERRCODE = '22023';
      END IF;

      SELECT * INTO v_ticket FROM public.service_tickets WHERE id = p_ticket_id FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Ticket not found' USING ERRCODE = 'P0002';
      END IF;

      IF v_ticket.status::text IN ('closed', 'cancelled') THEN
        RAISE EXCEPTION 'Cannot assign a %% ticket', v_ticket.status USING ERRCODE = 'check_violation';
      END IF;

      v_to_status := CASE WHEN v_ticket.status::text = 'open' THEN 'assigned' ELSE v_ticket.status::text END;

      UPDATE public.service_tickets t
      SET
        assigned_to = p_assignee_id,
        assigned_by = v_uid,
        assigned_at = now(),
        status = v_to_status%s,
        updated_at = now(),
        first_response_at = COALESCE(
          t.first_response_at,
          CASE WHEN v_ticket.status::text = 'open' THEN now() ELSE t.first_response_at END
        )
      WHERE t.id = p_ticket_id
      RETURNING * INTO v_next;

      INSERT INTO public.ticket_governance_audit(ticket_id, actor_id, action, from_status, to_status, assigned_to, details)
      VALUES (
        p_ticket_id,
        v_uid,
        'assign',
        v_ticket.status::text,
        v_next.status::text,
        p_assignee_id,
        jsonb_build_object('rationale', p_rationale, 'role', v_role)
      );

      RETURN v_next;
    END;
    $body$;
  $fn$, v_status_cast);

  -- 3) public.govern_ticket_set_priority(uuid, text, text, uuid)
  EXECUTE format($fn$
    CREATE OR REPLACE FUNCTION public.govern_ticket_set_priority(
      p_ticket_id uuid,
      p_priority text,
      p_rationale text,
      p_actor_id uuid
    )
    RETURNS public.service_tickets
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, public
    AS $body$
    DECLARE
      v_uid uuid := admin_private.caller_uid();
      v_role text;
      v_ticket public.service_tickets%%ROWTYPE;
      v_next public.service_tickets%%ROWTYPE;
    BEGIN
      IF v_uid IS NULL THEN
        IF NOT admin_private.is_service_role_request() THEN
          RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
        END IF;
        IF p_actor_id IS NULL THEN
          RAISE EXCEPTION 'Actor required for service-role governance' USING ERRCODE = '22023';
        END IF;
        v_uid := p_actor_id;
      ELSIF p_actor_id IS NOT NULL AND p_actor_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'Actor impersonation not permitted' USING ERRCODE = '42501';
      END IF;

      SELECT p.role::text INTO v_role FROM public.profiles p WHERE p.id = v_uid;
      IF v_role IS DISTINCT FROM 'admin' AND v_role IS DISTINCT FROM 'support' THEN
        RAISE EXCEPTION 'Only admin/support may change priority' USING ERRCODE = '42501';
      END IF;
      IF p_priority IS NULL OR p_priority NOT IN ('low', 'medium', 'high', 'urgent', 'critical') THEN
        RAISE EXCEPTION 'Invalid priority' USING ERRCODE = '22023';
      END IF;

      SELECT * INTO v_ticket FROM public.service_tickets WHERE id = p_ticket_id FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Ticket not found' USING ERRCODE = 'P0002';
      END IF;

      UPDATE public.service_tickets
      SET priority = p_priority%s,
          updated_at = now()
      WHERE id = p_ticket_id
      RETURNING * INTO v_next;

      INSERT INTO public.ticket_governance_audit(ticket_id, actor_id, action, from_status, to_status, assigned_to, details)
      VALUES (
        p_ticket_id,
        v_uid,
        'priority_update',
        v_ticket.status::text,
        v_next.status::text,
        v_next.assigned_to,
        jsonb_build_object('from_priority', v_ticket.priority::text, 'to_priority', p_priority, 'rationale', p_rationale, 'role', v_role)
      );

      RETURN v_next;
    END;
    $body$;
  $fn$, v_prio_cast);
END $$;

REVOKE ALL ON FUNCTION public.govern_ticket_transition(uuid, text, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.govern_ticket_transition(uuid, text, text, text, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.govern_ticket_assign(uuid, uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.govern_ticket_assign(uuid, uuid, text, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.govern_ticket_set_priority(uuid, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.govern_ticket_set_priority(uuid, text, text, uuid) TO authenticated, service_role;

-- 4) admin_private.create_coverage_preventive_ticket: cast v_ticket.status::text
-- for admin_private.workflow_audit(..., text, ...) on enum-typed production DBs.
CREATE OR REPLACE FUNCTION admin_private.create_coverage_preventive_ticket(
  p_machine_id uuid,
  p_owner_id uuid,
  p_title text,
  p_actor_id uuid,
  p_actor_role text,
  p_coverage_id uuid,
  p_sequence integer,
  p_planned_due date
) RETURNS public.service_tickets
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, admin_private
AS $$
DECLARE
  v_ticket public.service_tickets%ROWTYPE;
  v_title text := btrim(COALESCE(p_title, ''));
BEGIN
  IF v_title = '' THEN
    v_title := format('Preventive maintenance · seq %s · due %s', p_sequence, p_planned_due);
  END IF;

  INSERT INTO public.service_tickets (
    user_id, machine_id, status, title, type, maintenance_type
  ) VALUES (
    p_owner_id, p_machine_id, 'open', v_title, 'maintenance', 'preventive'
  ) RETURNING * INTO v_ticket;

  PERFORM admin_private.workflow_audit(
    v_ticket.id, 'service_ticket', v_ticket.id, p_actor_id, p_actor_role,
    'coverage_preventive_ticket_created', NULL, v_ticket.status::text,
    'coverage_occurrence_generated',
    jsonb_build_object(
      'coverage_id', p_coverage_id,
      'sequence', p_sequence,
      'planned_due_date', p_planned_due,
      'machine_id', p_machine_id
    )
  );

  RETURN v_ticket;
END;
$$;

-- =============================================================================
-- P4: Drop legacy MAX+1 ticket-number trigger; synchronize sequence past existing rows
-- Preserves: enforce_ticket_production_boundary_trigger, trg_set_digital_twin_code,
--            admin_audit_ticket_change, enforce_governed_ticket_columns_trigger,
--            service_tickets_assign_ticket_number_bi.
-- =============================================================================
DROP TRIGGER IF EXISTS handle_new_ticket_trigger ON public.service_tickets;

DO $$
DECLARE
  v_max_seq bigint;
  v_cur_seq bigint;
BEGIN
  SELECT MAX((regexp_match(ticket_number, '^TKT-\d{4}-(\d+)$'))[1]::bigint)
    INTO v_max_seq
  FROM public.service_tickets
  WHERE ticket_number ~ '^TKT-\d{4}-\d+$';

  IF COALESCE(v_max_seq, 0) > 0 THEN
    SELECT last_value INTO v_cur_seq FROM public.service_ticket_number_seq;
    PERFORM setval('public.service_ticket_number_seq', GREATEST(v_max_seq, COALESCE(v_cur_seq, 1)), true);
  END IF;
END $$;

-- =============================================================================
-- P5: Close legacy profile-thumbnails public-read / broad-upload policies left by
-- 20261111200000 while keeping layout-thumbnails, service-visit-photos, etc. intact.
-- =============================================================================
DROP POLICY IF EXISTS profile_thumbnails_public_read ON storage.objects;
DROP POLICY IF EXISTS profile_thumbnails_auth_upload ON storage.objects;

UPDATE storage.buckets
SET public = false
WHERE id IN ('ticket-attachments', 'machine-photos', 'profile-thumbnails')
  AND public IS DISTINCT FROM false;

-- =============================================================================
-- P6: Close legacy public.profiles policies; preserve own-profile UPDATE (authenticated)
-- =============================================================================
DROP POLICY IF EXISTS "Admins can view all profiles" ON public.profiles;
DROP POLICY IF EXISTS "Users can view their own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
DROP POLICY IF EXISTS profiles_update_own ON public.profiles;

CREATE POLICY profiles_update_own
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

COMMIT;
