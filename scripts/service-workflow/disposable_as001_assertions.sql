INSERT INTO public.service_tickets (id, ticket_number, user_id, title, assigned_to) VALUES
('00000000-0000-0000-0000-000000000001','S1','11111111-1111-1111-1111-111111111111','A','33333333-3333-3333-3333-333333333333'),
('00000000-0000-0000-0000-000000000002','S2','22222222-2222-2222-2222-222222222222','B',NULL);
INSERT INTO public.ticket_messages (ticket_id, author_id, message, is_internal_note, attachments) VALUES
('00000000-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333333','Public',false,'[{"storage_path":"00000000-0000-0000-0000-000000000001/public.png"}]'),
('00000000-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333333','Private',true,'[{"storage_path":"00000000-0000-0000-0000-000000000001/private.png"}]');
INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES
('ticket-attachments','00000000-0000-0000-0000-000000000001/public.png','33333333-3333-3333-3333-333333333333'),
('ticket-attachments','00000000-0000-0000-0000-000000000001/private.png','33333333-3333-3333-3333-333333333333'),
('machine-photos','11111111-1111-1111-1111-111111111111/plate.png','11111111-1111-1111-1111-111111111111'),
('unrelated-bucket','preserved.png',NULL);
INSERT INTO public.shield_approvals VALUES (1);

CREATE FUNCTION public.test_assert(test_name text, passed boolean) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF passed IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL %', test_name; END IF;
  RAISE NOTICE 'PASS %', test_name;
END;
$$;
SET ROLE authenticated;
SET app.b1_uid = '11111111-1111-1111-1111-111111111111';
SELECT public.test_assert('customer sees only own ticket', (SELECT count(*)=1 AND min(title)='A' FROM public.service_tickets));
SELECT public.test_assert('customer sees public note only', (SELECT count(*)=1 AND min(message)='Public' FROM public.ticket_messages));
SELECT public.test_assert('customer sees public attachment only', (SELECT count(*)=1 AND min(name) LIKE '%/public.png' FROM storage.objects WHERE bucket_id='ticket-attachments'));
SELECT public.test_assert('customer retains own machine photo', (SELECT count(*)=1 FROM storage.objects WHERE bucket_id='machine-photos'));
SELECT public.test_assert('customer is not approval administrator', admin_private.as001_is_admin() IS FALSE);
SELECT public.test_assert('customer cannot read Shield decisions', (SELECT count(*)=0 FROM public.shield_approvals));
DO $$
BEGIN
  BEGIN
    INSERT INTO public.ticket_messages(ticket_id,author_id,message,attachments)
    VALUES ('00000000-0000-0000-0000-000000000001',auth.uid(),'Republish',
            '[{"storage_path":"00000000-0000-0000-0000-000000000001/private.png"}]');
    RAISE EXCEPTION 'customer republished confidential attachment';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS confidential attachment cannot be republished by customer';
  END;
  BEGIN
    INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES
      ('ticket-attachments','00000000-0000-0000-0000-000000000002/other.png',auth.uid()::text);
    RAISE EXCEPTION 'customer uploaded to another ticket';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS cross-ticket upload denied';
  END;
  BEGIN
    UPDATE public.service_tickets SET status='closed' WHERE title='A';
    RAISE EXCEPTION 'customer changed protected workflow state';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS direct protected workflow update denied';
  END;
END;
$$;
SET app.b1_uid = '33333333-3333-3333-3333-333333333333';
SELECT public.test_assert('assigned technician sees assigned ticket and notes', (SELECT count(*)=1 FROM public.service_tickets) AND (SELECT count(*)=2 FROM public.ticket_messages));
SET app.b1_uid = '44444444-4444-4444-4444-444444444444';
SELECT public.test_assert('unassigned technician sees no tickets or evidence', (SELECT count(*)=0 FROM public.service_tickets) AND (SELECT count(*)=0 FROM storage.objects WHERE bucket_id='ticket-attachments'));
SET app.b1_uid = '66666666-6666-6666-6666-666666666666';
SELECT public.test_assert('administrator role is resolved from profile', admin_private.as001_is_admin() AND (SELECT count(*)=1 FROM public.shield_approvals));
SELECT public.test_assert('administrator cannot use Shield mutable approval authority', NOT has_table_privilege(current_user,'public.shield_approvals','INSERT'));
SET request.jwt.claims = '{"is_anonymous":true}';
SELECT public.test_assert('anonymous session cannot inherit admin profile access', admin_private.as001_is_admin() IS FALSE AND (SELECT count(*)=0 FROM public.service_tickets));
RESET ROLE;
SET ROLE anon;
SELECT public.test_assert('anonymous role denied service tables', NOT has_table_privilege(current_user,'public.service_tickets','SELECT') AND NOT has_table_privilege(current_user,'public.shield_approvals','SELECT'));
SELECT public.test_assert('anonymous media denied without affecting unrelated bucket', (SELECT count(*)=0 FROM storage.objects WHERE bucket_id IN ('ticket-attachments','machine-photos','service-visit-photos')) AND (SELECT count(*)=1 FROM storage.objects WHERE bucket_id='unrelated-bucket'));
RESET ROLE;

