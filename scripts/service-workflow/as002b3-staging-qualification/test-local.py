#!/usr/bin/env python3
"""Offline-only tests. Never use a real database, token, network or credentials."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4

import acceptance
import qualify as q

SHA='a'*40
FP='b'*64
API='https://'+q.REF+'.supabase.co'
DIRECT=f'postgresql://postgres:fixture@db.{q.REF}.supabase.co:5432/postgres'
POOL=f'postgresql://postgres.{q.REF}:fixture@aws-0-eu-west-1.pooler.supabase.com:5432/postgres'
PROD='postgresql://postgres:fixture@db.shfsebdncjnncqqnewfj.supabase.co:5432/postgres'
EV={'action':'labeled','label':{'name':'as002b3-staging-qualification'},'pull_request':{
    'number':197,'head':{'sha':SHA,'ref':q.BRANCH,'repo':{'full_name':q.REPO}},
    'base':{'sha':q.BASE,'ref':'main','repo':{'full_name':q.REPO}}}}
APPROVAL={'repository':q.REPO,'pr':197,'candidate_sha':SHA,'staging_ref':q.REF,'catalog_sha256':FP,
          'scope':'AS-002B3-STG','reviewed_privileged_readers_writers_and_trigger_side_effects':True}

class Gates(unittest.TestCase):
    def test_direct(self):
        self.assertEqual(q.target_env(DIRECT,API)['PGHOST'],'db.'+q.REF+'.supabase.co')
    def test_pool(self):
        self.assertEqual(q.target_env(POOL,API)['PGUSER'],'postgres.'+q.REF)
    def test_reject_production(self):
        with self.assertRaises(q.Stop): q.target_env(PROD,API)
    def test_reject_wrong_api(self):
        for url in (API+'/',API+'/rest/v1',API.replace('https','http'),'https://shfsebdncjnncqqnewfj.supabase.co'):
            with self.subTest(url=url),self.assertRaises(q.Stop): q.target_env(DIRECT,url)
    def test_reject_overrides(self):
        for url in (DIRECT+'?host=evil',DIRECT+'?%68ost=evil',DIRECT+'?sslmode=disable',
                    DIRECT+'?sslmode=require&sslmode=verify-full',DIRECT+'?options=-c',
                    DIRECT.replace(':5432',':6543'),DIRECT.replace('/postgres','/other'),
                    DIRECT.replace('.supabase.co','.supabase.co.evil'),
                    DIRECT.replace(':5432',':5432,other'),DIRECT.replace('fixture','fi%0axture'),
                    POOL.replace(q.REF,'shfsebdncjnncqqnewfj'),DIRECT+'#fragment'):
            with self.subTest(url=url),self.assertRaises((q.Stop,ValueError)): q.target_env(url,API)
    def test_environment_isolation(self):
        with patch.dict(os.environ,{'PGHOST':'evil','PGOPTIONS':'-c something','PGSERVICE':'other','PGPASSFILE':'bad',
                                    'STAGING_DB_URL':DIRECT,'PREFLIGHT_APPROVAL':'secret'}):
            env=q.target_env(DIRECT,API)
        self.assertNotIn('PGOPTIONS',env); self.assertNotIn('PGSERVICE',env)
        self.assertNotIn('STAGING_DB_URL',env); self.assertNotIn('PREFLIGHT_APPROVAL',env)
        self.assertEqual(env['PGSSLMODE'],'verify-full'); self.assertEqual(env['PGHOST'],'db.'+q.REF+'.supabase.co')
    def test_no_skip(self):
        with patch.dict(os.environ,{'SKIP_DB_TARGET_VALIDATION':'1'}),self.assertRaises(q.Stop):
            q.target_env(DIRECT,API)
    def test_approval_exact(self):
        self.assertTrue(q.approval_valid(json.dumps(APPROVAL),SHA,FP))
        for key in APPROVAL:
            a=dict(APPROVAL); del a[key]
            self.assertFalse(q.approval_valid(json.dumps(a),SHA,FP),key)
        for updates in ({'pr':197.0},{'reviewed_privileged_readers_writers_and_trigger_side_effects':1},
                        {'catalog_sha256':'c'*64},{'candidate_sha':'c'*40},{'staging_ref':'prod'},{'extra':True}):
            self.assertFalse(q.approval_valid(json.dumps(dict(APPROVAL,**updates)),SHA,FP))
        for a in ('','{}','[]','null','not-json'):
            self.assertFalse(q.approval_valid(a,SHA,FP))
    def test_event_identity(self):
        self.assertTrue(q.event_identity(EV,SHA))
        for changes in ({'action':'opened'},{'label':{'name':'production'}},
                        {'pull_request':dict(EV['pull_request'],number=196)},
                        {'pull_request':dict(EV['pull_request'],head=dict(EV['pull_request']['head'],sha='c'*40))},
                        {'pull_request':dict(EV['pull_request'],head=dict(EV['pull_request']['head'],repo={'full_name':'fork/repo'}))}):
            self.assertFalse(q.event_identity(dict(EV,**changes),SHA))
    def test_exact_migration(self):
        self.assertEqual(q.digest(q.MIG.read_bytes()),q.MIG_HASH)
        self.assertEqual(len(q.function_pins()),12)
        self.assertEqual(set(q.function_pins()),{s.split('(')[0] for s in (*q.PUBLIC,*q.HELPERS,*q.LEGACY)})
    def test_assertion_inventory_and_rollback(self):
        ids=[str(uuid4()) for _ in range(13)]
        tag='B3STG-'+'C'*32
        s=acceptance.acceptance_sql(tag,ids)
        self.assertEqual(len(acceptance.EXPECTED),43)
        self.assertEqual(len(set(acceptance.EXPECTED)),43)
        self.assertEqual(s.count("SELECT 'PASS "),43)
        self.assertEqual(s.count('ROLLBACK;'),1)
        self.assertNotIn('COMMIT;',s)
        self.assertIn("ROLLBACK;\nSELECT 'PASS ",s)
        self.assertIn("SET LOCAL ROLE authenticated;",s)
        self.assertIn("SET LOCAL ROLE anon;",s)
        self.assertIn("SET LOCAL ROLE service_role;",s)
        self.assertIn("EXCEPTION WHEN SQLSTATE 'PT409'",s)
        self.assertIn("EXCEPTION WHEN SQLSTATE '42501'",s)
        residue=acceptance.residue_sql(tag,ids)
        for uid in ids: self.assertIn(uid,residue)
        self.assertIn('admin_private.as002b3_serial_reservation',residue)
        self.assertNotIn('DELETE FROM',residue)
    def test_reject_bad_fixture_scope(self):
        with self.assertRaises(ValueError): acceptance.acceptance_sql('bad',[str(uuid4()) for _ in range(13)])
        with self.assertRaises(ValueError): acceptance.residue_sql('B3STG-'+'C'*32,[str(uuid4()) for _ in range(12)])
    def test_read_only_db_wrapper(self):
        with patch.object(q,'cmd',return_value='t') as c:
            self.assertEqual(q.DB({}).read('SELECT true;'),'t')
            data=c.call_args.kwargs['data']
            self.assertIn('BEGIN READ ONLY;',data); self.assertTrue(data.endswith('ROLLBACK;'))
            self.assertIn('ON_ERROR_STOP=1',c.call_args.args[0])
    def test_failed_check(self):
        for result in ('','f','true','t\nf'):
            with patch.object(q.DB,'read',return_value=result), self.assertRaises(q.Stop): q.DB({}).check('true','test')
    def test_packet_no_go(self):
        with tempfile.TemporaryDirectory() as d, patch.object(q,'OUT',Path(d)):
            q.packet('NO-GO','fixture')
            self.assertEqual(json.loads((Path(d)/'packet.json').read_text())['verdict'],'NO-GO')
    def test_preflight_only_never_applies(self):
        with tempfile.TemporaryDirectory() as d, patch.object(q,'OUT',Path(d)), \
            patch.dict(os.environ,{'MODE_LABEL':'as002b3-staging-preflight','STAGING_DB_URL':DIRECT,'STAGING_API_URL':API}), \
            patch.object(q,'workflow_identity',return_value=(SHA,{'label':{'name':'as002b3-staging-preflight'}})), \
            patch.object(q,'cmd'),patch.object(q,'DB') as db, patch.object(q,'preflight',return_value={'state':'fresh'}):
            q.write('gate.json',{'sha':SHA,'parent':q.PARENT,'base':q.BASE,'delta':sorted(q.FILES),'verdict':'GO'})
            q.run()
            db.return_value.sql.assert_not_called()
            self.assertEqual(json.loads((Path(d)/'packet.json').read_text())['verdict'],'PREFLIGHT_READY')
    def test_missing_approval_no_mutation(self):
        with tempfile.TemporaryDirectory() as d, patch.object(q,'OUT',Path(d)), \
            patch.dict(os.environ,{'MODE_LABEL':'as002b3-staging-qualification','STAGING_DB_URL':DIRECT,'STAGING_API_URL':API,'PREFLIGHT_APPROVAL':''}), \
            patch.object(q,'workflow_identity',return_value=(SHA,{'label':{'name':'as002b3-staging-qualification'}})), \
            patch.object(q,'cmd'),patch.object(q,'DB') as db,patch.object(q,'preflight',return_value={'state':'fresh'}):
            q.write('gate.json',{'sha':SHA,'parent':q.PARENT,'base':q.BASE,'delta':sorted(q.FILES),'verdict':'GO'})
            with self.assertRaises(q.Stop): q.run()
            db.return_value.sql.assert_not_called()
    def test_changed_snapshot_no_mutation(self):
        snap={'state':'fresh'}
        app=dict(APPROVAL,catalog_sha256=q.digest(q.canonical(snap)))
        with tempfile.TemporaryDirectory() as d,patch.object(q,'OUT',Path(d)), \
            patch.dict(os.environ,{'MODE_LABEL':'as002b3-staging-qualification','STAGING_DB_URL':DIRECT,'STAGING_API_URL':API,'PREFLIGHT_APPROVAL':json.dumps(app)}), \
            patch.object(q,'workflow_identity',return_value=(SHA,{'label':{'name':'as002b3-staging-qualification'}})), \
            patch.object(q,'cmd'),patch.object(q,'DB') as db,patch.object(q,'preflight',side_effect=[snap,{'state':'drift'}]):
            q.write('gate.json',{'sha':SHA,'parent':q.PARENT,'base':q.BASE,'delta':sorted(q.FILES),'verdict':'GO'})
            with self.assertRaises(q.Stop): q.run()
            db.return_value.sql.assert_not_called()

    def exercise_run(self, state, bad_results=False):
        from unittest.mock import MagicMock
        snap={'state':state,'legacy_function_metadata':{'a':1,'b':2}}
        approval=dict(APPROVAL,catalog_sha256=q.digest(q.canonical(snap)))
        db=MagicMock()
        db.read.return_value='t'
        db.ledger.return_value={**q.LEDGER,q.VERSION:q.NAME}
        db.inventory.return_value=[{'kind':'fixture'}]
        sqls=[]
        def sql(s,**kwargs):
            sqls.append(s)
            if 'DO $b3stg$' in s:
                return 'bad result' if bad_results else '\n'.join(['PASS '+n for n in acceptance.EXPECTED]+['ROLLBACK COMPLETE'])
            return ''
        db.sql.side_effect=sql
        with tempfile.TemporaryDirectory() as d, patch.object(q,'OUT',Path(d)), \
            patch.dict(os.environ,{'MODE_LABEL':'as002b3-staging-qualification','STAGING_DB_URL':DIRECT,'STAGING_API_URL':API,'PREFLIGHT_APPROVAL':json.dumps(approval)}), \
            patch.object(q,'workflow_identity',return_value=(SHA,{'label':{'name':'as002b3-staging-qualification'}})), \
            patch.object(q,'cmd'),patch.object(q,'DB',return_value=db),patch.object(q,'preflight',return_value=snap), \
            patch.object(q,'verify_catalog'),patch.object(q,'legacy_acl',return_value=snap['legacy_function_metadata']):
            q.write('gate.json',{'sha':SHA,'parent':q.PARENT,'base':q.BASE,'delta':sorted(q.FILES),'verdict':'GO'})
            if bad_results:
                with self.assertRaises(q.Stop): q.run()
            else:
                q.run()
                self.assertEqual(json.loads((Path(d)/'packet.json').read_text())['verdict'],'SQL_QUALIFIED')
            self.assertTrue(json.loads((Path(d)/'cleanup.json').read_text())['zero_scoped_residue'])
            self.assertEqual(db.read.call_count,2)
        return sqls

    def test_fresh_exact_bytes_then_ledger_then_rollback(self):
        sqls=self.exercise_run('fresh')
        self.assertEqual(sqls[0].encode(),q.MIG.read_bytes())
        self.assertIn('INSERT INTO supabase_migrations.schema_migrations',sqls[1])
        self.assertIn('ROLLBACK;',sqls[2])
        self.assertEqual(len(sqls),3)

    def test_recorded_no_replay(self):
        sqls=self.exercise_run('recorded-verified-skip')
        self.assertEqual(len(sqls),1)
        self.assertIn('ROLLBACK;',sqls[0])

    def test_bad_assertion_results_still_verify_residue(self):
        self.exercise_run('recorded-verified-skip',True)

    def test_inventory_default_acl_cast(self):
        sql=(q.HERE/'inventory.sql').read_text(encoding='utf-8')
        self.assertIn("defaclnamespace::text||'/'||defaclobjtype::text,",sql)
        self.assertNotIn("defaclnamespace::text||'/'||defaclobjtype,",sql)

    def test_partial_unrecorded_reported_before_fk_check(self):
        from unittest.mock import MagicMock
        db=MagicMock()
        db.ledger.return_value=dict(q.LEDGER)
        db.inventory.return_value=[{
            'kind':'constraint',
            'identity':'public.asset_party_relationship.asset_party_relationship_machine_fk',
            'detail':{'machine_fk':True,'columns':['machine_id','service_center_id']},
        }]
        with self.assertRaisesRegex(q.Stop,r'^partial/unrecorded B3 state: stop, no replay$'):
            q.preflight(db)

    def test_unknown_fk_still_rejected_on_fresh_state(self):
        from unittest.mock import MagicMock
        db=MagicMock()
        db.ledger.return_value=dict(q.LEDGER)
        db.inventory.return_value=[{
            'kind':'constraint',
            'identity':'public.unreviewed_asset_consumer.fk_machine',
            'detail':{'machine_fk':True,'columns':['machine_id']},
        }]
        with self.assertRaisesRegex(q.Stop,r'^unreviewed machine FK consumer$'):
            q.preflight(db)

    def test_function_pins_use_sha256(self):
        import re
        src=(q.HERE/'qualify.py').read_text(encoding='utf-8')
        self.assertNotIn('hashlib.md5',src)
        self.assertIn("encode(pg_catalog.sha256(convert_to(replace(p.prosrc,E'\\\\r\\\\n',E'\\\\n'),'UTF8')),'hex')",src)
        pins=q.function_pins()
        self.assertEqual(len(pins),12)
        for name,digest in pins.items():
            self.assertTrue(re.fullmatch(r'[0-9a-f]{64}',digest),f'{name}: {digest}')

if __name__=='__main__':
    unittest.main(verbosity=2)
