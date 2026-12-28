#!/usr/bin/env python3
"""Offline tests only. No HTTP, psql, credentials, or connected DB."""
import base64
import json
import os
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import Mock, patch
from uuid import uuid4
import managed as m

SHA='a'*40
TAG='b3managed-'+'b'*32

def approval():
    return dict(repository=m.b3.REPO,pr=197,candidate_sha=SHA,staging_ref=m.b3.REF,
                scope='AS-002B3-STG-MANAGED',sql_run=m.SQL_RUN,sql_artifact=m.SQL_ARTIFACT,
                catalog_sha256=m.CATALOG,namespace=TAG,retain_immutable_synthetic_records=True,max_records=dict(m.LIMITS))

def evidence():
    return (dict(id=m.SQL_RUN,head_sha=m.PARENT,status='completed',conclusion='success',path='.github/workflows/as002b3-staging-qualification.yml'),
            dict(id=m.SQL_ARTIFACT,name='as002b3-staging-qualification-evidence',expired=False,digest='sha256:'+m.SQL_DIGEST,workflow_run=dict(id=m.SQL_RUN,head_sha=m.PARENT)))

def jwt(claims):
    return 'e30.'+base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip('=')+'.fixture'

class Test(unittest.TestCase):
    def bad(self,value):
        with self.assertRaises(m.b3.Stop): m.approval(json.dumps(value),SHA)
    def test_approved(self): self.assertEqual(m.approval(json.dumps(approval()),SHA),TAG)
    def test_missing_approval(self):
        for v in ('','null','[]','{','{}'):
            with self.subTest(v=v),self.assertRaises(m.b3.Stop): m.approval(v,SHA)
    def test_exact_binding(self):
        for k,v in [('candidate_sha','e'*40),('pr',196),('staging_ref','production'),('catalog_sha256','0'*64),('sql_artifact',5),('sql_run',5),('retain_immutable_synthetic_records',False),('scope','production')]:
            with self.subTest(k=k): self.bad(dict(approval(),**{k:v}))
    def test_bounds(self):
        for v in ([],{},dict(m.LIMITS,machines=7),dict(m.LIMITS,machines=6.0),dict(m.LIMITS,machines=True)):
            with self.subTest(v=v): self.bad(dict(approval(),max_records=v))
    def test_namespace(self):
        for v in (None,[],TAG.upper(),TAG+'extra',"a'; DROP TABLE x;"):
            with self.subTest(v=v): self.bad(dict(approval(),namespace=v))
    def test_sql_evidence(self):
        r,a=evidence(); self.assertTrue(m.evidence_ok(r,a))
        for bad in (dict(a,expired=True),dict(a,digest='sha256:'+'f'*64),dict(a,workflow_run={'id':1}),dict(a,id=1)):
            self.assertFalse(m.evidence_ok(r,bad))
        for bad in (dict(r,status='in_progress'),dict(r,conclusion='failure'),dict(r,head_sha=SHA),dict(r,path='another.yml')):
            self.assertFalse(m.evidence_ok(bad,a))
    def test_keys(self):
        a=jwt({'ref':m.b3.REF,'role':'anon'}); s=jwt({'ref':m.b3.REF,'role':'service_role'})
        self.assertTrue(m.key_ok(a,'anon')); self.assertFalse(m.key_ok(a,'service_role'))
        self.assertIsInstance(m.API('https://'+m.b3.REF+'.supabase.co',a,s),m.API)
        for origin in ('http://'+m.b3.REF+'.supabase.co','https://production.supabase.co','https://'+m.b3.REF+'.supabase.co/'):
            with self.assertRaises(m.b3.Stop): m.API(origin,a,s)
    def test_redirect(self): self.assertIsNone(m.NoRedirect().redirect_request(None,None,302,'',{},'https://other.invalid'))
    def test_plan(self):
        p=m.plan(TAG); self.assertEqual(len(set(p['emails'])),7); self.assertEqual(len(set(p['centers']+p['parties'])),5)
        self.assertTrue(all(x.endswith('@example.invalid') for x in p['emails']))
        self.assertEqual(len(set(p['serials'])),3)
    def test_scope_bounds(self):
        self.assertTrue(m.within(m.EXPECTED)); self.assertTrue(m.within(m.LIMITS))
        for x in (dict(m.LIMITS,machines=7),dict(m.LIMITS,users=-1),dict(m.LIMITS,audits=True),{}):
            self.assertFalse(m.within(x))
    def test_denial(self):
        self.assertTrue(m.denied((403,{'code':'42501'}),'42501'))
        self.assertFalse(m.denied((200,{'code':'42501'}),'42501'))
        self.assertFalse(m.denied((403,{'code':'PGRST301'}),'42501'))
        self.assertFalse(m.denied((403,[]),'42501'))
    def test_auth_rejection(self):
        self.assertTrue(m.auth_rejected((400,{'error_code':'invalid_credentials'}),{'invalid_credentials'}))
        self.assertFalse(m.auth_rejected((500,{'error_code':'invalid_credentials'}),{'invalid_credentials'}))
        self.assertFalse(m.auth_rejected((400,{'message':'wrong'}),{'invalid_credentials'}))
    def test_session(self):
        uid=str(uuid4()); v=dict(user={'id':uid},access_token=jwt({'sub':uid,'role':'authenticated','is_anonymous':False}),refresh_token='refresh')
        self.assertEqual(m.session((200,v),uid)[1],'refresh')
        for bad in (dict(v,refresh_token=''),dict(v,user={'id':str(uuid4())}),dict(v,access_token=jwt({'sub':uid,'role':'authenticated','is_anonymous':True}))):
            with self.assertRaises(m.b3.Stop): m.session((200,bad),uid)
    def test_parallel(self):
        lock=threading.Lock(); workers=set()
        def f():
            with lock: workers.add(threading.get_ident())
            return 1
        self.assertEqual(m.parallel([f]*6),[1]*6); self.assertEqual(len(workers),6)
    def test_receipt(self):
        r={'machine_id':str(uuid4()),'relationship_id':str(uuid4()),'relationship_type':'operator'}
        self.assertEqual(m.receipt((200,r),'operator'),r)
        for v in (dict(r,machine_id=None),dict(r,relationship_type='owner'),{}):
            with self.assertRaises(m.b3.Stop): m.receipt((200,v),'operator')
    def test_users_reject_foreign(self):
        db=Mock(); db.read.return_value=json.dumps({'foreign@example.invalid':str(uuid4())})
        with self.assertRaises(m.b3.Stop): m.users(db,m.plan(TAG))
    def test_scope_query(self):
        db=Mock(); p=m.plan(TAG); ids={p['emails'][0]:str(uuid4())}
        db.read.side_effect=[json.dumps(ids),json.dumps(m.EXPECTED)]
        self.assertEqual(m.scope(db,p),m.EXPECTED)
        sql=db.read.call_args.args[0]
        for s in ('asset_party_relationship','asset_party_relationship_audit','as002b3_serial_reservation',p['centers'][0],p['serials'][0],next(iter(ids.values()))): self.assertIn(s,sql)
    def test_collision_stops_before_api(self):
        db=Mock(); api=Mock()
        with patch.object(m,'write'),patch.object(m,'scope',return_value=dict(m.EXPECTED)):
            with self.assertRaises(m.b3.Stop): m.execute(db,api,m.plan(TAG))
        api.call.assert_not_called()
    def test_missing_approval_before_network(self):
        with tempfile.TemporaryDirectory() as d,patch.object(m,'OUT',Path(d)),patch.object(m,'identity',return_value=SHA),patch.dict(os.environ,{'MANAGED_APPROVAL':''}),patch.object(m,'API') as api,patch.object(m.b3,'DB') as db:
            m.write('gate.json',m.gate_record(SHA))
            with self.assertRaises(m.b3.Stop): m.run()
            api.assert_not_called();db.assert_not_called()
    def test_retire_continues_after_failure(self):
        p=m.plan(TAG); ids={p['emails'][0]:str(uuid4())}; db=Mock(); api=Mock()
        api.call.return_value=(200,{})
        db.read.return_value='t'
        with patch.object(m,'users',return_value=ids),patch.object(m,'retired_db',side_effect=m.b3.Stop('failure')),patch.object(m,'scope',return_value=m.EXPECTED),patch.object(m,'write'):
            with self.assertRaises(m.b3.Stop): m.retire(db,api,p,['token'],Mock(),False)
        self.assertTrue(any('ban_duration' in str(c) for c in api.call.call_args_list))
        self.assertTrue(any('/logout' in str(c) for c in api.call.call_args_list))
        db.sql.assert_called()
    def test_inventory(self):
        self.assertEqual(len(m.NAMES),41); self.assertEqual(len(set(m.NAMES)),41)
        with patch.object(m,'write'):
            c=m.Checks()
            for n in m.NAMES: c.check(n,True)
            self.assertTrue(c.complete())
            with self.assertRaises(m.b3.Stop): c.check(m.NAMES[0],True)
            c=m.Checks()
            with self.assertRaises(m.b3.Stop): c.check(m.NAMES[0],False)
            self.assertFalse(c.complete())
    def test_exact_provision(self):
        p=m.plan(TAG); ids=[str(uuid4()) for _ in range(7)]; db=Mock()
        m.provision(db,p,ids)
        sql=db.sql.call_args.args[0]
        self.assertTrue(sql.startswith('BEGIN;')); self.assertTrue(sql.endswith('COMMIT;'))
        self.assertEqual(sql.count('INSERT INTO public.service_center_memberships'),7)
        self.assertNotIn('DELETE ',sql)
        for uid in ids: self.assertIn(uid,sql)

if __name__=='__main__': unittest.main(verbosity=2)
