-- AS-002B1 disposable rehearsal base.
-- Stubs hosted auth/storage, then creates the full service_tickets shape,
-- machines, machine-identity events, governance audit, ticket-number allocator,
-- and link_ticket_machine, all matching the qualified production migrations.
-- The harness applies the REAL 20261220010000 migration next, then the battery.
-- TEST-ONLY stubs are marked; nothing here ships.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'as002b1_auth') THEN CREATE ROLE as002b1_auth LOGIN; END IF;
END $$;
GRANT authenticated TO as002b1_auth;

-- TEST-ONLY auth stubs (hosted Supabase provides these).
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT NULLIF(current_setting('app.as002b1_uid', true), '')::uuid;
$$;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT COALESCE(NULLIF(current_setting('app.as002b1_jwt', true), '')::jsonb, '{}'::jsonb);
$$;
GRANT USAGE ON SCHEMA auth TO authenticated;

-- TEST-ONLY storage stub (policies reference these; unexercised here).
CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE IF NOT EXISTS storage.buckets (id text PRIMARY KEY, name text, public boolean NOT NULL DEFAULT false);
CREATE TABLE IF NOT EXISTS storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text);
CREATE OR REPLACE FUNCTION storage.foldername(p_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT (string_to_array(trim(both '/' from p_name), '/'))[1:array_length(string_to_array(trim(both '/' from p_name), '/'), 1) - 1];
$$;

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.machines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  model text NOT NULL,
  serial_number text,
  serial_number_raw text,
  owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  purchase_date date,
  warranty_expiry date,
  created_at timestamptz DEFAULT timezone('utc', now()),
  updated_at timestamptz DEFAULT timezone('utc', now()),
  installation_date date,
  warranty_valid boolean DEFAULT false,
  photo_urls text[]
);

CREATE TABLE IF NOT EXISTS public.machine_identity_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_id uuid NOT NULL REFERENCES public.machines(id) ON DELETE CASCADE,
  actor_id uuid,
  actor_role text,
  event_type text NOT NULL,
  provenance text,
  after_values jsonb NOT NULL DEFAULT '{}'::jsonb,
  visibility text NOT NULL DEFAULT 'owner_visible',
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.service_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number text UNIQUE NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  digital_twin_code text,
  category text,
  machine_model text,
  type text NOT NULL DEFAULT 'general',
  priority text NOT NULL DEFAULT 'medium',
  status text NOT NULL DEFAULT 'open',
  source text,
  maintenance_type text,
  context jsonb,
  related_quote_id uuid,
  related_order_id uuid,
  related_product_id uuid,
  assigned_to uuid,
  assigned_at timestamptz,
  assigned_by uuid,
  sla_response_due timestamptz,
  sla_resolution_due timestamptz,
  first_response_at timestamptz,
  sla_breached boolean NOT NULL DEFAULT false,
  escalated boolean NOT NULL DEFAULT false,
  escalated_at timestamptz,
  contact_phone text,
  contact_email text,
  preferred_contact_method text,
  site_location text,
  machine_serial_number text,
  resolution_summary text,
  customer_satisfaction_rating numeric,
  customer_feedback text,
  resolved_at timestamptz,
  closed_at timestamptz,
  machine_id uuid REFERENCES public.machines(id),
  workflow_activated_at timestamptz,
  workflow_activated_by uuid
);

CREATE TABLE IF NOT EXISTS public.ticket_governance_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.service_tickets(id) ON DELETE CASCADE,
  actor_id uuid,
  action text NOT NULL,
  from_status text,
  to_status text,
  assigned_to uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.machine_actor_role()
RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
  SELECT p.role FROM public.profiles p WHERE p.id = auth.uid() LIMIT 1;
$$;

-- Qualified full-width ticket-number allocator (parity with 20261220003333).
CREATE SEQUENCE IF NOT EXISTS public.service_ticket_number_seq;
CREATE OR REPLACE FUNCTION public.service_tickets_assign_ticket_number()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_year text := to_char((timezone('utc', now())), 'YYYY');
  v_n bigint;
  v_candidate text;
