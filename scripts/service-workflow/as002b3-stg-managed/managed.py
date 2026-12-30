#!/usr/bin/env python3
"""One-time hosted staging qualification; retain immutable synthetic records.
No migrations, deletes, secret logging, production target, or release authority.
"""
from __future__ import annotations
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import base64
import hashlib
import json
import os
import re
import secrets
import sys
import threading
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, build_opener, HTTPRedirectHandler
from uuid import UUID, uuid4

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE.parent/'as002b3-staging-qualification'))
import qualify as b3
OUT = ROOT/'.artifacts/as002b3-stg-managed'
PARENT = '41a2f708dee6ee88b918234815417a4d31969d13'
SQL_RUN = 52171633658
SQL_ARTIFACT = 18001195616
SQL_DIGEST = '44eceb13d0d985cc0ccea94ccc19e267928940e3e2e10bfe8d305360ba40c4e1'
CATALOG = '59a76abf0cd5ee86eec51c78a772006a7739059f5c61cb6b999042dec8fb403a'
LABEL = 'as002b3-staging-managed'
FILES = {'.github/workflows/as002b3-stg-managed.yml'} | {
    'scripts/service-workflow/as002b3-stg-managed/'+x
    for x in ('managed.py','test-managed.py','assertion-inventory.txt')}
NAMES = (HERE/'assertion-inventory.txt').read_text().splitlines()
LIMITS = dict(users=7, centers=3, parties=2, memberships=7,
              machines=6, relationships=6, audits=6, reservations=6,
              profiles=7, identities=7, subscriptions=7, legacy_events=0, legacy_cases=0)
EXPECTED = dict(users=7, centers=3, parties=2, memberships=7,
                machines=3, relationships=3, audits=3, reservations=3,
                profiles=7, identities=7, subscriptions=7, legacy_events=0, legacy_cases=0)
ROLES = ['sales_rep','support','admin','support','customer','technician','sales_rep']
require = b3.require
q = b3.q

def write(name, value):
    OUT.mkdir(parents=True,exist_ok=True)
    (OUT/name).write_text(json.dumps(value,sort_keys=True,indent=2)+'\n',encoding='utf-8')

def packet(verdict, **details):
    write('packet.json',dict(verdict=verdict,release_authority='NONE',candidate_sha=os.getenv('CANDIDATE_SHA',''),**details))
    print(verdict, flush=True)

def identity():
    sha=os.getenv('CANDIDATE_SHA','')
    require(re.fullmatch('[0-9a-f]{40}',sha) and os.getenv('GITHUB_ACTIONS')=='true'
            and os.getenv('GITHUB_EVENT_NAME')=='pull_request' and os.getenv('GITHUB_REPOSITORY')==b3.REPO,'workflow identity')
    event=json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text())
    pr=event.get('pull_request',{}); h=pr.get('head',{}); base=pr.get('base',{})
    require(event.get('action')=='labeled' and event.get('label',{}).get('name')==LABEL
            and pr.get('number')==197 and pr.get('draft') is True and pr.get('state')=='open'
            and not pr.get('merged') and h.get('sha')==sha and h.get('ref')==b3.BRANCH
            and h.get('repo',{}).get('full_name')==b3.REPO and base.get('ref')=='main'
            and base.get('sha')==b3.BASE and base.get('repo',{}).get('full_name')==b3.REPO,'event identity')
    require(b3.cmd(['git','rev-parse','HEAD'])==sha and b3.digest(b3.MIG.read_bytes())==b3.MIG_HASH,'checkout or migration mismatch')
    return sha

def gate_record(sha):
    return dict(sha=sha,parent=PARENT,delta=sorted(FILES),sql_run=SQL_RUN,sql_artifact=SQL_ARTIFACT,artifact_digest=SQL_DIGEST,catalog_sha256=CATALOG)

def evidence_ok(run,artifact):
    return (run.get('id')==SQL_RUN and run.get('head_sha')==PARENT and run.get('status')=='completed'
        and run.get('conclusion')=='success' and run.get('path')=='.github/workflows/as002b3-staging-qualification.yml'
        and artifact.get('id')==SQL_ARTIFACT and artifact.get('name')=='as002b3-staging-qualification-evidence'
        and artifact.get('expired') is False and artifact.get('digest')=='sha256:'+SQL_DIGEST
        and artifact.get('workflow_run',{}).get('id')==SQL_RUN
        and artifact.get('workflow_run',{}).get('head_sha')==PARENT)

