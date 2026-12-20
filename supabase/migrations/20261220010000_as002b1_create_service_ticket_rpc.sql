-- AS-002B1-R1: consolidated, authenticated, idempotent ticket creation RPC.
--
-- Forward-only / additive. Does NOT alter previously applied migrations, the
-- qualified full-width ticket-number allocator (20261220003333), or production
-- enums. Replay-safe on both enum-typed production and text-typed staging.
--
-- create_service_ticket:
--   - Actor identity derived from the authenticated Supabase session (auth.uid()).
--   - Rejects anonymous and anonymous-auth sessions.
--   - Default customer ownership = actor; optional on-behalf-of customer for
--     authorized admin/support only (CRITICAL-2).
--   - Server-side validation of allowed ticket fields + server-side SLA.
--   - Trigger-generated full-width ticket numbering (never client-supplied).
--   - Durable idempotency scoped to (actor, idempotency_key); payload hash
--     covers owner + every persisted field (sha-256) (MEDIUM-1/2).
--   - Atomic ticket insert + authorized machine linkage + audit evidence.
--   - Production enum compatibility via catalog-resolved safe casts (CRITICAL-1).
--   - Fixed search_path + least-privilege grants; no PUBLIC/anon EXECUTE.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1) Durable idempotency columns (additive): key, actor, payload hash.
-- ---------------------------------------------------------------------------
ALTER TABLE public.service_tickets
  ADD COLUMN IF NOT EXISTS creation_idempotency_key text,
  ADD COLUMN IF NOT EXISTS creation_actor_id uuid,
  ADD COLUMN IF NOT EXISTS creation_payload_hash text;

COMMENT ON COLUMN public.service_tickets.creation_idempotency_key IS
  'AS-002B1: client-supplied idempotency key, scoped to creation_actor_id.';
COMMENT ON COLUMN public.service_tickets.creation_actor_id IS
  'AS-002B1: authenticated actor that created the ticket (may differ from user_id for staff-on-behalf).';
COMMENT ON COLUMN public.service_tickets.creation_payload_hash IS
  'AS-002B1: sha-256 hex of the canonical creation payload (owner + all persisted fields); reuse with a changed payload is rejected.';

