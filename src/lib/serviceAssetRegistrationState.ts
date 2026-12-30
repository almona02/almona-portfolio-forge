// No customer names, serials, model names or form values are persisted.
// A missing/blocked/corrupt storage backend must prevent dispatch rather than
// silently sacrificing recovery on reload.
export type AssetRegistrationForm = {
  centerId: string
  partyId: string
  brand: string
  model: string
  serial: string
  relationshipType: 'owner' | 'operator'
  purchaseDate: string
  installationDate: string
  warrantyExpiry: string
}
export type PendingAssetRegistration = {
  key: string
  fingerprint: string
  centerId: string
  partyId: string
}
type StorageAccess = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
export const assetPendingKey = (employeeId: string) => `almona:as002b3:pending:${employeeId}`
export const assetLockKey = (employeeId: string) => `almona:as002b3:dispatch:${employeeId}`

export async function assetFingerprint(form: AssetRegistrationForm): Promise<string> {
  const canonical = JSON.stringify([
    form.centerId, form.partyId, form.brand.trim(), form.model.trim(), form.serial.trim(),
    form.relationshipType, form.purchaseDate || null, form.installationDate || null, form.warrantyExpiry || null,
  ])
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical))
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')
}
export function readAssetPending(storage: StorageAccess, employeeId: string): PendingAssetRegistration | null {
  if (!employeeId) throw new Error('Employee required')
  const raw = storage.getItem(assetPendingKey(employeeId))
  if (raw === null) return null
  const p = JSON.parse(raw) as Partial<PendingAssetRegistration> | null
  if (!p || typeof p.key !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(p.key)
    || typeof p.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(p.fingerprint)
    || typeof p.centerId !== 'string' || !p.centerId
    || typeof p.partyId !== 'string' || !p.partyId
    || Object.keys(p).length !== 4) throw new Error('Invalid pending registration')
  return { key: p.key, fingerprint: p.fingerprint, centerId: p.centerId, partyId: p.partyId }
}
export function protectAssetDispatch(storage: StorageAccess, employeeId: string, form: AssetRegistrationForm,
  fingerprint: string, newKey: () => string): { pending: PendingAssetRegistration; retry: boolean } {
  const old = readAssetPending(storage, employeeId)
  if (old) {
    if (old.fingerprint !== fingerprint || old.centerId !== form.centerId || old.partyId !== form.partyId) {
      throw new Error('Unresolved original registration must be recovered first')
    }
    return { pending: old, retry: true }
  }
  const pending = { key: newKey(), fingerprint, centerId: form.centerId, partyId: form.partyId }
  storage.setItem(assetPendingKey(employeeId), JSON.stringify(pending))
  const verified = readAssetPending(storage, employeeId)
  if (verified?.key !== pending.key || verified.fingerprint !== fingerprint
    || verified.centerId !== form.centerId || verified.partyId !== form.partyId) throw new Error('Recovery storage unavailable')
  return { pending, retry: false }
}
export function clearAssetPending(storage: StorageAccess, employeeId: string, pending: PendingAssetRegistration): void {
  const current = readAssetPending(storage, employeeId)
  if (current?.key === pending.key && current.fingerprint === pending.fingerprint
    && current.centerId === pending.centerId && current.partyId === pending.partyId) {
    storage.removeItem(assetPendingKey(employeeId))
    if (readAssetPending(storage, employeeId) !== null) throw new Error('Recovery storage unavailable')
  }
}

// Treat only specific database rejection codes carried by a genuine HTTP 4xx
// response as definite. A gateway/proxy/transport error may hide a commit.
export function isDefiniteAssetRejection(code: unknown, status: unknown): boolean {
  return typeof status === 'number' && Number.isInteger(status) && status >= 400 && status < 500
    && typeof code === 'string' && ['22023','22007','22008','22P02','42501','P0002','PT409','23505','23503','23514'].includes(code)
}