def gate():
    sha=identity()
    b3.cmd(['git','merge-base','--is-ancestor',PARENT,sha])
    delta=b3.cmd(['git','diff','--name-status','--no-renames',PARENT,sha]).splitlines()
    require(len(delta)==len(FILES) and set(delta)=={'A\t'+x for x in FILES},'unexpected managed delta')
    def gh(path): return json.loads(b3.cmd(['gh','api',f'repos/{b3.REPO}/'+path]))
    live=gh('pulls/197')
    require(live.get('state')=='open' and live.get('draft') is True and live.get('merged') is False
            and live['head']['sha']==sha and live['head']['repo']['full_name']==b3.REPO
            and live['head']['ref']==b3.BRANCH and live['base']['sha']==b3.BASE and live['base']['ref']=='main','live PR changed')
    run=gh(f'actions/runs/{SQL_RUN}')
    artifact=gh(f'actions/artifacts/{SQL_ARTIFACT}')
    require(evidence_ok(run,artifact),'SQL qualification identity mismatch')
    runs=gh(f'actions/runs?head_sha={sha}&event=pull_request&per_page=100')
    statuses=gh(f'commits/{sha}/status?per_page=100')
    require(runs.get('total_count',101)<=100 and statuses.get('sha')==sha and statuses.get('total_count',101)<=100,'CI pagination or SHA mismatch')
    write('ci-runs.json',{'workflow_runs':[{k:r.get(k) for k in ('id','name','head_sha','run_number','run_attempt','status','conclusion')} for r in runs['workflow_runs']]})
    write('ci-statuses.json',{'statuses':[{k:s.get(k) for k in ('context','state')} for s in statuses['statuses']]})
    sys.path.insert(0,str(HERE.parent/'as002b2-production-qualification'))
    from ci_evidence import check
    require(check(OUT/'ci-runs.json',OUT/'ci-statuses.json',sha)=='GO','CI not green')
    write('gate.json',gate_record(sha))
    packet('NO-GO',stage='gate only; hosted checks not executed')

def approval(raw,sha):
    try: a=json.loads(raw)
    except (ValueError,TypeError): raise b3.Stop('missing or invalid managed approval') from None
    require(isinstance(a,dict),'approval object required')
    tag=a.get('namespace')
    require(isinstance(tag,str) and re.fullmatch(r'b3managed-[a-f0-9]{32}',tag),'invalid namespace')
    expected=dict(repository=b3.REPO,pr=197,candidate_sha=sha,staging_ref=b3.REF,
                  scope='AS-002B3-STG-MANAGED',sql_run=SQL_RUN,sql_artifact=SQL_ARTIFACT,
                  catalog_sha256=CATALOG,namespace=tag,retain_immutable_synthetic_records=True,
                  max_records=LIMITS)
    require(type(a.get('pr')) is int and type(a.get('sql_run')) is int and type(a.get('sql_artifact')) is int
            and a.get('retain_immutable_synthetic_records') is True and type(a.get('max_records')) is dict
            and all(type(x) is int for x in a['max_records'].values()) and a==expected,'approval scope mismatch')
    return tag

def uuid(value):
    require(isinstance(value,str),'UUID type')
    try: actual=str(UUID(value))
    except ValueError: raise b3.Stop('UUID invalid') from None
    require(actual==value,'UUID not canonical')
    return actual

def jwt_claims(token):
    try:
        parts=token.split('.'); require(len(parts)==3,'JWT format')
        raw=parts[1]; return json.loads(base64.urlsafe_b64decode(raw+'='*(-len(raw)%4)))
    except (ValueError,TypeError,AttributeError): raise b3.Stop('JWT format') from None

def key_ok(token,role):
    claims=jwt_claims(token)
    return claims.get('ref')==b3.REF and claims.get('role')==role

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None

