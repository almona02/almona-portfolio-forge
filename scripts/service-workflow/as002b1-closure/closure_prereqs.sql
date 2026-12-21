-- AS-002B1 closure disposable prereqs: reproduce the production authority surface
-- (RLS policies, table/column grants, and the REAL eight-argument SECURITY DEFINER
-- scheduled coverage writer) on top of the rehearsal base + the real
-- create_service_ticket intake migration. TEST-ONLY; nothing here ships.
BEGIN;

ALTER TABLE public.service_tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_tickets_select_own_or_staff ON public.service_tickets;
CREATE POLICY service_tickets_select_own_or_staff ON public.service_tickets
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR assigned_to = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role::text IN ('admin','support'))
  );

-- Pre-closure direct INSERT authority (owner or admin/support) — removed by the closure migration.
DROP POLICY IF EXISTS service_tickets_insert_own ON public.service_tickets;
CREATE POLICY service_tickets_insert_own ON public.service_tickets
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role::text IN ('admin','support'))
  );

-- Governed lifecycle updates remain (permissive policy); direct UPDATE is
-- restricted to the two feedback columns via the qualified column grant below.
DROP POLICY IF EXISTS service_tickets_update_scoped ON public.service_tickets;
CREATE POLICY service_tickets_update_scoped ON public.service_tickets
  FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    OR assigned_to = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role::text IN ('admin','support'))
  )
  WITH CHECK (
    user_id = auth.uid()
    OR assigned_to = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role::text IN ('admin','support'))
  );

-- Reproduce the qualified privilege model (AS-001 20261216100000):
-- authenticated may SELECT and (pre-closure) INSERT, but NOT table-level UPDATE.
GRANT SELECT, INSERT ON TABLE public.service_tickets TO authenticated;
REVOKE ALL ON TABLE public.service_tickets FROM anon;

-- Reproduce Supabase's default service_role table grant (SELECT/INSERT/UPDATE) so
-- the closure privilege remediation (20261221020000) is what removes INSERT.
GRANT SELECT, INSERT, UPDATE ON TABLE public.service_tickets TO service_role;

-- Direct UPDATE is revoked at table level; only the two feedback columns are
-- granted back to authenticated (customer feedback after resolve/close).
REVOKE UPDATE ON TABLE public.service_tickets FROM PUBLIC, anon, authenticated;
GRANT UPDATE (customer_satisfaction_rating, customer_feedback) ON public.service_tickets TO authenticated;

-- RLS policies on service_tickets reference profiles for role resolution;
-- authenticated must be able to read profiles for those predicates.
GRANT SELECT ON TABLE public.profiles TO authenticated;

-- ---------------------------------------------------------------------------
-- Scheduled coverage writer (SECURITY DEFINER; the authorized system writer).
-- Uses the REAL eight-argument signature and the real workflow_audit target.
-- ---------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS admin_private;
-- Production slice0 grants authenticated USAGE on admin_private; reproduce it so
-- the EXECUTE revocations (not schema USAGE) are what deny direct callers.
GRANT USAGE ON SCHEMA admin_private TO authenticated;

