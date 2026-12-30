import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  AssetRpcError, checkServiceAssetSerial, getServiceAssetRegistration,
  listServiceCustomerAssets, registerServiceCustomerAsset, type AssetSerialCheck, type ServiceCustomerAsset,
} from '@/lib/serviceCustomerAssetApi'
import {
  assetFingerprint, assetLockKey, assetPendingKey, clearAssetPending, protectAssetDispatch,
  readAssetPending, type AssetRegistrationForm, type PendingAssetRegistration,
} from '@/lib/serviceAssetRegistrationState'

type Props = { employeeId: string; centerId: string; partyId: string }
const initial = (centerId: string, partyId: string): AssetRegistrationForm => ({
  centerId, partyId, brand: '', model: '', serial: '', relationshipType: 'owner',
  purchaseDate: '', installationDate: '', warrantyExpiry: '',
})

export function ServiceCustomerAssetsPanel({ employeeId, centerId, partyId }: Props) {
  const { t } = useTranslation('serviceCustomers') as unknown as { t: (key: string) => string }
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(() => initial(centerId, partyId))
  const [rows, setRows] = useState<ServiceCustomerAsset[]>([])
  const [offset, setOffset] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const [listFailed, setListFailed] = useState(false)
  const [check, setCheck] = useState<{ serial: string; result: AssetSerialCheck } | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [success, setSuccess] = useState<ServiceCustomerAsset | null>(null)
  const [pending, setPending] = useState<PendingAssetRegistration | null>(null)
  const [recoveryReady, setRecoveryReady] = useState(false)
  const alive = useRef(false)
  const listRequest = useRef(0)
  const checkRequest = useRef(0)
  const dispatching = useRef(false)

  useEffect(() => {
    alive.current = true
    const refresh = () => {
      try {
        setPending(readAssetPending(localStorage, employeeId))
        setRecoveryReady(Boolean(navigator.locks && globalThis.crypto?.subtle && globalThis.crypto?.randomUUID))
      } catch { setRecoveryReady(false) }
    }
    refresh()
    const storageChange = (e: StorageEvent) => { if (e.key === assetPendingKey(employeeId) || e.key === null) refresh() }
    window.addEventListener('storage', storageChange)
    return () => { alive.current = false; listRequest.current++; checkRequest.current++; window.removeEventListener('storage', storageChange) }
  }, [employeeId])
  async function load(page = 0) {
    const seq = ++listRequest.current
    setLoaded(false); setListFailed(false); setRows([])
    try {
      const data = await listServiceCustomerAssets(centerId, partyId, page)
      if (alive.current && seq === listRequest.current) { setRows(data); setOffset(page); setLoaded(true) }
    } catch { if (alive.current && seq === listRequest.current) { setListFailed(true); setLoaded(true) } }
  }
  function change(field: keyof AssetRegistrationForm, value: string) {
    setForm(old => ({ ...old, [field]: value }))
    setSuccess(null)
    if (field === 'serial') { checkRequest.current++; setCheck(null) }
  }
  async function search() {
    if (dispatching.current || !form.serial.trim() || pending) return
    dispatching.current = true; setBusy(true); setMessage(''); setCheck(null)
    const serial = form.serial.trim(), seq = ++checkRequest.current
    try {
      const result = await checkServiceAssetSerial(centerId, partyId, serial)
      if (alive.current && seq === checkRequest.current) setCheck({ serial, result })
    } catch { if (alive.current && seq === checkRequest.current) setMessage('assets.checkFailed') }
    finally { dispatching.current = false; if (alive.current) setBusy(false) }
  }
  const sameScope = pending?.centerId === centerId && pending?.partyId === partyId
  const valid = Boolean(form.brand.trim() && form.model.trim() && form.serial.trim())
  const searched = check?.serial === form.serial.trim() && check.result.state === 'available'

  async function submit(retry: boolean) {
    if (dispatching.current || !recoveryReady || !valid || (!retry && !searched)) return
    dispatching.current = true; setBusy(true); setMessage('')
    let accepted: ServiceCustomerAsset | null = null
    try {
      const fingerprint = await assetFingerprint(form)
      await navigator.locks.request(assetLockKey(employeeId), async () => {
        if (!alive.current) return
        // Re-read after acquiring the cross-tab lock, never silently overwrite.
        const actual = readAssetPending(localStorage, employeeId)
        if ((!retry && actual) || (retry && !actual)) { setPending(actual); setMessage('assets.recovery'); return }
        const protectedCall = protectAssetDispatch(localStorage, employeeId,form,fingerprint,() => crypto.randomUUID())
        setPending(protectedCall.pending)
        try {
          accepted = await registerServiceCustomerAsset(form,protectedCall.pending.key,employeeId)
        } catch (err) {
          if (!protectedCall.retry && err instanceof AssetRpcError && err.definite) {
            clearAssetPending(localStorage,employeeId,protectedCall.pending)
            if (alive.current) { setPending(null); setCheck(null); setMessage('assets.rejected') }
          } else if (alive.current) setMessage('assets.recovery')
          return
        }
        clearAssetPending(localStorage,employeeId,protectedCall.pending)
        if (alive.current) { setPending(null); setSuccess(accepted); setCheck(null); setForm(initial(centerId,partyId)) }
      })
      if (accepted && alive.current) void load()
    } catch {
      if (alive.current) { setMessage('assets.recovery'); try { setPending(readAssetPending(localStorage,employeeId)) } catch { setRecoveryReady(false) } }
    } finally { dispatching.current = false; if (alive.current) setBusy(false) }
  }
  async function recover() {
    if (dispatching.current || !pending || !sameScope || !recoveryReady) return
    dispatching.current=true; setBusy(true); setMessage('')
    let recovered = false
    try {
      await navigator.locks.request(assetLockKey(employeeId), async () => {
        if (!alive.current) return
        const current = readAssetPending(localStorage,employeeId)
        if (!current || current.centerId !== centerId || current.partyId !== partyId) { setPending(current); return }
        const receipt = await getServiceAssetRegistration(current.key,centerId,partyId)
        if (!receipt) { if (alive.current) setMessage('assets.noReceipt'); return }
        clearAssetPending(localStorage,employeeId,current)
        recovered=true
        if (alive.current) { setPending(null); setSuccess(receipt); setCheck(null); setForm(initial(centerId,partyId)) }
      })
      if (recovered && alive.current) void load()
    } catch { if (alive.current) setMessage('assets.recovery') }
    finally { dispatching.current=false; if (alive.current) setBusy(false) }
  }

  const fields = [
    ['brand','text'], ['model','text'], ['serial','text'],
    ['purchaseDate','date'], ['installationDate','date'], ['warrantyExpiry','date'],
  ] as const
  return (
    <section className="space-y-3 rounded-md border border-border p-4" aria-labelledby="scd-assets-heading" data-testid="scd-assets">
      <h2 id="scd-assets-heading" className="text-sm font-medium">{t('assets.title')}</h2>
      {!open ? <Button type="button" variant="outline" data-testid="scd-assets-open" onClick={() => { setOpen(true); void load() }}>{t('assets.open')}</Button> : <>
        {!loaded && <p role="status">{t('assets.loading')}</p>}
        {listFailed && <p role="alert">{t('assets.listFailed')}</p>}
        {loaded && !listFailed && rows.length===0 && <p>{t('assets.empty')}</p>}
        <ul className="space-y-2">
          {rows.map(row => <li key={row.relationship_id} className="rounded-md border p-3">
            <p className="font-medium">{row.brand} {row.model}</p>
            <p className="text-sm"><bdi>{row.serial_number}</bdi> · {t(`assets.${row.relationship_type}`)}</p>
            {row.identity_review_status === 'duplicate_review' && <p className="text-sm text-amber-600">{t('assets.advisory')}</p>}
            <p className="text-sm text-muted-foreground">{t('assets.purchaseDate')}: {row.purchase_date ?? '—'} · {t('assets.installationDate')}: {row.installation_date ?? '—'} · {t('assets.warrantyExpiry')}: {row.warranty_expiry ?? '—'}</p>
          </li>)}
        </ul>
        <div className="flex gap-2">
          {offset>0 && <Button type="button" variant="outline" disabled={busy} onClick={() => void load(Math.max(0,offset-50))}>{t('assets.previous')}</Button>}
          {rows.length===50 && <Button type="button" variant="outline" disabled={busy} onClick={() => void load(offset+50)}>{t('assets.next')}</Button>}
          {listFailed && <Button type="button" variant="outline" disabled={busy} onClick={() => void load(offset)}>{t('assets.reload')}</Button>}
        </div>
        <h3 className="font-medium">{t('assets.register')}</h3>
        {!recoveryReady && <p role="alert">{t('assets.storageUnavailable')}</p>}
        {pending && <div role="alert" className="space-y-2 rounded-md border border-amber-500/40 p-3" data-testid="scd-assets-recovery">
          <p>{t(sameScope ? 'assets.recovery' : 'assets.otherScope')}</p>
          {sameScope && <Button type="button" variant="outline" disabled={busy || !recoveryReady} onClick={() => void recover()}>{t('assets.recoverReceipt')}</Button>}
        </div>}
        <div className="grid gap-3 sm:grid-cols-2">
          {fields.map(([name,type]) => <div key={name} className="space-y-1">
            <Label htmlFor={`scd-asset-${name}`}>{t(`assets.${name}`)}</Label>
            <Input id={`scd-asset-${name}`} type={type} maxLength={type==='text' ? (name==='serial'?128:120) : undefined}
              value={form[name]} disabled={busy || Boolean(pending && !sameScope)} onChange={e => change(name,e.target.value)} className="min-h-11"/>
          </div>)}
          <div className="space-y-1">
            <Label htmlFor="scd-asset-type">{t('assets.type')}</Label>
            <select id="scd-asset-type" value={form.relationshipType} disabled={busy || Boolean(pending && !sameScope)}
              onChange={e => change('relationshipType',e.target.value)} className="w-full rounded-md border bg-background px-3 py-3">
              <option value="owner">{t('assets.owner')}</option><option value="operator">{t('assets.operator')}</option>
            </select>
          </div>
        </div>
        <p className="text-sm text-muted-foreground">{t('assets.warrantyNote')}</p>
        {!pending && <Button type="button" variant="outline" disabled={busy || !form.serial.trim()} onClick={() => void search()} data-testid="scd-assets-search">{t('assets.searchSerial')}</Button>}
        {check && check.result.state==='existing' && <p role="status">{t('assets.existing')}</p>}
        {check && check.result.state==='review_required' && <p role="alert">{t('assets.review')}</p>}
        {check && check.result.state==='available' && <p role="status">{t(check.result.advisory ? 'assets.advisory' : 'assets.available')}</p>}
        {!pending ? <Button type="button" disabled={busy || !valid || !searched || !recoveryReady} onClick={() => void submit(false)} data-testid="scd-assets-submit">{t('assets.submit')}</Button>
          : sameScope && <Button type="button" disabled={busy || !valid || !recoveryReady} onClick={() => void submit(true)} data-testid="scd-assets-retry">{t('assets.retry')}</Button>}
        {message && <p role="alert">{t(message)}</p>}
        {success && <p role="status" data-testid="scd-assets-success">{t('assets.success')} — {success.brand} {success.model} <bdi>{success.serial_number}</bdi></p>}
      </>}
    </section>
  )
}
