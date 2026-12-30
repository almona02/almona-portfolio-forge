import { webcrypto } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ServiceCustomerAssetsPanel } from './ServiceCustomerAssetsPanel'
import { assetPendingKey } from '@/lib/serviceAssetRegistrationState'

const api = vi.hoisted(() => ({ list:vi.fn(), check:vi.fn(), register:vi.fn(), receipt:vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/lib/serviceCustomerAssetApi', () => ({
 listServiceCustomerAssets:api.list,checkServiceAssetSerial:api.check,
 registerServiceCustomerAsset:api.register,getServiceAssetRegistration:api.receipt,
 AssetRpcError:class extends Error { readonly definite = false },
}))
const asset = { relationship_id:'r1',machine_id:'m1',party_id:'p1',service_center_id:'c1',relationship_type:'owner',
 effective_from:'2026-12-23',brand:'YILMAZ',model:'DC 550',serial_number:'SER-1',identity_review_status:'clear',
 purchase_date:null,installation_date:null,warranty_expiry:null }
const props={employeeId:'e1',centerId:'c1',partyId:'p1'}
function enter() {
 fireEvent.change(screen.getByLabelText('assets.brand'),{target:{value:'YILMAZ'}})
 fireEvent.change(screen.getByLabelText('assets.model'),{target:{value:'DC 550'}})
 fireEvent.change(screen.getByLabelText('assets.serial'),{target:{value:'SER-1'}})
}
async function reveal(mode: 'new' | 'recovery' = 'new') {
 fireEvent.click(screen.getByTestId('scd-assets-open'))
 if (mode === 'recovery') {
  await screen.findByTestId('scd-assets-recovery')
  expect(screen.queryByTestId('scd-assets-search')).toBeNull()
  expect(screen.queryByTestId('scd-assets-submit')).toBeNull()
 } else {
  await screen.findByTestId('scd-assets-search')
  expect(screen.queryByTestId('scd-assets-recovery')).toBeNull()
 }
}
describe('account-free machine panel',()=>{
 beforeEach(()=>{
  vi.resetAllMocks(); localStorage.clear()
  Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto})
  Object.defineProperty(navigator,'locks',{configurable:true,value:{request:async (_:string,callback:()=>Promise<void>)=>callback()}})
  api.list.mockResolvedValue([]); api.check.mockResolvedValue({state:'available',advisory:false})
  api.register.mockResolvedValue(asset); api.receipt.mockResolvedValue(null)
 })
 it('has no registration before authorized serial check',async()=>{
  render(<ServiceCustomerAssetsPanel {...props}/>);await reveal(); enter()
  expect(screen.getByTestId('scd-assets-submit')).toBeDisabled()
  fireEvent.click(screen.getByTestId('scd-assets-search'))
  await waitFor(()=>expect(screen.getByTestId('scd-assets-submit')).not.toBeDisabled())
  fireEvent.change(screen.getByLabelText('assets.serial'),{target:{value:'SER-2'}})
  expect(screen.getByTestId('scd-assets-submit')).toBeDisabled()
 })
 it('protects before dispatch and reconciles confirmed registration',async()=>{
  api.register.mockImplementation(async()=>{
   expect(localStorage.getItem(assetPendingKey('e1'))).not.toBeNull()
   expect(localStorage.getItem(assetPendingKey('e1'))).not.toContain('SER-1')
   return asset
  })
  render(<ServiceCustomerAssetsPanel {...props}/>);await reveal();enter()
  fireEvent.click(screen.getByTestId('scd-assets-search'))
  await waitFor(()=>expect(screen.getByTestId('scd-assets-submit')).not.toBeDisabled())
  fireEvent.click(screen.getByTestId('scd-assets-submit'))
  await screen.findByTestId('scd-assets-success')
  expect(localStorage.getItem(assetPendingKey('e1'))).toBeNull()
  expect(api.register.mock.calls[0][2]).toBe('e1')
 })
 it('review-required cannot dispatch and does not display other owner details',async()=>{
  api.check.mockResolvedValue({state:'review_required',advisory:false})
  render(<ServiceCustomerAssetsPanel {...props}/>);await reveal();enter()
  fireEvent.click(screen.getByTestId('scd-assets-search'));await screen.findByText('assets.review')
  expect(screen.getByTestId('scd-assets-submit')).toBeDisabled();expect(api.register).not.toHaveBeenCalled()
 })
 it('unknown result survives mount and original retry uses same key',async()=>{
  api.register.mockRejectedValueOnce(Error('lost response')).mockResolvedValueOnce(asset)
  const view=render(<ServiceCustomerAssetsPanel {...props}/>);await reveal();enter()
  fireEvent.click(screen.getByTestId('scd-assets-search'))
  await waitFor(()=>expect(screen.getByTestId('scd-assets-submit')).not.toBeDisabled())
  fireEvent.click(screen.getByTestId('scd-assets-submit'))
  await screen.findByTestId('scd-assets-recovery')
  await waitFor(()=>expect(screen.getByTestId('scd-assets-retry')).not.toBeDisabled())
  const original=api.register.mock.calls[0][1]
  view.unmount();render(<ServiceCustomerAssetsPanel {...props}/>);await reveal('recovery')
  expect(screen.getByTestId('scd-assets-retry')).toBeDisabled()
  expect(api.register).toHaveBeenCalledTimes(1)
  enter()
  // A changed payload may be entered, but must never use the pending key.
  fireEvent.change(screen.getByLabelText('assets.serial'),{target:{value:'WRONG-SERIAL'}})
  await waitFor(()=>expect(screen.getByTestId('scd-assets-retry')).not.toBeDisabled())
  fireEvent.click(screen.getByTestId('scd-assets-retry'))
  await waitFor(()=>expect(screen.getAllByText('assets.recovery')).toHaveLength(2))
  await waitFor(()=>expect(screen.getByTestId('scd-assets-retry')).not.toBeDisabled())
  expect(api.register).toHaveBeenCalledTimes(1)
  expect(JSON.parse(localStorage.getItem(assetPendingKey('e1'))!).key).toBe(original)
  fireEvent.change(screen.getByLabelText('assets.serial'),{target:{value:'SER-1'}})
  await waitFor(()=>expect(screen.getByTestId('scd-assets-retry')).not.toBeDisabled())
  fireEvent.click(screen.getByTestId('scd-assets-retry'));await screen.findByTestId('scd-assets-success')
  expect(api.register).toHaveBeenCalledTimes(2)
  expect(api.register.mock.calls[1][1]).toBe(original)
  expect(localStorage.getItem(assetPendingKey('e1'))).toBeNull()
 })
 it('unresolved key cannot be dispatched in another customer scope',async()=>{
  api.register.mockRejectedValueOnce(Error('lost'))
  const view=render(<ServiceCustomerAssetsPanel {...props}/>);await reveal();enter()
  fireEvent.click(screen.getByTestId('scd-assets-search'))
  await waitFor(()=>expect(screen.getByTestId('scd-assets-submit')).not.toBeDisabled())
  fireEvent.click(screen.getByTestId('scd-assets-submit'))
  await screen.findByTestId('scd-assets-recovery')
  await waitFor(()=>expect(screen.getByTestId('scd-assets-retry')).not.toBeDisabled())
  const original=localStorage.getItem(assetPendingKey('e1'))
  expect(original).not.toBeNull()
  view.unmount();render(<ServiceCustomerAssetsPanel {...props} partyId="p2"/>);await reveal('recovery')
  await screen.findByText('assets.otherScope')
  expect(screen.queryByTestId('scd-assets-retry')).toBeNull()
  expect(screen.queryByRole('button',{name:'assets.recoverReceipt'})).toBeNull()
  expect(screen.getByLabelText('assets.serial')).toBeDisabled()
  expect(api.register).toHaveBeenCalledTimes(1)
  expect(api.receipt).not.toHaveBeenCalled()
  expect(localStorage.getItem(assetPendingKey('e1'))).toBe(original)
 })
 it('remounted receipt recovery cannot discard an unresolved key and resolves only a confirmed receipt',async()=>{
  api.register.mockRejectedValueOnce(Error('lost response'))
  const view=render(<ServiceCustomerAssetsPanel {...props}/>);await reveal();enter()
  fireEvent.click(screen.getByTestId('scd-assets-search'))
  await waitFor(()=>expect(screen.getByTestId('scd-assets-submit')).not.toBeDisabled())
  fireEvent.click(screen.getByTestId('scd-assets-submit'))
  await screen.findByTestId('scd-assets-recovery')
  await waitFor(()=>expect(screen.getByTestId('scd-assets-retry')).not.toBeDisabled())
  const original=localStorage.getItem(assetPendingKey('e1'))!
  const key=JSON.parse(original).key
  view.unmount();render(<ServiceCustomerAssetsPanel {...props}/>);await reveal('recovery')
  const recover=screen.getByRole('button',{name:'assets.recoverReceipt'})
  fireEvent.click(recover)
  await screen.findByText('assets.noReceipt')
  expect(api.receipt).toHaveBeenCalledWith(key,'c1','p1')
  expect(localStorage.getItem(assetPendingKey('e1'))).toBe(original)
  expect(screen.queryByTestId('scd-assets-submit')).toBeNull()
  api.receipt.mockResolvedValueOnce(asset)
  await waitFor(()=>expect(recover).not.toBeDisabled())
  fireEvent.click(recover)
  await screen.findByTestId('scd-assets-success')
  expect(api.receipt).toHaveBeenCalledTimes(2)
  expect(api.register).toHaveBeenCalledTimes(1)
  expect(localStorage.getItem(assetPendingKey('e1'))).toBeNull()
 })
})