class API:
    def __init__(self,origin,anon,service):
        require(origin==f'https://{b3.REF}.supabase.co' and key_ok(anon,'anon') and key_ok(service,'service_role'),'staging API key role/ref mismatch')
        self.origin=origin; self.anon=anon; self.service=service
        self.opener=build_opener(NoRedirect())
    def call(self,path,body=None,token=None,method=None,admin=False):
        require(path.startswith(('/auth/v1/','/rest/v1/')) and not path.startswith('//'),'API path')
        key=self.service if admin else self.anon
        headers={'apikey':key,'Authorization':'Bearer '+(token or key),'Content-Type':'application/json','Accept':'application/json'}
        data=None if body is None else json.dumps(body).encode()
        req=Request(self.origin+path,data=data,headers=headers,method=method or ('POST' if data is not None else 'GET'))
        try:
            with self.opener.open(req,timeout=15) as r: status=r.status; raw=r.read(1048577)
        except HTTPError as e:
            status=e.code; raw=e.read(1048577)
        except (URLError,TimeoutError,OSError):
            raise b3.Stop('API transport failure; outcome may be unknown') from None
        require(len(raw)<=1048576,'API response too large')
        try: value=json.loads(raw) if raw else None
        except ValueError: raise b3.Stop('API malformed response') from None
        return status,value
    def rpc(self,name,body,token=None,admin=False):
        return self.call('/rest/v1/rpc/'+name,body,token,admin=admin)

def ok(r): return 200<=r[0]<300
def denied(r,code):
    return r[0] in {'42501':(401,403),'PT409':(409,)}.get(code,()) and isinstance(r[1],dict) and r[1].get('code')==code

def foreign_party_response(r):
    # PostgREST maps P0* (other than P0001) to HTTP 500. This one
    # business denial has a pinned SQLSTATE and message in the frozen B3 body.
    # Never treat arbitrary server errors as authorization success.
    status, body = r
    code = body.get('code') if isinstance(body,dict) else None
    message_matches = isinstance(body,dict) and body.get('message')=='Customer party not found'
    result = dict(http_status=status if type(status) is int and 100<=status<=599 else None,
                  sqlstate=code if isinstance(code,str) and re.fullmatch(r'[A-Z0-9]{5}',code) else None,
                  expected_message=message_matches)
    return result, type(status) is int and status==500 and code=='P0002' and message_matches

def auth_rejected(r,codes):
    return r[0] in (400,401,403,422) and isinstance(r[1],dict) and r[1].get('error_code',r[1].get('code')) in codes

def session(r,uid):
    require(ok(r) and isinstance(r[1],dict),'Auth session unavailable')
    v=r[1]; access=v.get('access_token'); refresh=v.get('refresh_token')
    require(isinstance(access,str) and isinstance(refresh,str) and refresh and v.get('user',{}).get('id')==uid,'Auth session incomplete')
    c=jwt_claims(access)
    require(c.get('sub')==uid and c.get('role')=='authenticated' and c.get('is_anonymous') is False,'Auth identity mismatch')
    return access,refresh

def parallel(calls):
    barrier=threading.Barrier(len(calls),timeout=10)
    def dispatch(f): barrier.wait(); return f()
    with ThreadPoolExecutor(max_workers=len(calls)) as ex:
        return list(ex.map(dispatch,calls))

class Checks:
    def __init__(self): self.results=[]
    def check(self,name,condition):
        require(name in NAMES and name not in [x['name'] for x in self.results],'assertion inventory error')
        self.results.append({'name':name,'pass':bool(condition)})
        write('assertions.json',self.results)
        print(('PASS ' if condition else 'FAIL ')+name,flush=True)
        require(condition,'assertion failed: '+name)
    def complete(self):
        return len(self.results)==len(NAMES) and {x['name'] for x in self.results}==set(NAMES) and all(x['pass'] for x in self.results)

def sql_list(values):
    return ','.join(q(v) for v in values) or 'NULL'

def plan(tag):
    return dict(tag=tag, emails=[f'{tag}-{i}@example.invalid' for i in range(7)],
                centers=[str(uuid4()) for _ in range(3)], parties=[str(uuid4()) for _ in range(2)],
                slugs=[tag+'-'+x for x in 'abc'],serials=[tag.upper()+'-'+x for x in ('RETRY','RACE','OP')])

def users(db,p):
    value=json.loads(db.read("SELECT coalesce(jsonb_object_agg(email,id),'{}'::jsonb) FROM auth.users WHERE email IN ("+sql_list(p['emails'])+");"))
    require(isinstance(value,dict) and set(value)<=set(p['emails']),'invalid synthetic user inventory')
    return {email:uuid(uid) for email,uid in value.items()}

