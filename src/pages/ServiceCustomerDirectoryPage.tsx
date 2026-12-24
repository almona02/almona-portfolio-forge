import React, { useEffect, useRef, useState } from 'react'
import { Loader2, Search, UserPlus, AlertTriangle, CheckCircle2, Pencil, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/context/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ServiceCustomerAssetsPanel } from '@/components/services/ServiceCustomerAssetsPanel'
import {
  listEmployeeServiceCenters,
  searchServiceCustomerParties,
  registerServiceCustomerParty,
  getServiceCustomerParty,
  correctServiceCustomerParty,
  newCustomerPartyIdempotencyKey,
  customerPartyFingerprint,
  loadPendingSubmission,
  savePendingSubmission,
  clearPendingSubmission,
  loadPendingForm,
  parseDuplicateMatchHint,
  type ContactConsent,
  type CustomerType,
  type CustomerPartyForm,
  type ServiceCenter,
  type ServiceCustomerParty,
  type ServiceCustomerPartyRpcError,
} from '@/lib/serviceCustomerPartyApi'

type Status = 'idle' | 'searching' | 'submitting' | 'editing'

const CONSENT_OPTIONS: { value: ContactConsent; key: string }[] = [
  { value: 'unknown', key: 'consent.unknown' },
  { value: 'granted', key: 'consent.granted' },
  { value: 'declined', key: 'consent.declined' },
]

function sameIds(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  const sa = [...a].sort()
  const sb = [...b].sort()
  return sa.every((v, i) => v === sb[i])
}

