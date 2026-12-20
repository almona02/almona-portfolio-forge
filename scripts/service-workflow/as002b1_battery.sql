-- AS-002B1-R1 disposable battery — single-session assertions.
-- Shape-agnostic: passes on all-text, production-enum, and priority-enum shapes.
-- Run with ON_ERROR_STOP=1; any unexpected failure fails the rehearsal.
\set ON_ERROR_STOP on
\set VERBOSITY terse

CREATE TEMP TABLE IF NOT EXISTS _state (k text PRIMARY KEY, val text);

-- T1: anonymous (no auth.uid) rejected with 42501.
DO $$
BEGIN
  RESET app.as002b1_uid;
  RESET app.as002b1_jwt;
  BEGIN
    PERFORM public.create_service_ticket(
      p_title => 'T', p_idempotency_key => 'key-anon');
    RAISE EXCEPTION 'expected 42501';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS T1 anonymous denied';
  END;
END $$;

-- T2: anonymous-auth session rejected with 42501.
DO $$
BEGIN
  SET app.as002b1_uid = '11111111-1111-1111-1111-111111111111';
  SET app.as002b1_jwt = '{"is_anonymous": true}';
  BEGIN
    PERFORM public.create_service_ticket(
      p_title => 'T', p_idempotency_key => 'key-anon-auth');
    RAISE EXCEPTION 'expected 42501';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS T2 anonymous-auth session denied';
  END;
END $$;

-- T3: customer create; owner from auth.uid(); full-width numbering + SLA.
DO $$
DECLARE
  v public.service_tickets%ROWTYPE;
BEGIN
  RESET app.as002b1_jwt;
  SET app.as002b1_uid = '11111111-1111-1111-1111-111111111111';
  v := public.create_service_ticket(
    p_title => 'My issue', p_description => 'desc', p_type => 'technical',
    p_priority => 'high', p_source => 'web', p_idempotency_key => 'key-cust-1');
  IF v.user_id <> '11111111-1111-1111-1111-111111111111'::uuid THEN
    RAISE EXCEPTION 'owner mismatch';
  END IF;
  IF v.status::text <> 'open' THEN RAISE EXCEPTION 'status not open'; END IF;
  IF v.ticket_number !~ '^TKT-[0-9]{4}-[0-9]{6,}$' THEN
    RAISE EXCEPTION 'unexpected ticket_number %', v.ticket_number;
  END IF;
  IF v.sla_response_due <> v.created_at + interval '4 hours' THEN
    RAISE EXCEPTION 'sla_response_due mismatch';
  END IF;
  IF v.sla_resolution_due <> v.created_at + interval '24 hours' THEN
    RAISE EXCEPTION 'sla_resolution_due mismatch';
  END IF;
  INSERT INTO _state VALUES ('t3_id', v.id::text) ON CONFLICT (k) DO UPDATE SET val = EXCLUDED.val;
  RAISE NOTICE 'PASS T3 customer create (owner/numbering/SLA)';
END $$;

-- T4: identical replay (same key + payload) returns the original ticket.
DO $$
DECLARE
  v public.service_tickets%ROWTYPE;
  first_id uuid := (SELECT val::uuid FROM _state WHERE k = 't3_id');
BEGIN
  SET app.as002b1_uid = '11111111-1111-1111-1111-111111111111';
  RESET app.as002b1_jwt;
  v := public.create_service_ticket(
    p_title => 'My issue', p_description => 'desc', p_type => 'technical',
    p_priority => 'high', p_source => 'web', p_idempotency_key => 'key-cust-1');
  IF v.id <> first_id THEN RAISE EXCEPTION 'idempotent replay created a second ticket'; END IF;
  RAISE NOTICE 'PASS T4 identical replay returns original';
END $$;

-- T5: same key + changed payload rejected (23505).
DO $$
BEGIN
  SET app.as002b1_uid = '11111111-1111-1111-1111-111111111111';
  RESET app.as002b1_jwt;
  BEGIN
    PERFORM public.create_service_ticket(
      p_title => 'DIFFERENT title', p_type => 'general', p_priority => 'medium',
      p_source => 'web', p_idempotency_key => 'key-cust-1');
    RAISE EXCEPTION 'expected 23505';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'PASS T5 changed payload rejected';
  END;
END $$;

-- T6: idempotency key required (22023).
DO $$
BEGIN
  SET app.as002b1_uid = '11111111-1111-1111-1111-111111111111';
  RESET app.as002b1_jwt;
  BEGIN
    PERFORM public.create_service_ticket(p_title => 'T');
    RAISE EXCEPTION 'expected 22023';
  EXCEPTION WHEN invalid_parameter_value THEN
    RAISE NOTICE 'PASS T6 idempotency key required';
  END;
END $$;