def scope(db,p):
    ids=sql_list(users(db,p).values()); centers=sql_list(p['centers']); parties=sql_list(p['parties'])
    serials=sql_list(p['serials']); prefix=q(p['tag'].upper()+'-%')
    machine=f"(as002b3_center_id IN ({centers}) OR serial_number LIKE {prefix} OR serial_canonical IN ({serials}))"
    mid=f"SELECT id FROM public.machines WHERE {machine}"
    conditions={
      'users':('auth.users',f'id IN ({ids})'),
      'profiles':('public.profiles',f'id IN ({ids})'),
      'identities':('auth.identities',f'user_id IN ({ids})'),
      'subscriptions':('public.subscriptions',f'user_id IN ({ids})'),
      'centers':('public.service_centers',f"id IN ({centers}) OR slug IN ({sql_list(p['slugs'])})"),
      'parties':('public.service_customer_parties',f'id IN ({parties}) OR service_center_id IN ({centers})'),
      'memberships':('public.service_center_memberships',f'service_center_id IN ({centers}) OR profile_id IN ({ids})'),
      'machines':('public.machines',machine),
      'relationships':('public.asset_party_relationship',f'service_center_id IN ({centers}) OR machine_id IN ({mid}) OR created_by_employee_id IN ({ids})'),
      'audits':('public.asset_party_relationship_audit',f'actor_id IN ({ids}) OR relationship_id IN (SELECT id FROM public.asset_party_relationship WHERE machine_id IN ({mid}))'),
      'reservations':('admin_private.as002b3_serial_reservation',f'serial_key LIKE {prefix} OR account_free_machine_id IN ({mid})'),
      'legacy_events':('public.machine_identity_events',f'actor_id IN ({ids}) OR machine_id IN ({mid})'),
      'legacy_cases':('public.machine_duplicate_cases',f'created_by IN ({ids}) OR candidate_machine_id IN ({mid})'),
    }
    sql='SELECT jsonb_build_object('+','.join(q(k)+f',(SELECT count(*) FROM {t} WHERE {w})' for k,(t,w) in conditions.items())+');'
    result=json.loads(db.read(sql))
    require(isinstance(result,dict) and set(result)==set(LIMITS) and all(type(v) is int and v>=0 for v in result.values()),'scope result invalid')
    return result

def within(counts): return set(counts)==set(LIMITS) and all(type(v) is int and 0<=v<=LIMITS[k] for k,v in counts.items())

def provision(db,p,ids):
    c1,c2,c3=p['centers']; p1,p2=p['parties']; sales,support,admin,other,customer,tech,nomem=ids
    statements=['BEGIN;']
    for uid,role in zip(ids,ROLES):
        statements.append(f"UPDATE public.profiles SET role={q(role)} WHERE id={q(uid)};")
    for i,c in enumerate(p['centers']):
        statements.append(f"INSERT INTO public.service_centers(id,name,slug,is_active) VALUES({q(c)},{q('Synthetic '+p['tag'])},{q(p['slugs'][i])},{str(i!=2).lower()});")
    for c,u in [(c1,sales),(c1,support),(c1,admin),(c2,other),(c3,sales),(c1,customer),(c1,tech)]:
        statements.append(f"INSERT INTO public.service_center_memberships(service_center_id,profile_id,status,granted_by) VALUES({q(c)},{q(u)},'active',{q(admin)});")
    for party,c in [(p1,c1),(p2,c2)]:
        statements.append(f"INSERT INTO public.service_customer_parties(id,service_center_id,customer_type,display_name,created_by_employee_id) VALUES({q(party)},{q(c)},'company',{q('Synthetic '+p['tag'])},{q(admin)});")
    db.sql('\n'.join(statements+['COMMIT;']))
    db.check(' AND '.join(f"EXISTS(SELECT 1 FROM public.profiles WHERE id={q(u)} AND role::text={q(r)})" for u,r in zip(ids,ROLES)),'role provisioning')

def registration(p,uid,serial=0,key='retry',center=0,party=0,relationship='owner'):
    return dict(p_center=p['centers'][center],p_party=p['parties'][party],p_brand='Synthetic B3',p_model='Synthetic DC',
        p_serial=p['serials'][serial],p_relationship_type=relationship,p_key=p['tag']+'-'+key,p_expected_employee=uid)

