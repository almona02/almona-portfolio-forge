"""Construct a single rollback-only SQL battery. All fixture IDs/serials are unique.
No commit, cleanup DELETE, trigger changes, or external Auth/API calls.
"""
import json
import re
from uuid import UUID

EXPECTED = [
    'fixture-profiles-and-role-readback','sales-owner-register','authoritative-owner-center-audit',
    'same-key-retry','actor-scoped-recovery','different-actor-no-receipt','changed-payload-denied',
    'same-party-check','support-list','cross-center-generic-serial','cross-center-list-denied',
    'foreign-party-denied','expected-employee-mismatch','customer-denied','technician-denied',
    'no-membership-denied','inactive-center-denied','anonymous-auth-denied','anon-role-denied',
    'service-role-rpc-denied','same-serial-denied','legacy-serial-denied','legacy-rpc-collision-denied',
    'legacy-direct-collision-denied','legacy-owner-visibility','legacy-staff-search-excludes-b3',
    'raw-b3-browser-hidden','service-role-marker-denied','machine-update-denied',
    'history-delete-denied','audit-update-denied','legacy-ticket-link-denied','legacy-quote-link-denied',
    'legacy-coverage-link-denied','legacy-event-link-denied','legacy-case-link-denied',
    'negative-attempts-no-side-effects','support-operator-register','admin-register',
    'separator-advisory-distinct','revoked-retry-denied','revoked-recovery-denied',
    'scoped-final-records',
]

def q(x): return "'" + str(x).replace("'", "''") + "'"

def validate(tag,ids):
    if not re.fullmatch(r'B3STG-[A-F0-9]{32}',tag) or len(ids)!=13 or len(set(ids))!=13:
        raise ValueError('invalid fixture scope')
    if any(str(UUID(i))!=i for i in ids): raise ValueError('noncanonical fixture UUID')

def residue_sql(tag,ids):
    validate(tag,ids)
    allids=','.join(q(i) for i in ids)
    users=','.join(q(i) for i in ids[:7])
    centers=','.join(q(i) for i in ids[7:10])
    parties=','.join(q(i) for i in ids[10:12])
    return f"""SELECT
      NOT EXISTS(SELECT 1 FROM auth.users WHERE id IN ({users}) OR email LIKE {q(tag.lower()+'%')})
      AND NOT EXISTS(SELECT 1 FROM public.profiles WHERE id IN ({users}))
      AND NOT EXISTS(SELECT 1 FROM public.service_centers WHERE id IN ({centers}) OR slug LIKE {q(tag.lower()+'%')})
      AND NOT EXISTS(SELECT 1 FROM public.service_center_memberships WHERE service_center_id IN ({centers}) OR profile_id IN ({users}))
      AND NOT EXISTS(SELECT 1 FROM public.service_center_membership_events WHERE service_center_id IN ({centers}) OR profile_id IN ({users}) OR actor_id IN ({users}))
      AND NOT EXISTS(SELECT 1 FROM public.service_customer_parties WHERE id IN ({parties}) OR service_center_id IN ({centers}))
      AND NOT EXISTS(SELECT 1 FROM public.service_customer_party_audit a WHERE to_jsonb(a)->>'party_id' IN ({parties}) OR to_jsonb(a)->>'actor_id' IN ({users}))
      AND NOT EXISTS(SELECT 1 FROM public.machines WHERE id IN ({allids}) OR as002b3_center_id IN ({centers})
        OR serial_number LIKE {q(tag+'%')} OR serial_number_raw LIKE {q(tag+'%')} OR serial_canonical LIKE {q(tag+'%')})
      AND NOT EXISTS(SELECT 1 FROM public.asset_party_relationship WHERE party_id IN ({parties}) OR service_center_id IN ({centers}) OR created_by_employee_id IN ({users}) OR idempotency_key LIKE {q(tag+'%')})
      AND NOT EXISTS(SELECT 1 FROM public.asset_party_relationship_audit WHERE actor_id IN ({users}) OR details->>'service_center_id' IN ({centers}))
      AND NOT EXISTS(SELECT 1 FROM admin_private.as002b3_serial_reservation WHERE serial_key LIKE {q(tag+'%')} OR serial_key LIKE {q(tag.replace('-','')+'%')})
      AND NOT EXISTS(SELECT 1 FROM public.admin_audit_log WHERE actor_id IN ({users}));"""