BEGIN
  IF NEW.ticket_number IS NOT NULL AND btrim(NEW.ticket_number) <> '' THEN
    RETURN NEW;
  END IF;
  LOOP
    v_n := nextval('public.service_ticket_number_seq');
    v_candidate := 'TKT-' || v_year || '-' || lpad(v_n::text, GREATEST(6, length(v_n::text)), '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.service_tickets st WHERE st.ticket_number = v_candidate
    );
  END LOOP;
  NEW.ticket_number := v_candidate;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS service_tickets_assign_ticket_number_bi ON public.service_tickets;
CREATE TRIGGER service_tickets_assign_ticket_number_bi
  BEFORE INSERT ON public.service_tickets
  FOR EACH ROW EXECUTE FUNCTION public.service_tickets_assign_ticket_number();

-- link_ticket_machine (parity with 20261111180000 machine_identity_pr1).
CREATE OR REPLACE FUNCTION public.link_ticket_machine(
  p_ticket_id uuid,
  p_machine_id uuid
)
RETURNS public.service_tickets
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.machine_actor_role();
  v_ticket public.service_tickets%ROWTYPE;
  v_machine public.machines%ROWTYPE;
  v_allowed boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_ticket FROM public.service_tickets WHERE id = p_ticket_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ticket not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_machine FROM public.machines WHERE id = p_machine_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Machine not found' USING ERRCODE = 'P0002'; END IF;
  IF v_role = 'technician' THEN
    RAISE EXCEPTION 'Technician ticket-machine linking deferred in PR1' USING ERRCODE = '42501';
  END IF;
  IF v_ticket.user_id = v_uid OR v_role IN ('admin', 'support') THEN
    NULL;
  ELSE
    RAISE EXCEPTION 'Not authorized for ticket' USING ERRCODE = '42501';
  END IF;
  IF v_machine.owner_id = v_uid OR v_role IN ('admin', 'support') THEN
    v_allowed := true;
  END IF;
  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Not authorized for machine' USING ERRCODE = '42501';
  END IF;
  UPDATE public.service_tickets t
  SET machine_id = p_machine_id,
      machine_serial_number = COALESCE(t.machine_serial_number, v_machine.serial_number_raw),
      machine_model = COALESCE(t.machine_model, v_machine.model),
      updated_at = timezone('utc', now())
  WHERE t.id = p_ticket_id
  RETURNING * INTO v_ticket;
  INSERT INTO public.machine_identity_events (
    machine_id, actor_id, actor_role, event_type, provenance, after_values, visibility
  ) VALUES (
    p_machine_id, v_uid, v_role, 'ticket_linked', 'ticket_link',
    jsonb_build_object('ticket_id', p_ticket_id), 'owner_visible'
  );
  RETURN v_ticket;
END;
$$;
GRANT EXECUTE ON FUNCTION public.link_ticket_machine(uuid, uuid) TO authenticated;

-- Fixture actors (fixed UUIDs for deterministic checks).
INSERT INTO auth.users (id) VALUES
  ('11111111-1111-1111-1111-111111111111'),
  ('22222222-2222-2222-2222-222222222222'),
  ('33333333-3333-3333-3333-333333333333'),
  ('44444444-4444-4444-4444-444444444444'),
  ('55555555-5555-5555-5555-555555555555'),
  ('66666666-6666-6666-6666-666666666666')
ON CONFLICT DO NOTHING;

INSERT INTO public.profiles (id, role) VALUES
  ('11111111-1111-1111-1111-111111111111', 'customer'),
  ('22222222-2222-2222-2222-222222222222', 'customer'),
  ('33333333-3333-3333-3333-333333333333', 'technician'),
  ('55555555-5555-5555-5555-555555555555', 'support'),
  ('66666666-6666-6666-6666-666666666666', 'admin')
ON CONFLICT DO NOTHING;

INSERT INTO public.machines (id, name, model, serial_number, serial_number_raw, owner_id) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Press A', 'YDT-100', 'CAT-001', 'RAW-SN-CUST1', '11111111-1111-1111-1111-111111111111'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'Press B', 'YDT-200', 'CAT-002', 'RAW-SN-CUST2', '22222222-2222-2222-2222-222222222222')
ON CONFLICT DO NOTHING;