def receipt(r,relationship):
    require(ok(r) and isinstance(r[1],dict) and r[1].get('relationship_type')==relationship,'registration receipt invalid')
    uuid(r[1].get('machine_id')); uuid(r[1].get('relationship_id'))
    return r[1]

def asset_snapshot(db,p,rec):
    # Exact synthetic record only. Compare full rows in memory; never upload
    # response messages, record contents or customer data.
    mid=q(uuid(rec['machine_id'])); rid=q(uuid(rec['relationship_id']))
    center=q(uuid(p['centers'][0])); party=q(uuid(p['parties'][0]))
    rows=json.loads(db.read(f"""SELECT jsonb_build_object(
      'machine',(SELECT to_jsonb(m) FROM public.machines m WHERE m.id={mid} AND m.as002b3_center_id={center}),
      'relationship',(SELECT to_jsonb(r) FROM public.asset_party_relationship r WHERE r.id={rid} AND r.machine_id={mid} AND r.service_center_id={center} AND r.party_id={party}),
      'audits',(SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.id),'[]'::jsonb) FROM public.asset_party_relationship_audit h WHERE h.relationship_id={rid}),
      'reservations',(SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.serial_key),'[]'::jsonb) FROM admin_private.as002b3_serial_reservation s WHERE s.account_free_machine_id={mid}));"""))
    require(isinstance(rows,dict) and set(rows)=={'machine','relationship','audits','reservations'}
            and isinstance(rows['machine'],dict) and isinstance(rows['relationship'],dict)
            and isinstance(rows['audits'],list) and len(rows['audits'])==1
            and isinstance(rows['reservations'],list) and len(rows['reservations'])==1,
            'synthetic asset snapshot incomplete')
    return b3.digest(b3.canonical(rows))

def foreign_party_probe(db,api,p,employee,token,rec):
    evidence=dict(http_status=None,sqlstate=None,expected_message=False,
                  response_matches=False,scope_unchanged=None,asset_rows_unchanged=None)
    write('foreign-party-evidence.json',evidence)
    before=scope(db,p); rows=asset_snapshot(db,p,rec)
    # Use a fresh logical registration rather than relying on a key or serial
    # that has already committed. The foreign party is the only invalid field.
    body=registration(p,employee,serial=1,key='foreign-party',party=1)
    result=api.rpc('register_service_customer_asset',body,token)
    safe,matched=foreign_party_response(result)
    evidence.update(safe,response_matches=matched)
    write('foreign-party-evidence.json',evidence)
    evidence['scope_unchanged']=scope(db,p)==before
    evidence['asset_rows_unchanged']=asset_snapshot(db,p,rec)==rows
    write('foreign-party-evidence.json',evidence)
    return matched and evidence['scope_unchanged'] and evidence['asset_rows_unchanged']

def retired_db(db,p):
    ids=sql_list(users(db,p).values()); cs=sql_list(p['centers'])
    db.sql(f"""BEGIN;
    UPDATE public.service_center_memberships SET status='revoked',revoked_at=now(),revoked_by=granted_by
      WHERE service_center_id IN ({cs}) AND profile_id IN ({ids}) AND status='active';
    UPDATE public.service_centers SET is_active=false WHERE id IN ({cs}) AND slug IN ({sql_list(p['slugs'])});
    COMMIT;""")
    return ids

