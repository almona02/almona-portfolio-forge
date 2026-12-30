import { supabase } from '@/lib/supabase'
import { isDefiniteAssetRejection, type AssetRegistrationForm } from './serviceAssetRegistrationState'

export type ServiceCustomerAsset = {
  relationship_id: string
  machine_id: string
  party_id: string
  service_center_id: string
  relationship_type: 'owner' | 'operator'
  effective_from: string
  brand: string
  model: string
  serial_number: string
  identity_review_status: string
  purchase_date: string | null
  installation_date: string | null
  warranty_expiry: string | null
}
export type AssetSerialCheck =
  | { state: 'available'; advisory: boolean }
  | { state: 'review_required'; advisory: boolean }
  | { state: 'existing'; asset: ServiceCustomerAsset }
export class AssetRpcError extends Error {
  constructor(readonly definite: boolean) { super('Service machine request failed') }
}
async function rpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
  try {
    const { data, error, status } = await supabase.rpc(fn, args)
    if (error) throw new AssetRpcError(isDefiniteAssetRejection(error.code, status))
    return data
  } catch (e) {
    if (e instanceof AssetRpcError) throw e
    throw new AssetRpcError(false)
  }
}
function receipt(data: unknown, center: string, party: string): ServiceCustomerAsset {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new AssetRpcError(false)
  const a = data as Partial<ServiceCustomerAsset>
  if (a.service_center_id !== center || a.party_id !== party
    || typeof a.machine_id !== 'string' || !a.machine_id
    || typeof a.relationship_id !== 'string' || !a.relationship_id
    || typeof a.brand !== 'string' || typeof a.model !== 'string' || typeof a.serial_number !== 'string'
    || typeof a.identity_review_status !== 'string' || typeof a.effective_from !== 'string' || !['owner', 'operator'].includes(a.relationship_type ?? '')
    || ![a.purchase_date,a.installation_date,a.warranty_expiry].every(v => v === null || typeof v === 'string')) {
    throw new AssetRpcError(false)
  }
  return a as ServiceCustomerAsset
}
export async function listServiceCustomerAssets(center: string, party: string, offset = 0): Promise<ServiceCustomerAsset[]> {
  const rows = await rpc('list_service_customer_assets', { p_center: center, p_party: party, p_limit: 50, p_offset: offset })
  if (!Array.isArray(rows) || rows.length > 50) throw new AssetRpcError(false)
  return rows.map(row => receipt(row, center, party))
}
export async function checkServiceAssetSerial(center: string, party: string, serial: string): Promise<AssetSerialCheck> {
  const result = await rpc('check_service_asset_serial', { p_center: center, p_party: party, p_serial: serial.trim() })
  if (!result || typeof result !== 'object') throw new AssetRpcError(false)
  const r = result as Record<string, unknown>
  if (r.state === 'existing') return { state: 'existing', asset: receipt(r.asset, center, party) }
  if ((r.state === 'available' || r.state === 'review_required') && typeof r.advisory === 'boolean') {
    return { state: r.state, advisory: r.advisory }
  }
  throw new AssetRpcError(false)
}
export async function registerServiceCustomerAsset(form: AssetRegistrationForm, key: string, employeeId: string): Promise<ServiceCustomerAsset> {
  return receipt(await rpc('register_service_customer_asset', {
    p_center: form.centerId, p_party: form.partyId, p_brand: form.brand.trim(),
    p_model: form.model.trim(), p_serial: form.serial.trim(), p_relationship_type: form.relationshipType, p_key: key, p_expected_employee: employeeId,
    p_purchase_date: form.purchaseDate || null, p_installation_date: form.installationDate || null, p_warranty_expiry: form.warrantyExpiry || null,
  }), form.centerId, form.partyId)
}
export async function getServiceAssetRegistration(key: string, center: string, party: string): Promise<ServiceCustomerAsset | null> {
  const result = await rpc('get_service_asset_registration', { p_key: key })
  return result === null ? null : receipt(result, center, party)
}