SET ROLE authenticated;
SET request.jwt.claims = '{}';
SET app.b1_uid = '11111111-1111-1111-1111-111111111111';
DO $$
BEGIN
  BEGIN
    PERFORM public.confirm_warranty_sale('00000000-0000-0000-0000-000000000001','AL-1');
    RAISE EXCEPTION 'customer confirmed warranty sale';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS customer cannot confirm warranty sale';
  END;
END;
$$;
SET app.b1_uid = '77777777-7777-7777-7777-777777777777';
SELECT public.test_assert('sales can confirm production-shaped warranty',
  (SELECT sale_confirmed AND duration_months=12 AND status='active'
   FROM public.confirm_warranty_sale('00000000-0000-0000-0000-000000000001','AL-1')));
SET app.b1_uid = '66666666-6666-6666-6666-666666666666';
SELECT public.test_assert('admin retry preserves the original sales actor',
  (SELECT sale_confirmed_by='77777777-7777-7777-7777-777777777777'
   FROM public.confirm_warranty_sale('00000000-0000-0000-0000-000000000001','AL-1')));
RESET ROLE;
SET ROLE anon;
SELECT public.test_assert('anonymous warranty confirmation RPC denied',
  NOT has_function_privilege(current_user, 'public.confirm_warranty_sale(uuid,text,integer)', 'EXECUTE'));
RESET ROLE;

INSERT INTO public.service_contracts VALUES
('00000000-0000-0000-0000-000000000010','11111111-1111-1111-1111-111111111111'),
('00000000-0000-0000-0000-000000000020','22222222-2222-2222-2222-222222222222');
INSERT INTO public.service_visits VALUES
('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000010',
 ARRAY['00000000-0000-0000-0000-000000000011/photo.png','legacy.png',
       '00000000-0000-0000-0000-000000000021/photo.png']),
('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000020',
 ARRAY['00000000-0000-0000-0000-000000000021/photo.png']);
INSERT INTO storage.objects(bucket_id,name) VALUES
('service-visit-photos','00000000-0000-0000-0000-000000000011/photo.png'),
('service-visit-photos','00000000-0000-0000-0000-000000000021/photo.png'),
('service-visit-photos','legacy.png');
SET ROLE authenticated;
SET request.jwt.claims = '{}';
SET app.b1_uid = '11111111-1111-1111-1111-111111111111';
SELECT public.test_assert('visit owner sees only their own scoped visit photo',
  (SELECT count(*)=1 AND min(name) LIKE '%011/photo.png' FROM storage.objects WHERE bucket_id='service-visit-photos'));
DO $$
BEGIN
  BEGIN
    INSERT INTO storage.objects(bucket_id,name)
    VALUES ('service-visit-photos','00000000-0000-0000-0000-000000000011/upload.png');
    RAISE EXCEPTION 'customer used admin visit upload path';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS visit owner cannot upload as administrator';
  END;
END;
$$;
SET app.b1_uid = '66666666-6666-6666-6666-666666666666';
SELECT public.test_assert('administrator can recover linked legacy visit photo',
  (SELECT count(*)=1 FROM storage.objects WHERE bucket_id='service-visit-photos' AND name='legacy.png'));
INSERT INTO storage.objects(bucket_id,name)
VALUES ('service-visit-photos','00000000-0000-0000-0000-000000000011/upload.png');
DO $$
BEGIN
  BEGIN
    INSERT INTO storage.objects(bucket_id,name)
    VALUES ('service-visit-photos','unbound/upload.png');
    RAISE EXCEPTION 'admin created unbound visit upload';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS administrator cannot upload outside a valid visit';
  END;