export const ServiceCustomerDirectoryPage: React.FC = () => {
  const { t } = useTranslation('serviceCustomers') as unknown as { t: (key: string) => string }
  const { user } = useAuth()
  const employeeId = user?.id ?? ''

  const [centerId, setCenterId] = useState('')
  const [customerType, setCustomerType] = useState<CustomerType>('individual')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [governorate, setGovernorate] = useState('')
  const [consent, setConsent] = useState<ContactConsent>('unknown')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<Status>('idle')

  const [centers, setCenters] = useState<ServiceCenter[]>([])
  const [centersError, setCentersError] = useState<ServiceCustomerPartyRpcError | null>(null)
  const [centersLoaded, setCentersLoaded] = useState(false)

  const [results, setResults] = useState<ServiceCustomerParty[]>([])
  const [searched, setSearched] = useState(false)
  const [searchError, setSearchError] = useState<ServiceCustomerPartyRpcError | null>(null)

  const [created, setCreated] = useState<ServiceCustomerParty | null>(null)
  const [registerError, setRegisterError] = useState<ServiceCustomerPartyRpcError | null>(null)
  const [pendingDuplicate, setPendingDuplicate] = useState(false)
  const [duplicateReason, setDuplicateReason] = useState('')
  const [matchedPartyIds, setMatchedPartyIds] = useState<string[]>([])
  const [matchSetChanged, setMatchSetChanged] = useState(false)

  // B3: an unknown-outcome submission that must be retried or reconciled.
  const [unresolved, setUnresolved] = useState<{ idempotencyKey: string; fingerprint: string } | null>(null)

  // F6: select/retrieve + minimal governed edit.
  const [selected, setSelected] = useState<ServiceCustomerParty | null>(null)
  const [editing, setEditing] = useState(false)
  const [editName, setEditName] = useState('')
  const [editType, setEditType] = useState<CustomerType>('individual')
  const [editPhone, setEditPhone] = useState('')
  const [editEmail, setEditEmail] = useState('')
  const [editGovernorate, setEditGovernorate] = useState('')
  const [editConsent, setEditConsent] = useState<ContactConsent>('unknown')
  const [editError, setEditError] = useState<ServiceCustomerPartyRpcError | null>(null)
  const [editDuplicate, setEditDuplicate] = useState(false)
  const [editDuplicateReason, setEditDuplicateReason] = useState('')
  const [editMatchedIds, setEditMatchedIds] = useState<string[]>([])

  const requestSeq = useRef(0)

  useEffect(() => {
    let alive = true
    const seq = ++requestSeq.current
    listEmployeeServiceCenters()
      .then((list) => {
        if (!alive || seq !== requestSeq.current) return
        setCenters(list)
        setCentersLoaded(true)
        if (list.length > 0) setCenterId((prev) => prev || list[0].id)
      })
      .catch((err: ServiceCustomerPartyRpcError) => {
        if (!alive || seq !== requestSeq.current) return
        setCentersError(err)
        setCentersLoaded(true)
      })
    return () => {
      alive = false
    }
  }, [employeeId])

  // Restore an unresolved submission across reload (key/fingerprint persist).
  useEffect(() => {
    const pending = employeeId ? loadPendingSubmission(employeeId) : null
    if (pending?.unresolved) {
      setUnresolved({ idempotencyKey: pending.idempotencyKey, fingerprint: pending.fingerprint })
    }
  }, [employeeId])

  // Invalidate a pending correction confirmation when the correction payload changes.
  useEffect(() => {
    if (editDuplicate) {
      setEditDuplicate(false)
      setEditDuplicateReason('')
      setEditMatchedIds([])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editName, editType, editPhone, editEmail, editGovernorate, editConsent])

  function resetCustomerState() {
    requestSeq.current += 1
    setResults([])
    setSearched(false)
    setCreated(null)
    setSelected(null)
    setEditing(false)
    setPendingDuplicate(false)
    setDuplicateReason('')
    setMatchedPartyIds([])
    setMatchSetChanged(false)
    setEditDuplicate(false)
    setEditDuplicateReason('')
    setEditMatchedIds([])
  }

  function currentForm(): CustomerPartyForm {
    return { centerId, customerType, displayName: name, phone, email, governorate, contactConsent: consent }
  }

  const currentFp = customerPartyFingerprint(currentForm())
  const unresolvedBlocks = unresolved !== null && unresolved.fingerprint !== currentFp
  const canSubmit = Boolean(centerId) && name.trim().length > 0 && status === 'idle' && !unresolvedBlocks && unresolved === null

  async function doSearch() {
    if (!centerId) return
    const seq = ++requestSeq.current
    setStatus('searching')
    setSearched(false)
    setSearchError(null)
    setCreated(null)
    try {
      const parties = await searchServiceCustomerParties({ centerId, query: query.trim() || null, phone: phone.trim() || null })
      if (seq !== requestSeq.current) return
      setResults(parties)
      setSearched(true)
    } catch (err) {
      if (seq !== requestSeq.current) return
      setSearchError(err as ServiceCustomerPartyRpcError)
      setResults([])
      setSearched(true)
    } finally {
      if (seq === requestSeq.current) setStatus('idle')
    }
  }

  async function doRegister(form: CustomerPartyForm, confirmedMatchIds: string[] | null, reason: string | null) {
    const seq = ++requestSeq.current
    const fingerprint = customerPartyFingerprint(form)
    const pending = employeeId ? loadPendingSubmission(employeeId) : null
    const key = pending && pending.fingerprint === fingerprint ? pending.idempotencyKey : newCustomerPartyIdempotencyKey()
    if (employeeId) {
      // Persist pending/unresolved protection BEFORE network dispatch so reload,
      // navigation, or employee switching mid-flight cannot abandon it.
      savePendingSubmission(employeeId, { idempotencyKey: key, fingerprint, unresolved: true, matchedPartyIds }, form)
    }
    setStatus('submitting')
    setRegisterError(null)
    setCreated(null)
    setUnresolved(null)
    try {
      const party = await registerServiceCustomerParty({
        centerId: form.centerId,
        customerType: form.customerType,
        displayName: form.displayName,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        governorate: form.governorate.trim() || null,
        contactConsent: form.contactConsent,
        idempotencyKey: key,
        confirmedMatchIds,
        duplicateReason: reason,
      })
      if (seq !== requestSeq.current) return
      if (employeeId) clearPendingSubmission(employeeId)
      setCreated(party)
      setPendingDuplicate(false)
      setDuplicateReason('')
      setMatchedPartyIds([])
      setMatchSetChanged(false)
      setUnresolved(null)
    } catch (err) {
      if (seq !== requestSeq.current) return
      const rpcErr = err as ServiceCustomerPartyRpcError
      if (rpcErr.detailCode === 'duplicate_match_requires_confirmation') {
        const ids = parseDuplicateMatchHint(rpcErr.hint)
        const changed = matchedPartyIds.length > 0 && !sameIds(ids, matchedPartyIds)
        setMatchedPartyIds(ids)
        setPendingDuplicate(true)
        setMatchSetChanged(changed)
        if (changed) setDuplicateReason('')
        if (employeeId) {
          savePendingSubmission(employeeId, { idempotencyKey: key, fingerprint, unresolved: false, matchedPartyIds: ids }, form)
        }
        try {
          const parties = await searchServiceCustomerParties({ centerId: form.centerId, query: form.displayName.trim() || null, phone: form.phone.trim() || null })
          if (seq === requestSeq.current) {
            setResults(parties)
            setSearched(true)
          }
        } catch {
          /* keep prior candidates */
        }
      } else if (rpcErr.outcome === 'unknown') {
        setUnresolved({ idempotencyKey: key, fingerprint })
        setRegisterError(rpcErr)
        if (employeeId) {
          savePendingSubmission(employeeId, { idempotencyKey: key, fingerprint, unresolved: true, matchedPartyIds }, form)
        }
      } else {
        // Definite rejection: the outcome is now known (not saved) -> reconciled.
        setRegisterError(rpcErr)
        if (employeeId) clearPendingSubmission(employeeId)
        setUnresolved(null)
      }
    } finally {
      if (seq === requestSeq.current) setStatus('idle')
    }
  }

  async function retryUnresolved() {
    if (!unresolved) return
    const stored = employeeId ? loadPendingForm(employeeId) : null
    const form = stored ?? currentForm()
    if (customerPartyFingerprint(form) !== unresolved.fingerprint) return
    await doRegister(form, null, null)
  }

  async function selectParty(partyId: string) {
    const seq = ++requestSeq.current
    setStatus('idle')
    setSearchError(null)
    try {
      const party = await getServiceCustomerParty(partyId)
      if (seq !== requestSeq.current) return
      setSelected(party)
      setEditName(party.display_name)
      setEditType(party.customer_type)
      setEditPhone(party.phone ?? '')
      setEditEmail(party.email ?? '')
      setEditGovernorate(party.governorate ?? '')
      setEditConsent(party.contact_consent)
      setEditing(false)
      setEditError(null)
      setEditDuplicate(false)
      setEditDuplicateReason('')
      setEditMatchedIds([])
      setPendingDuplicate(false)
    } catch (err) {
      if (seq !== requestSeq.current) return
      setSearchError(err as ServiceCustomerPartyRpcError)
    }
  }

  async function doCorrect(confirmedMatchIds: string[] | null, reason: string | null) {
    if (!selected) return
    const seq = ++requestSeq.current
    setStatus('editing')
    setEditError(null)
    setEditDuplicate(false)
    try {
      const corrected = await correctServiceCustomerParty({
        partyId: selected.id,
        expectedRevision: selected.revision,
        customerType: editType,
        displayName: editName,
        phone: editPhone,
        email: editEmail,
        governorate: editGovernorate,
        contactConsent: editConsent,
        correctionReason: t('edit.reason'),
        confirmedMatchIds,
        duplicateReason: reason,
      })
      if (seq !== requestSeq.current) return
      setSelected(corrected)
      setEditing(false)
    } catch (err) {
      if (seq !== requestSeq.current) return
      const rpcErr = err as ServiceCustomerPartyRpcError
      if (rpcErr.detailCode === 'duplicate_match_requires_confirmation') {
        const ids = parseDuplicateMatchHint(rpcErr.hint)
        const changed = editMatchedIds.length > 0 && !sameIds(ids, editMatchedIds)
        setEditMatchedIds(ids)
        setEditDuplicate(true)
        if (changed) setEditDuplicateReason('')
      } else {
        setEditError(rpcErr)
      }
    } finally {
      if (seq === requestSeq.current) setStatus('idle')
    }
  }

  const editStale = editError?.detailCode === 'stale_revision'

  return (
    <div className="container mx-auto px-4 py-6 space-y-5" data-testid="service-customer-directory">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
      </div>

      {!centersLoaded ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="scd-loading">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t('states.loading')}
        </div>
      ) : centersError ? (
        <div role="alert" className="rounded-md border border-destructive/40 p-3 text-sm text-destructive" data-testid="scd-error">
          {t('states.centersUnavailable')}
          {centersError.status === 403 ? ` (${t('states.staffOnly')})` : ''}
        </div>
      ) : centers.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="scd-no-centers">
          {t('states.noCenters')}
        </p>
      ) : (
        <>
          <div className="space-y-2">
            <Label htmlFor="scd-center">{t('form.center')}</Label>
            <select
              id="scd-center"
              data-testid="scd-centers"
              className="w-full rounded-md border border-border bg-background px-3 py-3 text-base"
              value={centerId}
              onChange={(e) => {
                setCenterId(e.target.value)
                resetCustomerState()
              }}
            >
              {centers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.governorate ? ` — ${c.governorate}` : ''}
                </option>
              ))}
            </select>
          </div>

          <section className="space-y-3 rounded-md border border-border p-4" aria-labelledby="scd-search-heading">
            <h2 id="scd-search-heading" className="text-sm font-medium">{t('search.title')}</h2>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                data-testid="scd-search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('search.placeholder')}
                className="min-h-11"
              />
              <Button type="button" data-testid="scd-search-button" onClick={() => void doSearch()} disabled={status !== 'idle' || !centerId}>
                {status === 'searching' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                <span className="ml-1.5">{t('search.action')}</span>
              </Button>
            </div>

            {searchError ? (
              <p role="alert" className="text-sm text-destructive" data-testid="scd-search-error">
                {t('states.searchFailed')}
              </p>
            ) : null}

            {searched && results.length === 0 ? (
              <p className="text-sm text-muted-foreground" data-testid="scd-search-empty">{t('search.empty')}</p>
            ) : null}

            {results.length > 0 ? (
              <ul className="space-y-1.5" data-testid="scd-search-results">
                {results.map((p) => (
                  <li key={p.id} className="rounded-md border border-border px-3 py-2 text-sm" data-testid="scd-result">
                    <button type="button" className="flex w-full items-center justify-between gap-2 text-left" data-testid="scd-select" onClick={() => void selectParty(p.id)}>
                      <span>
                        <span className="font-medium">{p.display_name}</span>
                        <span className="text-muted-foreground"> · {p.customer_type === 'company' ? t('type.company') : t('type.individual')}</span>
                        {p.phone ? <span className="text-muted-foreground"> · {p.phone}</span> : null}
                      </span>
                      <span className="text-primary underline-offset-4 hover:underline">{t('search.use')}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          {selected ? (
            <section className="space-y-3 rounded-md border border-border p-4" aria-labelledby="scd-selected-heading" data-testid="scd-selected">
              <div className="flex items-center justify-between gap-2">
                <h2 id="scd-selected-heading" className="text-sm font-medium">{t('selected.title')}</h2>
                <Button type="button" variant="outline" size="sm" data-testid="scd-edit-toggle" onClick={() => setEditing((v) => !v)}>
                  <Pencil className="h-3.5 w-3.5" />
                  <span className="ml-1.5">{editing ? t('selected.cancel') : t('selected.edit')}</span>
                </Button>
              </div>

              {!editing ? (
                <dl className="grid gap-1 text-sm sm:grid-cols-2" data-testid="scd-selected-detail">
                  <div><dt className="text-muted-foreground">{t('form.name')}</dt><dd>{selected.display_name}</dd></div>
                  <div><dt className="text-muted-foreground">{t('form.type')}</dt><dd>{selected.customer_type === 'company' ? t('type.company') : t('type.individual')}</dd></div>
                  {selected.phone ? <div><dt className="text-muted-foreground">{t('form.phone')}</dt><dd>{selected.phone}</dd></div> : null}
                  {selected.email ? <div><dt className="text-muted-foreground">{t('form.email')}</dt><dd>{selected.email}</dd></div> : null}
                  {selected.governorate ? <div><dt className="text-muted-foreground">{t('form.governorate')}</dt><dd>{selected.governorate}</dd></div> : null}
                </dl>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2" data-testid="scd-edit-form">
                  <div className="space-y-2">
                    <Label htmlFor="scd-edit-name">{t('form.name')}</Label>
                    <Input id="scd-edit-name" data-testid="scd-edit-name" value={editName} onChange={(e) => setEditName(e.target.value)} className="min-h-11" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="scd-edit-type">{t('form.type')}</Label>
                    <select id="scd-edit-type" data-testid="scd-edit-type" className="w-full rounded-md border border-border bg-background px-3 py-3 text-base" value={editType} onChange={(e) => setEditType(e.target.value as CustomerType)}>
                      <option value="individual">{t('type.individual')}</option>
                      <option value="company">{t('type.company')}</option>
                    </select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="scd-edit-phone">{t('form.phone')}</Label>
                    <Input id="scd-edit-phone" data-testid="scd-edit-phone" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} inputMode="tel" className="min-h-11" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="scd-edit-email">{t('form.email')}</Label>
                    <Input id="scd-edit-email" data-testid="scd-edit-email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} inputMode="email" className="min-h-11" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="scd-edit-governorate">{t('form.governorate')}</Label>
                    <Input id="scd-edit-governorate" data-testid="scd-edit-governorate" value={editGovernorate} onChange={(e) => setEditGovernorate(e.target.value)} className="min-h-11" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="scd-edit-consent">{t('form.consent')}</Label>
                    <select id="scd-edit-consent" data-testid="scd-edit-consent" className="w-full rounded-md border border-border bg-background px-3 py-3 text-base" value={editConsent} onChange={(e) => setEditConsent(e.target.value as ContactConsent)}>
                      {CONSENT_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{t(o.key)}</option>
                      ))}
                    </select>
                  </div>

                  {editDuplicate ? (
                    <div className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 sm:col-span-2" data-testid="scd-edit-duplicate">
                      <div className="flex items-center gap-2 text-sm font-medium">
                        <AlertTriangle className="h-4 w-4" />
                        {t('duplicate.title')}
                      </div>
                      <Label htmlFor="scd-edit-duplicate-reason">{t('duplicate.reason')}</Label>
                      <Input id="scd-edit-duplicate-reason" data-testid="scd-edit-duplicate-reason" value={editDuplicateReason} onChange={(e) => setEditDuplicateReason(e.target.value)} className="min-h-11" />
                      <Button type="button" data-testid="scd-edit-duplicate-confirm" disabled={!editDuplicateReason.trim()} onClick={() => void doCorrect(editMatchedIds, editDuplicateReason.trim())}>
                        {t('duplicate.confirmNew')}
                      </Button>
                    </div>
                  ) : null}

                  <div className="sm:col-span-2">
                    <Button type="button" data-testid="scd-edit-save" disabled={status === 'editing' || !editName.trim()} onClick={() => void doCorrect(null, null)}>
                      {status === 'editing' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      <span className="ml-1.5">{t('edit.save')}</span>
                    </Button>
                  </div>
                  {editError ? (
                    <p role="alert" className="text-sm text-destructive sm:col-span-2" data-testid="scd-edit-error">
                      {editStale ? t('edit.stale') : t('edit.failed')}
                    </p>
                  ) : null}
                </div>
              )}
            </section>
          ) : null}

          {selected && employeeId && selected.service_center_id === centerId && !editing ? (
            <ServiceCustomerAssetsPanel key={`${employeeId}:${centerId}:${selected.id}`}
              employeeId={employeeId} centerId={centerId} partyId={selected.id} />
          ) : null}

          <section className="space-y-3 rounded-md border border-border p-4" aria-labelledby="scd-register-heading">
            <h2 id="scd-register-heading" className="text-sm font-medium">{t('register.title')}</h2>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="scd-name">{t('form.name')}</Label>
                <Input id="scd-name" data-testid="scd-name-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('form.namePlaceholder')} className="min-h-11" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="scd-type">{t('form.type')}</Label>
                <select id="scd-type" data-testid="scd-type-select" className="w-full rounded-md border border-border bg-background px-3 py-3 text-base" value={customerType} onChange={(e) => setCustomerType(e.target.value as CustomerType)}>
                  <option value="individual">{t('type.individual')}</option>
                  <option value="company">{t('type.company')}</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="scd-phone">{t('form.phone')}</Label>
                <Input id="scd-phone" data-testid="scd-phone-input" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder={t('form.phonePlaceholder')} className="min-h-11" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="scd-email">{t('form.email')}</Label>
                <Input id="scd-email" data-testid="scd-email-input" value={email} onChange={(e) => setEmail(e.target.value)} inputMode="email" placeholder={t('form.emailPlaceholder')} className="min-h-11" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="scd-governorate">{t('form.governorate')}</Label>
                <Input id="scd-governorate" data-testid="scd-governorate-input" value={governorate} onChange={(e) => setGovernorate(e.target.value)} placeholder={t('form.governoratePlaceholder')} className="min-h-11" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="scd-consent">{t('form.consent')}</Label>
                <select id="scd-consent" data-testid="scd-consent-select" className="w-full rounded-md border border-border bg-background px-3 py-3 text-base" value={consent} onChange={(e) => setConsent(e.target.value as ContactConsent)}>
                  {CONSENT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{t(o.key)}</option>
                  ))}
                </select>
              </div>
            </div>

            {unresolved ? (
              <div className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3" data-testid="scd-unresolved-warning">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <AlertTriangle className="h-4 w-4" />
                  {t('states.unresolvedTitle')}
                </div>
                <p className="text-sm text-muted-foreground">{t('states.unresolvedBody')}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" data-testid="scd-unresolved-retry" onClick={() => void retryUnresolved()}>
                    <RefreshCw className="h-4 w-4" />
                    <span className="ml-1.5">{t('states.unresolvedRetry')}</span>
                  </Button>
                </div>
              </div>
            ) : null}

            {pendingDuplicate ? (
              <div className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3" data-testid="scd-duplicate-choices">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <AlertTriangle className="h-4 w-4" />
                  {t('duplicate.title')}
                </div>
                <p className="text-sm text-muted-foreground">{t('duplicate.explanation')}</p>
                {matchSetChanged ? (
                  <p role="alert" className="text-sm text-destructive" data-testid="scd-match-set-changed">{t('duplicate.matchSetChanged')}</p>
                ) : null}
                <div className="space-y-2">
                  <Label htmlFor="scd-duplicate-reason">{t('duplicate.reason')}</Label>
                  <Input id="scd-duplicate-reason" data-testid="scd-duplicate-reason" value={duplicateReason} onChange={(e) => setDuplicateReason(e.target.value)} className="min-h-11" />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" data-testid="scd-duplicate-confirm" disabled={status === 'submitting' || !duplicateReason.trim()} onClick={() => void doRegister(currentForm(), matchedPartyIds, duplicateReason.trim())}>
                    {t('duplicate.confirmNew')}
                  </Button>
                  <Button type="button" variant="outline" data-testid="scd-duplicate-cancel" onClick={() => setPendingDuplicate(false)}>
                    {t('duplicate.cancel')}
                  </Button>
                </div>
              </div>
            ) : null}

            <Button type="button" data-testid="scd-submit" disabled={!canSubmit} onClick={() => void doRegister(currentForm(), null, null)} className="min-h-12 w-full sm:w-auto">
              {status === 'submitting' ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
              <span className="ml-1.5">{t('register.action')}</span>
            </Button>

            {registerError ? (
              <p role="alert" className="text-sm text-destructive" data-testid="scd-register-error">
                {registerError.outcome === 'unknown' ? t('states.outcomeUnknown') : t('states.notSaved')}
              </p>
            ) : null}

            {created ? (
              <div className="flex items-start gap-2 rounded-md border border-green-500/40 bg-green-500/10 p-3 text-sm" data-testid="scd-success">
                <CheckCircle2 className="h-4 w-4 text-green-600" />
                <span>{t('states.saved')}: <strong>{created.display_name}</strong></span>
                {created.service_center_id === centerId && <Button type="button" variant="outline" size="sm"
                  data-testid="scd-use-created" onClick={() => void selectParty(created.id)}>{t('search.use')}</Button>}
              </div>
            ) : null}
          </section>
        </>
      )}
    </div>
  )
}

export default ServiceCustomerDirectoryPage