-- T7: invalid priority rejected (22023).
DO $$
BEGIN
  SET app.as002b1_uid = '11111111-1111-1111-1111-111111111111';
  RESET app.as002b1_jwt;
  BEGIN
    PERFORM public.create_service_ticket(
      p_title => 'T', p_priority => 'urgent_typo', p_idempotency_key => 'key-bad-prio');
    RAISE EXCEPTION 'expected 22023';
  EXCEPTION WHEN invalid_parameter_value THEN
    RAISE NOTICE 'PASS T7 invalid priority rejected';
  END;
END $$;

-- T8: authorized machine linkage copies serial_number_raw.
DO $$
DECLARE
  v public.service_tickets%ROWTYPE;
BEGIN
  SET app.as002b1_uid = '11111111-1111-1111-1111-111111111111';
  RESET app.as002b1_jwt;
  v := public.create_service_ticket(
    p_title => 'Machine issue', p_type => 'technical', p_priority => 'medium',
    p_machine_id => 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
    p_idempotency_key => 'key-cust-mach');
  IF v.machine_id <> 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid THEN
    RAISE EXCEPTION 'machine not linked';
  END IF;
  IF v.machine_serial_number <> 'RAW-SN-CUST1' THEN
    RAISE EXCEPTION 'machine serial_number_raw not copied: %', v.machine_serial_number;
  END IF;
  RAISE NOTICE 'PASS T8 authorized machine linkage (serial_number_raw)';
END $$;

-- T9: unauthorized (cross-customer) machine linkage rejects and rolls back create.
DO $$
DECLARE
  before_count bigint;
  after_count bigint;
BEGIN
  SET app.as002b1_uid = '11111111-1111-1111-1111-111111111111';
  RESET app.as002b1_jwt;
  SELECT count(*) INTO before_count FROM public.service_tickets;
  BEGIN
    PERFORM public.create_service_ticket(
      p_title => 'Foreign machine', p_type => 'general', p_priority => 'medium',
      p_machine_id => 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2',
      p_idempotency_key => 'key-foreign');
    RAISE EXCEPTION 'expected 42501';
  EXCEPTION WHEN insufficient_privilege THEN
    SELECT count(*) INTO after_count FROM public.service_tickets;
    IF before_count <> after_count THEN RAISE EXCEPTION 'partial ticket left behind'; END IF;
    RAISE NOTICE 'PASS T9 unauthorized machine linkage rolls back';
  END;
END $$;

-- T10: durable audit evidence written atomically with the actual actor.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.ticket_governance_audit a
    WHERE a.action = 'ticket_created' AND a.details->>'idempotency_key' = 'key-cust-mach'
      AND a.actor_id = '11111111-1111-1111-1111-111111111111'::uuid
  ) THEN
    RAISE EXCEPTION 'missing ticket_created audit';
  END IF;
  RAISE NOTICE 'PASS T10 durable audit evidence';
END $$;

-- T11: staff (admin) self-create preserved.
DO $$
DECLARE
  v public.service_tickets%ROWTYPE;
BEGIN
  SET app.as002b1_uid = '66666666-6666-6666-6666-666666666666';
  RESET app.as002b1_jwt;
  v := public.create_service_ticket(
    p_title => 'Staff issue', p_category => 'support', p_idempotency_key => 'key-admin-1');
  IF v.user_id <> '66666666-6666-6666-6666-666666666666'::uuid THEN
    RAISE EXCEPTION 'staff owner mismatch';
  END IF;
  RAISE NOTICE 'PASS T11 staff create preserved';
END $$;

-- T12: no PUBLIC / anon EXECUTE access.
DO $$
DECLARE
  sig text := 'public.create_service_ticket(text,text,text,text,text,text,text,text,text,uuid,text,text,text,jsonb,uuid,uuid,uuid,text,uuid,text)';
BEGIN
  IF has_function_privilege('anon', sig, 'EXECUTE') THEN
    RAISE EXCEPTION 'anon unexpectedly has EXECUTE';
  END IF;
  IF NOT has_function_privilege('authenticated', sig, 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated missing EXECUTE';
  END IF;
  RAISE NOTICE 'PASS T12 least-privilege grants';
END $$;

-- T13: admin on-behalf-of customer — owner = customer, actor = admin.
DO $$
DECLARE
  v public.service_tickets%ROWTYPE;
BEGIN
  SET app.as002b1_uid = '66666666-6666-6666-6666-666666666666';
  RESET app.as002b1_jwt;
  v := public.create_service_ticket(
    p_title => 'On behalf', p_idempotency_key => 'key-ob-1',
    p_on_behalf_of_customer_id => '11111111-1111-1111-1111-111111111111');
  IF v.user_id <> '11111111-1111-1111-1111-111111111111'::uuid THEN
    RAISE EXCEPTION 'on-behalf owner mismatch';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.ticket_governance_audit a
    WHERE a.ticket_id = v.id AND a.actor_id = '66666666-6666-6666-6666-666666666666'::uuid
      AND (a.details->>'on_behalf_of')::boolean IS TRUE
  ) THEN
    RAISE EXCEPTION 'on-behalf audit actor/flag wrong';
  END IF;
  RAISE NOTICE 'PASS T13 admin on-behalf (actor vs owner distinct)';