-- Actor-scoped uniqueness: different actors using the same key stay independent;
-- the same actor reusing a key with a changed payload/owner is rejected by hash.
CREATE UNIQUE INDEX IF NOT EXISTS idx_service_tickets_creation_idempotency
  ON public.service_tickets (creation_actor_id, creation_idempotency_key)
  WHERE creation_idempotency_key IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2) Canonical ticket creation RPC (P3 catalog-resolved enum-safe casts).
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_type_type text;
  v_prio_type text;
  v_cat_type text;
  v_status_type text;
  v_type_cast text;
  v_prio_cast text;
  v_cat_cast text;
  v_status_cast text;
  v_pgcrypto_schema text;
  v_digest_fn text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO v_type_type
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'service_tickets'
    AND a.attname = 'type' AND NOT a.attisdropped;

  SELECT format_type(a.atttypid, a.atttypmod) INTO v_prio_type
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'service_tickets'
    AND a.attname = 'priority' AND NOT a.attisdropped;

  SELECT format_type(a.atttypid, a.atttypmod) INTO v_cat_type
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'service_tickets'
    AND a.attname = 'category' AND NOT a.attisdropped;

  SELECT format_type(a.atttypid, a.atttypmod) INTO v_status_type
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'service_tickets'
    AND a.attname = 'status' AND NOT a.attisdropped;

  -- Resolve pgcrypto's installation schema so the sha-256 digest() call is
  -- fully qualified (works whether pgcrypto is installed in public or in the
  -- Supabase `extensions` schema) without loosening the RPC's fixed search_path.
  SELECT n.nspname INTO v_pgcrypto_schema
  FROM pg_catalog.pg_extension e
  JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pgcrypto';

  v_digest_fn := quote_ident(COALESCE(v_pgcrypto_schema, 'public')) || '.digest';

  v_type_cast := CASE WHEN COALESCE(v_type_type, 'text') = 'text' THEN '' ELSE '::' || v_type_type END;
  v_prio_cast := CASE WHEN COALESCE(v_prio_type, 'text') = 'text' THEN '' ELSE '::' || v_prio_type END;
  v_cat_cast := CASE WHEN COALESCE(v_cat_type, 'text') = 'text' THEN '' ELSE '::' || v_cat_type END;
  v_status_cast := CASE WHEN COALESCE(v_status_type, 'text') = 'text' THEN '' ELSE '::' || v_status_type END;

  EXECUTE format($fn$
    CREATE OR REPLACE FUNCTION public.create_service_ticket(
      p_title text,
      p_description text DEFAULT NULL,
      p_type text DEFAULT 'general',
      p_priority text DEFAULT 'medium',
      p_category text DEFAULT NULL,
      p_preferred_contact_method text DEFAULT 'email',
      p_contact_phone text DEFAULT NULL,
      p_contact_email text DEFAULT NULL,
      p_site_location text DEFAULT NULL,
      p_machine_id uuid DEFAULT NULL,
      p_machine_serial_number text DEFAULT NULL,
      p_machine_model text DEFAULT NULL,
      p_source text DEFAULT NULL,
      p_context jsonb DEFAULT NULL,
      p_related_product_id uuid DEFAULT NULL,
      p_related_quote_id uuid DEFAULT NULL,
      p_related_order_id uuid DEFAULT NULL,
      p_maintenance_type text DEFAULT NULL,
      p_on_behalf_of_customer_id uuid DEFAULT NULL,
      p_idempotency_key text DEFAULT NULL
    )
    RETURNS public.service_tickets
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, public
    AS $body$
    DECLARE
      v_uid uuid := NULLIF(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
      v_role text;
      v_owner uuid;
      v_title text;
      v_type text;
      v_priority text;
      v_contact_method text;
      v_response_h int;
      v_resolution_h int;
      v_created timestamptz := now();
      v_payload jsonb;
      v_hash text;
      v_existing public.service_tickets%%ROWTYPE;
      v_ticket public.service_tickets%%ROWTYPE;
    BEGIN
      -- 1) Reject anonymous and anonymous-auth sessions.
      IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
      END IF;
      IF COALESCE((auth.jwt() ->> 'is_anonymous')::boolean, false) THEN
        RAISE EXCEPTION 'Anonymous authentication is not permitted to create tickets'
          USING ERRCODE = '42501';
      END IF;

      -- 2) Resolve actor role from the authenticated session.
      SELECT p.role::text INTO v_role FROM public.profiles p WHERE p.id = v_uid;
      IF v_role IS NULL THEN
        RAISE EXCEPTION 'Unknown actor' USING ERRCODE = '42501';
      END IF;

      -- 3) Staff-on-behalf ownership resolution (CRITICAL-2).
      v_owner := v_uid;
      IF p_on_behalf_of_customer_id IS NOT NULL
         AND p_on_behalf_of_customer_id IS DISTINCT FROM v_uid THEN
        IF v_role NOT IN ('admin', 'support') THEN
          RAISE EXCEPTION 'Only admin/support may create a ticket on behalf of another customer'
            USING ERRCODE = '42501';
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM public.profiles tp
          WHERE tp.id = p_on_behalf_of_customer_id AND tp.role::text = 'customer'
        ) THEN
          RAISE EXCEPTION 'On-behalf customer profile not found or not a customer'
            USING ERRCODE = '22023';
        END IF;
        v_owner := p_on_behalf_of_customer_id;
      END IF;

      -- 4) Server-side validation of allowed fields.
      v_title := btrim(COALESCE(p_title, ''));
      IF v_title = '' THEN
        RAISE EXCEPTION 'Ticket title is required' USING ERRCODE = '22023';
      END IF;
      IF length(v_title) > 200 THEN
        RAISE EXCEPTION 'Ticket title must be 200 characters or fewer' USING ERRCODE = '22023';
      END IF;

      v_type := lower(btrim(COALESCE(NULLIF(p_type, ''), 'general')));
      v_priority := lower(btrim(COALESCE(NULLIF(p_priority, ''), 'medium')));
      IF v_priority NOT IN ('low', 'medium', 'high', 'urgent', 'critical') THEN
        RAISE EXCEPTION 'Invalid priority' USING ERRCODE = '22023';
      END IF;

      IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
        RAISE EXCEPTION 'Idempotency key is required' USING ERRCODE = '22023';
      END IF;

      v_contact_method := lower(btrim(COALESCE(NULLIF(p_preferred_contact_method, ''), 'email')));

      -- 5) Server-side SLA (deterministic parity with sla_policy.json).
      v_response_h := CASE v_priority
        WHEN 'critical' THEN CASE WHEN v_type IN ('technical', 'spare_parts', 'warranty') THEN 1 ELSE 2 END
        WHEN 'urgent'   THEN CASE WHEN v_type IN ('technical', 'spare_parts', 'warranty') THEN 2 ELSE 4 END
        WHEN 'high'     THEN CASE WHEN v_type IN ('technical', 'spare_parts', 'warranty') THEN 4 ELSE 8 END
        WHEN 'medium'   THEN CASE WHEN v_type IN ('technical', 'spare_parts', 'warranty') THEN 8 ELSE 24 END
        WHEN 'low'      THEN CASE WHEN v_type IN ('technical', 'spare_parts', 'warranty') THEN 24 ELSE 48 END
        ELSE 24
      END;
      v_resolution_h := CASE v_priority
        WHEN 'critical' THEN CASE WHEN v_type = 'technical' THEN 4 ELSE 8 END
        WHEN 'urgent'   THEN CASE WHEN v_type = 'technical' THEN 8 WHEN v_type IN ('spare_parts', 'warranty') THEN 12 ELSE 16 END
        WHEN 'high'     THEN CASE WHEN v_type = 'technical' THEN 24 ELSE 48 END
        WHEN 'medium'   THEN CASE WHEN v_type = 'technical' THEN 72 ELSE 120 END
        WHEN 'low'      THEN CASE WHEN v_type = 'technical' THEN 168 ELSE 240 END
        ELSE 72
      END;

      -- 6) Canonical request fingerprint: owner + every persisted field (sha-256).
      v_payload := jsonb_build_object(
        'user_id', v_owner,
        'title', v_title,
        'description', p_description,
        'type', v_type,
        'priority', v_priority,
        'category', p_category,
        'preferred_contact_method', v_contact_method,
        'contact_phone', p_contact_phone,
        'contact_email', p_contact_email,
        'site_location', p_site_location,
        'machine_id', p_machine_id,
        'machine_serial_number', p_machine_serial_number,
        'machine_model', p_machine_model,
        'source', p_source,
        'context', p_context,
        'related_product_id', p_related_product_id,
        'related_quote_id', p_related_quote_id,
        'related_order_id', p_related_order_id,
        'maintenance_type', p_maintenance_type
      );
      v_hash := encode(%s(v_payload::text, 'sha256'), 'hex');

      -- 7) Idempotency fast path (actor-scoped).
      SELECT * INTO v_existing
      FROM public.service_tickets st
      WHERE st.creation_actor_id = v_uid AND st.creation_idempotency_key = p_idempotency_key;
      IF FOUND THEN
        IF v_existing.creation_payload_hash IS DISTINCT FROM v_hash THEN
          RAISE EXCEPTION 'Idempotency key reused with a different payload' USING ERRCODE = '23505';
        END IF;
        RETURN v_existing;
      END IF;

      -- 8) Insert (ticket_number allocated by the BEFORE INSERT trigger).
      --    Concurrent identical retries serialize on the partial unique index.
      BEGIN
        INSERT INTO public.service_tickets (
          user_id, title, description, type, priority, category, status,
          preferred_contact_method, contact_phone, contact_email, site_location,
          machine_serial_number, machine_model, source, context,
          related_product_id, related_quote_id, related_order_id, maintenance_type,
          sla_response_due, sla_resolution_due, sla_breached, escalated,
          creation_idempotency_key, creation_actor_id, creation_payload_hash
        ) VALUES (
          v_owner, v_title, p_description, v_type%s, v_priority%s, p_category%s, 'open'%s,
          v_contact_method, p_contact_phone, p_contact_email, p_site_location,
          p_machine_serial_number, p_machine_model, p_source, p_context,
          p_related_product_id, p_related_quote_id, p_related_order_id, p_maintenance_type,
          v_created + make_interval(hours => v_response_h),
          v_created + make_interval(hours => v_resolution_h),
          false, false,
          p_idempotency_key, v_uid, v_hash
        )
        RETURNING * INTO v_ticket;
      EXCEPTION WHEN unique_violation THEN
        SELECT * INTO v_existing
        FROM public.service_tickets st
        WHERE st.creation_actor_id = v_uid AND st.creation_idempotency_key = p_idempotency_key;
        IF NOT FOUND THEN
          RAISE;
        END IF;
        IF v_existing.creation_payload_hash IS DISTINCT FROM v_hash THEN
          RAISE EXCEPTION 'Idempotency key reused with a different payload' USING ERRCODE = '23505';
        END IF;
        RETURN v_existing;
      END;

      -- 9) Authorized machine linkage (atomic, same transaction). For staff-on-behalf,
      --    the machine must belong to the intended customer (no cross-customer link).
      IF p_machine_id IS NOT NULL THEN
        IF v_owner IS DISTINCT FROM v_uid THEN
          IF NOT EXISTS (
            SELECT 1 FROM public.machines m WHERE m.id = p_machine_id AND m.owner_id = v_owner
          ) THEN
            RAISE EXCEPTION 'Machine does not belong to the intended customer'
              USING ERRCODE = '42501';
          END IF;
        END IF;
        v_ticket := public.link_ticket_machine(v_ticket.id, p_machine_id);
      END IF;

      -- 10) Durable audit evidence: the ACTUAL actor, never the target owner.
      INSERT INTO public.ticket_governance_audit (
        ticket_id, actor_id, action, from_status, to_status, assigned_to, details
      ) VALUES (
        v_ticket.id, v_uid, 'ticket_created', NULL, 'open', NULL,
        jsonb_build_object(
          'idempotency_key', p_idempotency_key,
          'payload_hash', v_hash,
          'owner_user_id', v_owner,
          'on_behalf_of', (v_owner IS DISTINCT FROM v_uid),
          'machine_id', p_machine_id,
          'source', p_source,
          'role', v_role,
          'priority', v_priority,
          'type', v_type
        )
      );

      RETURN v_ticket;
    END;
    $body$;
  $fn$, v_digest_fn, v_type_cast, v_prio_cast, v_cat_cast, v_status_cast);
END $$;

-- Least-privilege: authenticated callers only; no PUBLIC / anon access.
REVOKE ALL ON FUNCTION public.create_service_ticket(
  text, text, text, text, text, text, text, text, text, uuid, text, text, text, jsonb, uuid, uuid, uuid, text, uuid, text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_service_ticket(
  text, text, text, text, text, text, text, text, text, uuid, text, text, text, jsonb, uuid, uuid, uuid, text, uuid, text
) TO authenticated;

COMMIT;