def retire(db,api,p,tokens,check,expected_success):
    # Attempt each independent containment action even if another fails.
    errors=[]; captured={}
    try: captured=users(db,p)
    except Exception: errors.append('identity inventory unavailable')
    try: retired_db(db,p)
    except Exception: errors.append('database retirement failed')
    try:
        ids=sql_list(users(db,p).values()); db.sql(f"UPDATE public.profiles SET role='customer' WHERE id IN ({ids});")
    except Exception: errors.append('profile demotion failed')
    for token in tokens:
        try:
            r=api.call('/auth/v1/logout?scope=global',token=token,method='POST')
            # Already invalid access tokens may report a specific Auth rejection.
            if not (ok(r) or auth_rejected(r,{'bad_jwt','session_not_found','session_expired','user_banned'})): errors.append('logout rejected')
        except Exception: errors.append('logout unavailable')
    for uid in captured.values():
        try:
            r=api.call('/auth/v1/admin/users/'+uid,{'ban_duration':'87600h'},method='PUT',admin=True)
            if not ok(r): errors.append('ban rejected')
        except Exception: errors.append('ban unavailable')
    try:
        captured=users(db,p); ids=sql_list(captured.values()); cs=sql_list(p['centers'])
        flags=dict(
          centers=db.read(f"SELECT NOT EXISTS(SELECT 1 FROM public.service_centers WHERE id IN ({cs}) AND is_active);")=='t',
          memberships=db.read(f"SELECT NOT EXISTS(SELECT 1 FROM public.service_center_memberships WHERE (service_center_id IN ({cs}) OR profile_id IN ({ids})) AND status='active');")=='t',
          roles=db.read(f"SELECT NOT EXISTS(SELECT 1 FROM public.profiles WHERE id IN ({ids}) AND role::text<>'customer');")=='t',
          banned=db.read(f"SELECT NOT EXISTS(SELECT 1 FROM auth.users WHERE id IN ({ids}) AND (banned_until IS NULL OR banned_until<=now()));")=='t',
          refresh=db.read(f"SELECT NOT EXISTS(SELECT 1 FROM auth.refresh_tokens WHERE user_id IN ({ids}) AND revoked IS DISTINCT FROM true);")=='t')
        counts=scope(db,p)
        flags['profiles']=db.read(f"SELECT count(*)={len(captured)} FROM public.profiles WHERE id IN ({ids});")=='t'
        flags['identities']=db.read(f"SELECT count(*)={len(captured)} FROM auth.identities WHERE user_id IN ({ids});")=='t'
        flags['subscriptions']=db.read(f"SELECT count(*)={len(captured)} FROM public.subscriptions WHERE user_id IN ({ids});")=='t'
        write('retirement.json',dict(flags=flags,counts=counts,users=captured,errors=errors))
        require(not errors and all(flags.values()) and within(counts),'retirement incomplete; manual containment required')
        if expected_success:
            for name,k in [('retirement.centers-inactive','centers'),('retirement.roles-demoted','roles'),('retirement.auth-banned','banned'),('retirement.refresh-revoked','refresh')]:
                check.check(name,flags[k])
            check.check('retirement.retained-records',counts==EXPECTED)
    except Exception:
        write('containment-status.json',{'required':True,'errors':errors or ['verification failed'],'namespace':p['tag']})
        raise