END $$;

-- T14: customer on-behalf denied (42501).
DO $$
BEGIN
  SET app.as002b1_uid = '11111111-1111-1111-1111-111111111111';
  RESET app.as002b1_jwt;
  BEGIN
    PERFORM public.create_service_ticket(
      p_title => 'X', p_idempotency_key => 'key-ob-cust',
      p_on_behalf_of_customer_id => '22222222-2222-2222-2222-222222222222');
    RAISE EXCEPTION 'expected 42501';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS T14 customer on-behalf denied';
  END;
END $$;

-- T15: technician on-behalf denied (42501).
DO $$
BEGIN
  SET app.as002b1_uid = '33333333-3333-3333-3333-333333333333';
  RESET app.as002b1_jwt;
  BEGIN
    PERFORM public.create_service_ticket(
      p_title => 'X', p_idempotency_key => 'key-ob-tech',
      p_on_behalf_of_customer_id => '11111111-1111-1111-1111-111111111111');
    RAISE EXCEPTION 'expected 42501';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS T15 technician on-behalf denied';
  END;
END $$;

-- T16: admin on-behalf with a machine NOT owned by the target customer rejected.
DO $$
DECLARE
  before_count bigint; after_count bigint;
BEGIN
  SET app.as002b1_uid = '66666666-6666-6666-6666-666666666666';
  RESET app.as002b1_jwt;
  SELECT count(*) INTO before_count FROM public.service_tickets;
  BEGIN
    PERFORM public.create_service_ticket(
      p_title => 'X', p_machine_id => 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
      p_idempotency_key => 'key-ob-mach-bad',
      p_on_behalf_of_customer_id => '22222222-2222-2222-2222-222222222222');
    RAISE EXCEPTION 'expected 42501';
  EXCEPTION WHEN insufficient_privilege THEN
    SELECT count(*) INTO after_count FROM public.service_tickets;
    IF before_count <> after_count THEN RAISE EXCEPTION 'partial ticket left behind'; END IF;
    RAISE NOTICE 'PASS T16 on-behalf cross-customer machine rejected';
  END;
END $$;

-- T17: admin on-behalf with the target customer's own machine succeeds.
DO $$
DECLARE
  v public.service_tickets%ROWTYPE;
BEGIN
  SET app.as002b1_uid = '66666666-6666-6666-6666-666666666666';
  RESET app.as002b1_jwt;
  v := public.create_service_ticket(
    p_title => 'On behalf machine', p_machine_id => 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2',
    p_idempotency_key => 'key-ob-mach-ok',
    p_on_behalf_of_customer_id => '22222222-2222-2222-2222-222222222222');
  IF v.machine_id <> 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2'::uuid THEN
    RAISE EXCEPTION 'on-behalf machine not linked';
  END IF;
  RAISE NOTICE 'PASS T17 on-behalf own-machine linkage';
END $$;

-- T18: different actors using the same key stay independent.
DO $$
DECLARE
  n bigint;
BEGIN
  SET app.as002b1_uid = '11111111-1111-1111-1111-111111111111';
  RESET app.as002b1_jwt;
  PERFORM public.create_service_ticket(p_title => 'A', p_idempotency_key => 'key-shared');
  SET app.as002b1_uid = '22222222-2222-2222-2222-222222222222';
  PERFORM public.create_service_ticket(p_title => 'B', p_idempotency_key => 'key-shared');
  SELECT count(*) INTO n FROM public.service_tickets WHERE creation_idempotency_key = 'key-shared';
  IF n <> 2 THEN RAISE EXCEPTION 'actor-scoped idempotency violated: %', n; END IF;
  RAISE NOTICE 'PASS T18 different actors independent';
END $$;

-- T19: same actor reusing a key with a changed target customer rejects.
DO $$
BEGIN
  SET app.as002b1_uid = '66666666-6666-6666-6666-666666666666';
  RESET app.as002b1_jwt;
  BEGIN
    PERFORM public.create_service_ticket(
      p_title => 'On behalf', p_idempotency_key => 'key-ob-1',
      p_on_behalf_of_customer_id => '22222222-2222-2222-2222-222222222222');
    RAISE EXCEPTION 'expected 23505';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'PASS T19 changed target customer rejected';
  END;
END $$;
