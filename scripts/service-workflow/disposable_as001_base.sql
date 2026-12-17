-- AS-001 test only. Run in a new disposable PostgreSQL cluster.
\ir disposable_b1_base.sql
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
CREATE TYPE public.ticket_status AS ENUM
  ('open','assigned','in_progress','awaiting_parts','awaiting_customer','pending_approval','resolved','closed','cancelled');
CREATE TYPE public.ticket_priority AS ENUM ('low','medium','high','critical','urgent');
CREATE TYPE public.ticket_type AS ENUM
  ('general','technical','billing','sales','spare_parts','warranty','complaint','installation','maintenance','other');
ALTER TABLE public.service_tickets ALTER COLUMN status DROP DEFAULT;
ALTER TABLE public.service_tickets
  ALTER COLUMN status TYPE public.ticket_status USING status::public.ticket_status,
  ALTER COLUMN priority TYPE public.ticket_priority USING priority::public.ticket_priority,
  ALTER COLUMN type TYPE public.ticket_type USING type::public.ticket_type,
  ALTER COLUMN status SET DEFAULT 'open';

ALTER TABLE storage.objects ADD COLUMN owner_id text;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_tickets ADD COLUMN customer_satisfaction_rating numeric, ADD COLUMN customer_feedback text;
ALTER TABLE public.service_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_messages ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.service_contracts (id uuid PRIMARY KEY, owner_id uuid NOT NULL);
CREATE TABLE public.service_visits (id uuid PRIMARY KEY, contract_id uuid NOT NULL, photos text[] NOT NULL);
CREATE TABLE public.shield_approvals (id int PRIMARY KEY);
ALTER TABLE public.shield_approvals ENABLE ROW LEVEL SECURITY;
CREATE POLICY shield_approvals_all_anon ON public.shield_approvals FOR ALL TO anon, authenticated USING (true);
CREATE POLICY test_legacy_ticket_access ON public.service_tickets FOR ALL TO authenticated USING (true);
CREATE POLICY test_legacy_message_access ON public.ticket_messages FOR ALL TO authenticated USING (true);
CREATE POLICY test_legacy_storage_access ON storage.objects FOR ALL TO anon, authenticated USING (true);
GRANT ALL ON public.service_tickets, public.ticket_messages, public.shield_approvals TO anon, authenticated;
GRANT USAGE ON SCHEMA auth, storage TO anon, authenticated;
GRANT ALL ON storage.objects TO anon, authenticated;

\ir ../../supabase/migrations/20261111010000_service_slice0_security_boundary.sql
-- Test harness installs the released B4 helper bodies below from their source.
-- Jobs and visit attendance are fixtures for those actual helper predicates.
CREATE TABLE public.service_jobs (id uuid PRIMARY KEY, ticket_id uuid, assigned_technician_id uuid, state text);
CREATE TABLE public.service_job_visits (job_id uuid, attending_technician_id uuid, state text);
CREATE FUNCTION admin_private.is_ticket_job_technician(target uuid, actor uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM public.service_jobs WHERE ticket_id = target AND assigned_technician_id = actor)
$$;
CREATE FUNCTION admin_private.is_ticket_visit_attending_technician(target uuid, actor uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM public.service_job_visits v JOIN public.service_jobs j ON j.id = v.job_id
    WHERE j.ticket_id = target AND v.attending_technician_id = actor AND v.state = 'completed')
$$;

-- Production-shaped machine/warranty subset. No production rows are imported.
CREATE TABLE public.machines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL, model text NOT NULL, serial_number text NOT NULL UNIQUE,
  owner_id uuid REFERENCES auth.users(id), warranty_expiry date, warranty_valid boolean,
  updated_at timestamptz DEFAULT now()
);
ALTER TABLE public.machines ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.machines TO authenticated;
CREATE POLICY test_machine_owner ON public.machines FOR ALL TO authenticated
USING (owner_id=auth.uid() AND auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'true')
WITH CHECK (owner_id=auth.uid() AND auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'true');

CREATE TABLE public.warranty_plans (id uuid PRIMARY KEY, default_duration_months int);
CREATE TABLE public.warranty_registrations (
  id uuid PRIMARY KEY, plan_id uuid, customer_id uuid REFERENCES auth.users(id),
  machine_serial_number text, sale_confirmed boolean DEFAULT false,
  sale_confirmed_at timestamptz, sale_confirmed_by uuid, warranty_start_date date,
  warranty_end_date date, duration_months int, status text
);
ALTER TABLE public.warranty_registrations ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.warranty_registrations TO authenticated;
CREATE POLICY test_warranty_owner ON public.warranty_registrations FOR SELECT TO authenticated
USING (customer_id=auth.uid());
ALTER TABLE public.service_tickets ADD COLUMN machine_id uuid REFERENCES public.machines(id);

INSERT INTO public.machines (id,name,model,serial_number,owner_id) VALUES
('00000000-0000-0000-0000-000000000031','Synthetic machine','Pilot model','AL-1',
 '11111111-1111-1111-1111-111111111111');
INSERT INTO public.warranty_plans VALUES ('00000000-0000-0000-0000-000000000001', 12);
INSERT INTO public.warranty_registrations(id, plan_id, customer_id) VALUES
('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111'),
('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111');

-- Function definitions read from the audited live production catalog, with synthetic data.
CREATE OR REPLACE FUNCTION public.sync_machine_warranty()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE m_id UUID; BEGIN
  IF NEW.status = 'active' AND NEW.sale_confirmed AND NEW.machine_serial_number IS NOT NULL THEN
    -- Ensure a machine record exists for this serial & owner
    SELECT id INTO m_id FROM public.machines WHERE serial_number = NEW.machine_serial_number LIMIT 1;
    IF m_id IS NULL THEN
      -- Create minimal machine record (name/model unknown placeholders if not existing)
      INSERT INTO public.machines (name, model, serial_number, owner_id, warranty_expiry, warranty_valid)
      VALUES ('Machine '||substring(NEW.machine_serial_number,1,8), 'Unknown', NEW.machine_serial_number, NEW.customer_id, NEW.warranty_end_date, TRUE)
      ON CONFLICT (serial_number) DO UPDATE SET warranty_expiry = EXCLUDED.warranty_expiry, warranty_valid = TRUE;
    ELSE
      UPDATE public.machines
        SET warranty_expiry = NEW.warranty_end_date, warranty_valid = TRUE, updated_at = NOW()
      WHERE id = m_id;
    END IF;
  END IF;
  RETURN NEW;
END; $function$;

CREATE OR REPLACE FUNCTION public.warranty_compute_end_date()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF (NEW.warranty_start_date IS NOT NULL AND NEW.duration_months IS NOT NULL) THEN
    NEW.warranty_end_date := (NEW.warranty_start_date + (NEW.duration_months || ' months')::interval)::date;
  END IF;
  RETURN NEW;
END; $function$;
CREATE TRIGGER trg_warranty_compute_end BEFORE INSERT OR UPDATE ON public.warranty_registrations
FOR EACH ROW EXECUTE FUNCTION public.warranty_compute_end_date();
CREATE TRIGGER trg_sync_machine_warranty AFTER INSERT OR UPDATE ON public.warranty_registrations
FOR EACH ROW EXECUTE FUNCTION public.sync_machine_warranty();


INSERT INTO storage.buckets(id, name, public) VALUES
('ticket-attachments','ticket-attachments',true),
('machine-photos','machine-photos',true),
('service-visit-photos','service-visit-photos',true),
('unrelated-bucket','unrelated-bucket',true)
ON CONFLICT (id) DO UPDATE SET public=excluded.public;