def acceptance_sql(tag,ids):
    validate(tag,ids)
    sales,support,admin,other,customer,tech,nomem,c1,c2,c3,p1,p2,legacy=ids
    serial=tag+'-A'; legacyserial=tag+'-LEGACY'
    firstkey=tag+'-first'
    statements=[]
    names=[]
    def add(s): statements.append(s)
    def check(name,expr):
        names.append(name)
        add(f"IF ({expr}) IS DISTINCT FROM true THEN RAISE EXCEPTION 'assertion {name}' USING ERRCODE='P0001'; END IF;")
    def actor(user,role='authenticated',anonymous=False):
        claims=json.dumps({'sub':user,'role':role,'is_anonymous':anonymous},separators=(',',':'))
        return f"""RESET ROLE;
        PERFORM set_config('request.jwt.claim.sub',{q(user)},true);
        PERFORM set_config('request.jwt.claim.role',{q(role)},true);
        PERFORM set_config('request.jwt.claims',{q(claims)},true);
        PERFORM set_config('request.jwt.claim',{q(claims)},true);
        SET LOCAL ROLE {role};"""
    def reg(user=sales,ser=serial,key=firstkey,center=c1,party=p1,expected=None,model='Synthetic DC',relationship='owner'):
        return f"public.register_service_customer_asset({q(center)},{q(party)},'Synthetic B3',{q(model)},{q(ser)},{q(relationship)},{q(key)},{q(expected or user)},'2026-12-01','2026-12-02','2027-12-01')"
    def deny(name,sql,state,user=None,role='authenticated',anonymous=False,message=None):
        # Success raises a DIFFERENT exception. Unexpected SQLSTATE propagates.
        names.append(name)
        setup=actor(user,role,anonymous) if user else 'RESET ROLE;'
        cond=f"IF SQLERRM <> {q(message)} THEN RAISE; END IF;" if message else ''
        add(f"""{setup}
        BEGIN {sql}; RAISE EXCEPTION 'unexpected success: {name}' USING ERRCODE='P0001';
        EXCEPTION WHEN SQLSTATE {q(state)} THEN {cond if cond else 'NULL;'} END;
        RESET ROLE;""")
    def count_expr():
        return f"""jsonb_build_array(
           (SELECT count(*) FROM public.machines WHERE as002b3_center_id IN ({q(c1)},{q(c2)},{q(c3)}) OR id={q(legacy)} OR serial_number LIKE {q(tag+'%')}),
           (SELECT count(*) FROM public.asset_party_relationship WHERE service_center_id IN ({q(c1)},{q(c2)},{q(c3)})),
           (SELECT count(*) FROM public.asset_party_relationship_audit WHERE actor_id IN ({','.join(map(q,ids[:7]))})),
           (SELECT count(*) FROM admin_private.as002b3_serial_reservation WHERE serial_key LIKE {q(tag+'%')} OR serial_key LIKE {q(tag.replace('-','')+'%')}),
           (SELECT count(*) FROM auth.users WHERE id IN ({','.join(map(q,ids[:7]))})))"""
    for i,(uid,role) in enumerate(zip(ids[:7],['sales_rep','support','admin','support','customer','technician','sales_rep'])):
        email=f'{tag.lower()}-{i}@example.invalid'
        add(f"""INSERT INTO auth.users(id,aud,role,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
          VALUES({q(uid)},'authenticated','authenticated',{q(email)},'{{"provider":"email","providers":["email"]}}','{{}}',now(),now());
          UPDATE public.profiles SET role={q(role)} WHERE id={q(uid)};""")
    check(EXPECTED[0]," AND ".join(f"EXISTS(SELECT 1 FROM public.profiles WHERE id={q(uid)} AND role::text={q(role)})" for uid,role in zip(ids[:7],['sales_rep','support','admin','support','customer','technician','sales_rep'])))
    add(f"""INSERT INTO public.service_centers(id,name,slug,is_active) VALUES
    ({q(c1)},'Synthetic B3 A',{q(tag.lower()+'-a')},true),({q(c2)},'Synthetic B3 B',{q(tag.lower()+'-b')},true),({q(c3)},'Synthetic B3 inactive',{q(tag.lower()+'-c')},false);
    INSERT INTO public.service_center_memberships(service_center_id,profile_id,status,granted_by) VALUES
    ({q(c1)},{q(sales)},'active',{q(admin)}),({q(c1)},{q(support)},'active',{q(admin)}),
    ({q(c1)},{q(admin)},'active',{q(admin)}),({q(c2)},{q(other)},'active',{q(admin)}),({q(c3)},{q(sales)},'active',{q(admin)}),
    ({q(c1)},{q(customer)},'active',{q(admin)}),({q(c1)},{q(tech)},'active',{q(admin)});
    INSERT INTO public.service_customer_parties(id,service_center_id,customer_type,display_name,created_by_employee_id) VALUES
      ({q(p1)},{q(c1)},'company','Synthetic B3 A',{q(admin)}),({q(p2)},{q(c2)},'company','Synthetic B3 B',{q(admin)});
    INSERT INTO public.machines(id,name,model,serial_number,owner_id) VALUES
      ({q(legacy)},'Synthetic legacy','DC',{q(legacyserial)},{q(customer)});
    before_counts:={count_expr()};
    {actor(sales)} a:={reg()}; RESET ROLE;
    mid:=(a->>'machine_id')::uuid; rid:=(a->>'relationship_id')::uuid;""")
    check('sales-owner-register',"mid IS NOT NULL AND rid IS NOT NULL AND a->>'relationship_type'='owner'")
    check('authoritative-owner-center-audit',f"""EXISTS(SELECT 1 FROM public.machines m JOIN public.asset_party_relationship r ON r.machine_id=m.id
       JOIN public.asset_party_relationship_audit h ON h.relationship_id=r.id
       JOIN admin_private.as002b3_serial_reservation rs ON rs.account_free_machine_id=m.id
       WHERE m.id=mid AND r.id=rid AND m.owner_id IS NULL AND m.warranty_valid=false AND m.as002b3_center_id={q(c1)}
       AND r.party_id={q(p1)} AND r.created_by_employee_id={q(sales)} AND h.actor_id={q(sales)}
       AND h.actor_role='sales_rep' AND h.action='registered' AND rs.serial_key={q(serial)} AND NOT rs.legacy_seen)
       AND {count_expr()}=jsonb_build_array((before_counts->>0)::int+1,(before_counts->>1)::int+1,(before_counts->>2)::int+1,(before_counts->>3)::int+1,(before_counts->>4)::int)""")
    add(f"snapshot:={count_expr()}; {actor(sales)} b:={reg()}; RESET ROLE;")
    check('same-key-retry',f"b=a AND {count_expr()}=snapshot")
    add(f"{actor(sales)} b:=public.get_service_asset_registration({q(firstkey)}); RESET ROLE;")
    check('actor-scoped-recovery','b=a')
    add(f"{actor(support)} b:=public.get_service_asset_registration({q(firstkey)}); RESET ROLE;")
    check('different-actor-no-receipt','b IS NULL')
    deny('changed-payload-denied','PERFORM '+reg(model='changed'),'PT409',sales)
    add(f"{actor(support)} b:=public.check_service_asset_serial({q(c1)},{q(p1)},{q(serial)}); RESET ROLE;")
    check('same-party-check',"b->>'state'='existing' AND b->'asset'=a")
    add(f"{actor(support)} b:=public.list_service_customer_assets({q(c1)},{q(p1)}); RESET ROLE;")
    check('support-list','b=jsonb_build_array(a)')
    add(f"{actor(other)} b:=public.check_service_asset_serial({q(c2)},{q(p2)},{q(serial)}); RESET ROLE;")
    check('cross-center-generic-serial',"b->>'state'='review_required' AND (b-'state'-'advisory')='{}'::jsonb")
    deny('cross-center-list-denied',f"PERFORM public.list_service_customer_assets({q(c1)},{q(p1)})",'42501',other)
    deny('foreign-party-denied','PERFORM '+reg(party=p2),'P0002',sales)
    deny('expected-employee-mismatch','PERFORM '+reg(expected=support),'42501',sales)
    for name,user in [('customer-denied',customer),('technician-denied',tech),('no-membership-denied',nomem)]:
        deny(name,'PERFORM '+reg(user=user,key=tag+'-denied',ser=tag+'-D'),'42501',user)
    deny('inactive-center-denied','PERFORM '+reg(center=c3),'42501',sales)
    deny('anonymous-auth-denied','PERFORM '+reg(),'42501',sales,anonymous=True)
    deny('anon-role-denied','PERFORM '+reg(),'42501',sales,role='anon')
    deny('service-role-rpc-denied','PERFORM '+reg(),'42501',sales,role='service_role')
    deny('same-serial-denied','PERFORM '+reg(user=support,key=tag+'-collision'),'PT409',support)
    deny('legacy-serial-denied','PERFORM '+reg(ser=legacyserial,key=tag+'-collision-legacy'),'PT409',sales)
    deny('legacy-rpc-collision-denied',f"PERFORM public.register_machine_identity('Synthetic legacy','DC',{q(serial)},p_brand=>'Synthetic B3')",'PT409',customer)
    deny('legacy-direct-collision-denied',f"INSERT INTO public.machines(name,model,serial_number,owner_id) VALUES('Synthetic','DC',{q(serial)},{q(customer)})",'PT409',customer)
    add(f"{actor(customer)} SELECT count(*) INTO n FROM public.machines WHERE id={q(legacy)} AND owner_id=auth.uid(); RESET ROLE;")
    check('legacy-owner-visibility','n=1')
    add(f"{actor(other)} b:=public.machine_duplicate_detect({q(serial)},'Synthetic B3'); RESET ROLE;")
    check('legacy-staff-search-excludes-b3',"jsonb_array_length(b->'staff_matches')=0")
    add(f"{actor(other)} SELECT count(*) INTO n FROM public.machines WHERE id=mid; RESET ROLE;")
    check('raw-b3-browser-hidden','n=0')
    deny('service-role-marker-denied',f"INSERT INTO public.machines(name,model,serial_number,as002b3_center_id) VALUES('Synthetic','DC',{q(tag+'-ILLEGAL')},{q(c1)})",'42501',sales,role='service_role')
    deny('machine-update-denied',"UPDATE public.machines SET name='bad' WHERE id=mid",'42501',message='Account-free machine changes are not enabled')
    deny('history-delete-denied',"DELETE FROM public.asset_party_relationship WHERE id=rid",'42501',message='Asset relationship history is immutable in AS-002B3')
    deny('audit-update-denied',"UPDATE public.asset_party_relationship_audit SET actor_role='admin' WHERE relationship_id=rid",'42501',message='Asset relationship history is immutable in AS-002B3')
    for name,table,col in [
        ('legacy-ticket-link-denied','service_tickets','machine_id'),('legacy-quote-link-denied','quotes','machine_id'),
        ('legacy-coverage-link-denied','service_machine_coverages','machine_id'),('legacy-event-link-denied','machine_identity_events','machine_id'),
        ('legacy-case-link-denied','machine_duplicate_cases','candidate_machine_id')]:
        deny(name,f'INSERT INTO public.{table}({col}) VALUES(mid)','42501',message='Account-free machine linkage is not enabled in this workflow')
    check('negative-attempts-no-side-effects',f"{count_expr()}=snapshot")
    add(f"{actor(support)} b:={reg(user=support,ser=tag+'-SUP',key=tag+'-support',relationship='operator')}; RESET ROLE;")
    check('support-operator-register',"b->>'relationship_type'='operator' AND EXISTS(SELECT 1 FROM public.asset_party_relationship_audit WHERE relationship_id=(b->>'relationship_id')::uuid AND actor_role='support')")
    add(f"{actor(admin)} b:={reg(user=admin,ser=tag+'-ADMIN',key=tag+'-admin')}; RESET ROLE;")
    check('admin-register',"EXISTS(SELECT 1 FROM public.asset_party_relationship_audit WHERE relationship_id=(b->>'relationship_id')::uuid AND actor_role='admin')")
    add(f"{actor(sales)} b:={reg(ser=serial.replace('-',''),key=tag+'-similar')}; RESET ROLE;")
    check('separator-advisory-distinct',"b->>'identity_review_status'='duplicate_review' AND (b->>'machine_id')::uuid<>mid")
    add(f"UPDATE public.service_center_memberships SET status='revoked',revoked_at=now(),revoked_by={q(admin)} WHERE profile_id={q(sales)} AND service_center_id={q(c1)};")
    deny('revoked-retry-denied','PERFORM '+reg(),'42501',sales)
    deny('revoked-recovery-denied',f"PERFORM public.get_service_asset_registration({q(firstkey)})",'42501',sales)
    check('scoped-final-records',f"{count_expr()}=jsonb_build_array((before_counts->>0)::int+4,(before_counts->>1)::int+4,(before_counts->>2)::int+4,(before_counts->>3)::int+4,(before_counts->>4)::int)")
    if names!=EXPECTED: raise ValueError('assertion inventory mismatch')
    return ("BEGIN; SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;\n"
            "DO $b3stg$ DECLARE a jsonb; b jsonb; before_counts jsonb; snapshot jsonb; mid uuid; rid uuid; n integer; BEGIN\n"+
            "\n".join(statements)+"\nRESET ROLE; END $b3stg$;\nROLLBACK;\n"+
            "\n".join("SELECT "+q('PASS '+name)+";" for name in names)+"\nSELECT 'ROLLBACK COMPLETE';\n")
