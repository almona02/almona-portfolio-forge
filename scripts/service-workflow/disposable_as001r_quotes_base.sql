-- AS-001R rehearsal: staging-shaped quotes table (RLS DISABLED; twin-linkage
-- columns digital_twin_code / portal_reference / related_service_ticket_id /
-- machine_id intentionally ABSENT to reproduce the staging preflight gap).
CREATE TYPE public.quote_status AS ENUM
  ('draft', 'sent', 'accepted', 'rejected', 'expired', 'pending');

CREATE TABLE public.quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_number text NOT NULL UNIQUE,
  user_id uuid REFERENCES auth.users(id),
  status public.quote_status NOT NULL DEFAULT 'draft',
  internal_notes TEXT,
  total_amount numeric,
  contact_name text,
  contact_email text,
  contact_phone text,
  company text,
  customer_tax_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Simulate staging OP-02: RLS not enabled; broad grants.
GRANT SELECT, INSERT, UPDATE ON public.quotes TO anon, authenticated;

-- admin_private.has_any_role (from 20261018280000) for the quotes admin policy.
CREATE OR REPLACE FUNCTION admin_private.has_any_role(VARIADIC roles text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role::text = ANY(roles));
$$;
REVOKE ALL ON FUNCTION admin_private.has_any_role(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_private.has_any_role(text[]) TO authenticated;

INSERT INTO public.quotes (id, quote_number, user_id, status, internal_notes, total_amount, contact_email)
VALUES
  ('aaaaaaaa-0000-0000-0000-000000000001', 'QT-A', '11111111-1111-1111-1111-111111111111', 'sent', 'SYNTHETIC_INTERNAL_NOTE', 100, 'a@example.invalid'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'QT-B', '22222222-2222-2222-2222-222222222222', 'sent', NULL, 200, 'b@example.invalid');