def execute(db,api,p):
    ck=Checks(); tokens=[]; success=False; started=False
    write('fixture-plan.json',dict(p,limits=LIMITS,expected=EXPECTED,retention='no deletes; retire synthetic identities and centers'))
    initial=scope(db,p)
    write('initial-scope.json',initial)
    require(initial=={k:0 for k in LIMITS},'namespace occupied; never resume')
    try:
        settings=api.call('/auth/v1/settings')
        ck.check('auth.settings',ok(settings) and isinstance(settings[1],dict) and settings[1].get('external',{}).get('anonymous_users') is False)
        started=True
        password=secrets.token_urlsafe(32)+'!aA1'
        for email in p['emails']:
            r=api.call('/auth/v1/admin/users',{'email':email,'password':password,'email_confirm':True},admin=True)
            require(ok(r) and isinstance(r[1],dict) and r[1].get('email')==email,'synthetic user creation failed')
            uuid(r[1].get('id'))
        captured=users(db,p); ck.check('auth.user-creation',set(captured)==set(p['emails']) and len(set(captured.values()))==7)
        ids=[captured[e] for e in p['emails']]
        for email,uid in zip(p['emails'],ids):
            r=api.call('/auth/v1/token?grant_type=password',{'email':email,'password':password})
            access,refresh=session(r,uid); tokens.append(access)
        ck.check('auth.password-login',len(tokens)==7)
        # Refresh last issued session; retain both access tokens for logout.
        old=tokens[-1]
        access,new_refresh=session(api.call('/auth/v1/token?grant_type=refresh_token',{'refresh_token':refresh}),ids[-1])
        tokens[-1]=access; tokens.append(old)
        ck.check('auth.refresh',bool(new_refresh))
        ck.check('auth.wrong-password',auth_rejected(api.call('/auth/v1/token?grant_type=password',{'email':p['emails'][0],'password':password+'wrong'}),{'invalid_credentials'}))
        r=api.rpc('get_service_asset_registration',{'p_key':p['tag']+'-invalid'},'invalid.jwt.token')
        ck.check('auth.invalid-token',r[0]==401 and isinstance(r[1],dict) and r[1].get('code') in ('PGRST301','PGRST303'))
        provision(db,p,ids)
        ck.check('fixture.roles',True)
        before=scope(db,p); ck.check('fixture.vacant-assets',all(before[k]==0 for k in ('machines','relationships','audits','reservations')))
        sales,support,admin,other,customer,tech,nomem=ids
        rs=registration(p,sales)
        def reg(body,t): return api.rpc('register_service_customer_asset',body,t)
        def recovery(t): return api.rpc('get_service_asset_registration',{'p_key':rs['p_key']},t)
        def listing(t): return api.rpc('list_service_customer_assets',{'p_center':p['centers'][0],'p_party':p['parties'][0]},t)
        def serial_check(t,c=0,party=0): return api.rpc('check_service_asset_serial',{'p_center':p['centers'][c],'p_party':p['parties'][party],'p_serial':p['serials'][0]},t)
        completed=parallel([lambda:reg(rs,tokens[0]) for _ in range(6)])
        a=receipt(completed[0],'owner')
        ck.check('registration.six-retries',all(ok(r) and r[1]==a for r in completed))
        ck.check('registration.receipt',a['machine_id']!=a['relationship_id'])
        first=scope(db,p)
        require(first==dict(EXPECTED,machines=1,relationships=1,audits=1,reservations=1),'first committed scope mismatch')
        ck.check('registration.changed-payload',denied(reg(dict(rs,p_model='changed'),tokens[0]),'PT409'))
        ck.check('registration.recovery',ok(r:=recovery(tokens[0])) and r[1]==a)
        ck.check('registration.other-actor',ok(r:=recovery(tokens[1])) and r[1] is None)
        ck.check('registration.support-list',ok(r:=listing(tokens[1])) and r[1]==[a])
        ck.check('registration.same-party-check',ok(r:=serial_check(tokens[1])) and r[1]=={'state':'existing','asset':a})
        ck.check('registration.cross-center-check',ok(r:=serial_check(tokens[3],1,1)) and isinstance(r[1],dict) and r[1].get('state')=='review_required' and set(r[1])=={'state','advisory'})
        ck.check('registration.cross-center-list',denied(listing(tokens[3]),'42501'))
        ck.check('registration.foreign-party',foreign_party_probe(db,api,p,sales,tokens[0],a))
        ck.check('registration.expected-employee',denied(reg(dict(rs,p_expected_employee=support),tokens[0]),'42501'))
        for name,i in [('customer',4),('technician',5),('no-membership',6)]:
            ck.check('registration.'+name,denied(reg(registration(p,ids[i]),tokens[i]),'42501'))
        ck.check('registration.inactive-center',denied(reg(registration(p,sales,center=2),tokens[0]),'42501'))
        ck.check('registration.anon-role',denied(api.rpc('register_service_customer_asset',rs),'42501'))
        ck.check('registration.service-role',denied(api.rpc('register_service_customer_asset',rs,admin=True),'42501'))
        ck.check('registration.raw-machine-hidden',ok(r:=api.call('/rest/v1/machines?'+urlencode({'id':'eq.'+a['machine_id'],'select':'id'}),token=tokens[3])) and r[1]==[])
        for k,table in [('relationship','asset_party_relationship'),('audit','asset_party_relationship_audit')]:
            ck.check('registration.private-'+k,denied(api.call('/rest/v1/'+table+'?select=id&limit=1',token=tokens[0]),'42501'))
        ck.check('registration.negative-no-side-effects',scope(db,p)==first)
        race=parallel([lambda:reg(registration(p,sales,1,'race-sales'),tokens[0]),lambda:reg(registration(p,support,1,'race-support'),tokens[1])])
        winners=[r for r in race if ok(r)]
        ck.check('registration.competing-serial',len(winners)==1 and sum(denied(r,'PT409') for r in race)==1)
        winner=receipt(winners[0],'owner')
        require(scope(db,p)==dict(EXPECTED,machines=2,relationships=2,audits=2,reservations=2),'competing scope mismatch')
        op=receipt(reg(registration(p,support,2,'operator',relationship='operator'),tokens[1]),'operator')
        ck.check('registration.operator',op['relationship_type']=='operator')
        require(scope(db,p)==EXPECTED,'operator scope mismatch')
        legacy=parallel([lambda:reg(rs,tokens[0]),lambda:api.rpc('register_machine_identity',dict(p_name='Synthetic',p_model='DC',p_serial_raw=p['serials'][0],p_brand='Synthetic B3'),tokens[4])])
        ck.check('registration.legacy-collision',ok(legacy[0]) and legacy[0][1]==a and denied(legacy[1],'PT409'))
        c1=q(p['centers'][0]); party=q(p['parties'][0])
        actor_winner=sales if ok(race[0]) else support
        authority=[]
        for rec,actor in [(a,sales),(winner,actor_winner),(op,support)]:
            role=ROLES[ids.index(actor)]
            authority.append(f"EXISTS(SELECT 1 FROM public.machines m JOIN public.asset_party_relationship r ON r.machine_id=m.id JOIN public.asset_party_relationship_audit h ON h.relationship_id=r.id JOIN admin_private.as002b3_serial_reservation s ON s.account_free_machine_id=m.id WHERE m.id={q(rec['machine_id'])} AND r.id={q(rec['relationship_id'])} AND m.owner_id IS NULL AND m.warranty_valid=false AND m.as002b3_center_id={c1} AND r.service_center_id={c1} AND r.party_id={party} AND r.created_by_employee_id={q(actor)} AND r.relationship_type={q(rec['relationship_type'])} AND h.actor_id={q(actor)} AND h.actor_role={q(role)} AND h.action='registered' AND s.serial_key=m.serial_canonical AND NOT s.legacy_seen)")
        ck.check('retention.authority',db.read('SELECT '+' AND '.join(authority)+';')=='t')
        ck.check('retention.counts',scope(db,p)==EXPECTED)
        db.sql(f"UPDATE public.service_center_memberships SET status='revoked',revoked_at=now(),revoked_by={q(admin)} WHERE service_center_id={c1} AND profile_id={q(sales)} AND status='active';")
        ck.check('retirement.membership-revoked',db.read(f"SELECT count(*)=1 FROM public.service_center_memberships WHERE service_center_id={c1} AND profile_id={q(sales)} AND status='revoked';")=='t')
        ck.check('retirement.existing-token-denied',denied(recovery(tokens[0]),'42501') and denied(reg(rs,tokens[0]),'42501'))
        success=True
    finally:
        if started: retire(db,api,p,tokens,ck,success)
    require(ck.complete(),'incomplete assertion inventory')
    return ck