CREATE TABLE IF NOT EXISTS public.service_workflow_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid REFERENCES public.service_tickets(id) ON DELETE SET NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  actor_id uuid NOT NULL,
  actor_role text NOT NULL,
  action text NOT NULL,
  from_state text,
  to_state text,
  rationale text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION admin_private.workflow_audit(
  p_ticket_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_actor_id uuid,
  p_actor_role text,
  p_action text,
  p_from text,
  p_to text,
  p_rationale text,
  p_details jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  INSERT INTO public.service_workflow_audit (
    ticket_id, entity_type, entity_id, actor_id, actor_role,
    action, from_state, to_state, rationale, details
  ) VALUES (
    p_ticket_id, p_entity_type, p_entity_id, p_actor_id, p_actor_role,
    p_action, p_from, p_to, p_rationale, COALESCE(p_details, '{}'::jsonb)
  );
END;
$$;

-- REAL eight-argument production body (parity with 20261118210000 /
-- 20261121230000, with the enum-safe v_ticket.status::text cast).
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

-- ---------------------------------------------------------------------------
-- F1 reproduction: the governed one-occurrence generator. REAL composite-type
-- signature (public.service_machine_coverages, integer, date, uuid, text);
-- SECURITY DEFINER and granted EXECUTE to PUBLIC by Postgres default so the
-- closure privilege remediation (20261221020000) is what revokes it. TEST-ONLY.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_machine_coverages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_id uuid NOT NULL REFERENCES public.machines(id),
  routine_id uuid,
  routine_version_id uuid,
  status text NOT NULL DEFAULT 'active',
  start_date date,
  end_date date,
  cadence_interval integer,
  cadence_unit text,
  first_planned_due_date date,
  schedule_anchor_day integer,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Production grants authenticated SELECT on coverages (RLS-scoped); reproduce so
-- the F1 spoof probe reaches the function EXECUTE check rather than a table/SELECT
-- permission denial.
GRANT SELECT ON TABLE public.service_machine_coverages TO authenticated;

CREATE TABLE IF NOT EXISTS public.service_maintenance_occurrences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coverage_id uuid NOT NULL REFERENCES public.service_machine_coverages(id),
  sequence integer NOT NULL CHECK (sequence >= 1),
  planned_due_date date NOT NULL,
  routine_version_id uuid,
  ticket_id uuid REFERENCES public.service_tickets(id),
  job_id uuid,
  generated_at timestamptz NOT NULL DEFAULT now(),
  generated_by uuid,
  CONSTRAINT service_maintenance_occurrences_cov_seq UNIQUE (coverage_id, sequence)
);

CREATE OR REPLACE FUNCTION admin_private.generate_one_coverage_occurrence(
  p_coverage public.service_machine_coverages,
  p_sequence integer,
  p_planned_due date,
  p_actor_uid uuid,
  p_actor_role text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, admin_private
AS $$
DECLARE
  v_occ public.service_maintenance_occurrences%ROWTYPE;
  v_ticket public.service_tickets%ROWTYPE;
  v_machine public.machines%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_coverage.id::text), p_sequence);

  IF EXISTS (
    SELECT 1 FROM public.service_maintenance_occurrences o
    WHERE o.coverage_id = p_coverage.id AND o.sequence = p_sequence
  ) THEN
    SELECT * INTO v_occ FROM public.service_maintenance_occurrences
    WHERE coverage_id = p_coverage.id AND sequence = p_sequence;
    RETURN jsonb_build_object('occurrence_id', v_occ.id, 'created', false);
  END IF;

  SELECT * INTO v_machine FROM public.machines WHERE id = p_coverage.machine_id;

  v_ticket := admin_private.create_coverage_preventive_ticket(
    p_coverage.machine_id,
    v_machine.owner_id,
    format('Preventive · coverage %s · seq %s', p_coverage.id, p_sequence),
    p_actor_uid,
    p_actor_role,
    p_coverage.id,
    p_sequence,
    p_planned_due
  );

  INSERT INTO public.service_maintenance_occurrences (
    coverage_id, sequence, planned_due_date, routine_version_id,
    ticket_id, job_id, generated_by
  ) VALUES (
    p_coverage.id, p_sequence, p_planned_due, p_coverage.routine_version_id,
    v_ticket.id, NULL, p_actor_uid
  ) RETURNING * INTO v_occ;

  PERFORM admin_private.workflow_audit(
    v_ticket.id, 'service_maintenance_occurrence', v_occ.id, p_actor_uid, p_actor_role,
    'coverage_occurrence_generated', NULL, 'generated',
    'coverage_occurrence_generated', '{}'::jsonb
  );

  RETURN jsonb_build_object('occurrence_id', v_occ.id, 'ticket_id', v_ticket.id, 'created', true);
END;
$$;

INSERT INTO public.service_machine_coverages (
  id, machine_id, routine_id, routine_version_id, status, start_date,
  first_planned_due_date, schedule_anchor_day, created_by
) VALUES (
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  'cccccccc-cccc-cccc-cccc-cccccccccccc',
  'dddddddd-dddd-dddd-dddd-dddddddddddd',
  'active',
  '2026-12-01',
  '2026-12-25',
  25,
  '66666666-6666-6666-6666-666666666666'
) ON CONFLICT DO NOTHING;

COMMIT;