END;
$$;
RESET ROLE;
SELECT public.test_assert('administrator upload succeeds in validated visit scope',
  (SELECT count(*)=1 FROM storage.objects
   WHERE bucket_id='service-visit-photos' AND name='00000000-0000-0000-0000-000000000011/upload.png'));


UPDATE public.service_tickets SET machine_id = '00000000-0000-0000-0000-000000000031' WHERE title = 'A';
SET ROLE authenticated;
SET request.jwt.claims = '{}';
SET app.b1_uid = '77777777-7777-7777-7777-777777777777';
SELECT public.test_assert('sales confirms warranty for a customer with no existing asset',
  (SELECT sale_confirmed FROM public.confirm_warranty_sale('00000000-0000-0000-0000-000000000002','AL-2')));
SELECT public.test_assert('sales does not become machine owner', (SELECT count(*)=0 FROM public.machines));
SET app.b1_uid = '11111111-1111-1111-1111-111111111111';
SELECT public.test_assert('warranty trigger synchronizes both machines under customer ownership',
  (SELECT count(*)=2 AND bool_and(warranty_valid AND warranty_expiry = (CURRENT_DATE + interval '12 months')::date)
   FROM public.machines));
SELECT public.test_assert('customer ticket keeps the original machine relationship',
  (SELECT st.machine_id=m.id FROM public.service_tickets st JOIN public.machines m ON m.id=st.machine_id WHERE st.title='A'));
SELECT public.test_assert('customer sees both own warranty rows',
  (SELECT count(*)=2 FROM public.warranty_registrations));
SET app.b1_uid = '22222222-2222-2222-2222-222222222222';
SELECT public.test_assert('unrelated customer sees neither machine nor warranty',
  (SELECT count(*)=0 FROM public.machines) AND (SELECT count(*)=0 FROM public.warranty_registrations));
SET app.b1_uid = '55555555-5555-5555-5555-555555555555';
SELECT public.test_assert('legacy support can read tickets but not owner-only assets or warranties',
  (SELECT count(*)=2 FROM public.service_tickets)
  AND (SELECT count(*)=0 FROM public.machines)
  AND (SELECT count(*)=0 FROM public.warranty_registrations));
RESET ROLE;


-- Capture the existing profile roles, without inventing reception/parts/manager grants.
SET request.jwt.claims = '{}';
SET ROLE authenticated;
\pset format unaligned
\pset tuples_only on
SELECT format('SET app.b1_uid = %L; SELECT %L, (SELECT count(*) FROM public.service_tickets), (SELECT count(*) FROM public.ticket_messages WHERE is_internal_note), (SELECT count(*) FROM public.machines), (SELECT count(*) FROM public.warranty_registrations), (SELECT count(*) FROM storage.objects WHERE bucket_id = ''ticket-attachments''), (SELECT count(*) FROM public.shield_approvals);', u, label)
FROM (VALUES
  ('machine owner','11111111-1111-1111-1111-111111111111'),
  ('unrelated customer','22222222-2222-2222-2222-222222222222'),
  ('sales employee','77777777-7777-7777-7777-777777777777'),
  ('assigned technician','33333333-3333-3333-3333-333333333333'),
  ('unassigned technician','44444444-4444-4444-4444-444444444444'),
  ('legacy support','55555555-5555-5555-5555-555555555555'),
  ('administrator','66666666-6666-6666-6666-666666666666')
) actors(label,u)
\gexec
RESET ROLE;


SELECT public.test_assert('only three service buckets become private',
  (SELECT count(*)=3 AND bool_and(NOT public) FROM storage.buckets
   WHERE id IN ('ticket-attachments','machine-photos','service-visit-photos'))
  AND (SELECT public FROM storage.buckets WHERE id='unrelated-bucket'));
SET ROLE anon;
SELECT public.test_assert('anonymous cannot execute governed ticket updates',
  NOT has_function_privilege(current_user,'public.govern_ticket_assign(uuid,uuid,text,uuid)','EXECUTE')
  AND NOT has_function_privilege(current_user,'public.govern_ticket_transition(uuid,text,text,text,uuid)','EXECUTE'));
RESET ROLE;
