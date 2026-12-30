import test from 'node:test'
import assert from 'node:assert/strict'
import { assetFingerprint, protectAssetDispatch, readAssetPending, clearAssetPending, assetPendingKey, isDefiniteAssetRejection } from '../../src/lib/serviceAssetRegistrationState.ts'
function storage() {
  const map = new Map()
  return { getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k) }
}
const uuid='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
const key=()=>uuid
const employee='employee-A'
const form={centerId:'c1',partyId:'p1',brand:'YILMAZ',model:'DC 550',serial:'SER-PRIVATE-123',relationshipType:'owner',purchaseDate:'2026-12-20',installationDate:'',warrantyExpiry:''}
test('persist before request and no raw form values', async()=>{
 const s=storage(),fp=await assetFingerprint(form)
 const p=protectAssetDispatch(s,employee,form,fp,key)
 assert.equal(p.retry,false); assert.deepEqual(readAssetPending(s,employee),p.pending)
 const raw=s.getItem(assetPendingKey(employee)); for(const value of [form.brand,form.model,form.serial,form.purchaseDate]) assert.ok(!raw.includes(value))
})
test('lost response/reload reuses exact key',async()=>{
 const s=storage(),fp=await assetFingerprint(form)
 protectAssetDispatch(s,employee,form,fp,key)
 const p=protectAssetDispatch(s,employee,{...form},fp,()=>{throw Error('never create new key')})
 assert.equal(p.retry,true);assert.equal(p.pending.key,uuid)
})
test('every payload edit changes the fingerprint and cannot replace a pending key',async()=>{
 const s=storage(),fp=await assetFingerprint(form);protectAssetDispatch(s,employee,form,fp,key)
 for(const [field,value] of Object.entries({centerId:'c2',partyId:'p2',brand:'Other',model:'Other',serial:'Other',relationshipType:'operator',purchaseDate:'2026-01-01',installationDate:'2026-01-01',warrantyExpiry:'2027-01-01'})){
  const changed={...form,[field]:value},different=await assetFingerprint(changed);assert.notEqual(different,fp)
  assert.throws(()=>protectAssetDispatch(s,employee,changed,different,key),/Unresolved/)
  assert.equal(readAssetPending(s,employee).key,uuid)
 }
})
test('employee isolation and matching-only clear',async()=>{
 const s=storage(),fp=await assetFingerprint(form)
 const a=protectAssetDispatch(s,employee,form,fp,key).pending
 const b=protectAssetDispatch(s,'employee-B',form,fp,()=> 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb').pending
 clearAssetPending(s,employee,{...a,fingerprint:'0'.repeat(64)})
 assert.equal(readAssetPending(s,employee).key,a.key)
 clearAssetPending(s,employee,a)
 assert.equal(readAssetPending(s,employee),null); assert.deepEqual(readAssetPending(s,'employee-B'),b)
})
test('unavailable or corrupt storage fails before dispatch',async()=>{
 const fp=await assetFingerprint(form),s=storage()
 assert.throws(()=>protectAssetDispatch({...s,setItem(){throw Error('quota')}},employee,form,fp,key),/quota/)
 assert.throws(()=>protectAssetDispatch({...s,setItem(){}},employee,form,fp,key),/unavailable/)
 s.setItem(assetPendingKey(employee),'{invalid')
 assert.throws(()=>protectAssetDispatch(s,employee,form,fp,key))
 assert.equal(s.getItem(assetPendingKey(employee)),'{invalid')
})

test('conservative definite-vs-unknown response classification',()=>{
 for(const [code,status] of [['42501',403],['PT409',409],['22023',400],['P0002',404]])assert.equal(isDefiniteAssetRejection(code,status),true)
 for(const [code,status] of [['PT409',500],['42501',0],['ERROR',400],['PGRST202',404],[undefined,400],['22023',undefined],['22023','400'],['22023',200]])assert.equal(isDefiniteAssetRejection(code,status),false)
})