def run():
    sha=identity()
    require(json.loads((OUT/'gate.json').read_text())==gate_record(sha),'gate evidence mismatch')
    tag=approval(os.getenv('MANAGED_APPROVAL'),sha)
    env=b3.target_env(os.getenv('STAGING_DB_URL',''),os.getenv('STAGING_API_URL',''))
    # Do not pass Auth keys or approval to libpq.
    for k in ('ANON_KEY','SERVICE_ROLE_KEY','MANAGED_APPROVAL'): env.pop(k,None)
    api=API(os.environ['STAGING_API_URL'],os.environ['ANON_KEY'],os.environ['SERVICE_ROLE_KEY'])
    with b3.staging_root_ca() as ca:
        env['PGSSLROOTCERT']=ca
        db=b3.DB(env); b3.verify_connection(db)
        snap=b3.preflight(db)
        require(snap['state']=='recorded-verified-skip' and b3.digest(b3.canonical(snap['catalog']))==CATALOG,'live catalog not the reviewed post-SQL state')
        write('target.json',dict(staging_ref=b3.REF,tls='verify-full',catalog_sha256=CATALOG,ledger=snap['ledger']))
        checks=execute(db,api,plan(tag))
        b3.verify_catalog(db)
        require(b3.digest(b3.canonical(db.inventory()))==CATALOG,'catalog changed during test')
        packet('MANAGED_SCOPED_QUALIFIED',assertions=len(checks.results),retention=EXPECTED,scope='hosted password Auth/PostgREST, committed same-key and B3 competing serial; no production authority')

if __name__=='__main__':
    try:
        require(len(sys.argv)==2 and sys.argv[1] in ('gate','run'),'command required')
        {'gate':gate,'run':run}[sys.argv[1]]()
    except b3.Stop:
        packet('NO-GO',stage='qualification stopped; inspect scoped evidence and fixture-plan if present')
        sys.exit(1)
    except Exception:
        packet('NO-GO',stage='unexpected failure; diagnostic withheld; inspect scoped evidence')
        sys.exit(1)
