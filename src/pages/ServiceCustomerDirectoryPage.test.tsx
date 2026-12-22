import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import enLocale from '../../locales/en/serviceCustomers.json'
import arLocale from '../../locales/ar/serviceCustomers.json'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', isInitialized: true },
    ready: true,
  }),
}))

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'emp-1', role: 'support' }, loading: false, isProfileResolved: true }),
}))

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn() } }))

const listEmployeeServiceCenters = vi.fn()
const searchServiceCustomerParties = vi.fn()
const registerServiceCustomerParty = vi.fn()
const getServiceCustomerParty = vi.fn()
const correctServiceCustomerParty = vi.fn()
let keyCounter = 0

vi.mock('@/lib/serviceCustomerPartyApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/serviceCustomerPartyApi')>()
  return {
    ...actual,
    listEmployeeServiceCenters: (...a: unknown[]) => listEmployeeServiceCenters(...a),
    searchServiceCustomerParties: (...a: unknown[]) => searchServiceCustomerParties(...a),
    registerServiceCustomerParty: (...a: unknown[]) => registerServiceCustomerParty(...a),
    getServiceCustomerParty: (...a: unknown[]) => getServiceCustomerParty(...a),
    correctServiceCustomerParty: (...a: unknown[]) => correctServiceCustomerParty(...a),
    newCustomerPartyIdempotencyKey: () => `key-${++keyCounter}`,
  }
})

import { ServiceCustomerDirectoryPage } from './ServiceCustomerDirectoryPage'
import { clearPendingSubmission } from '@/lib/serviceCustomerPartyApi'

const center = { id: 'c1', name: 'Cairo Pilot Center', slug: 'cairo-pilot', governorate: 'Cairo', is_active: true }
const center2 = { id: 'c2', name: 'Alex Center', slug: 'alex', governorate: 'Alex', is_active: true }
const party = {
  id: 'p1', service_center_id: 'c1', customer_type: 'individual', display_name: 'Ahmed Hassan',
  phone: '01012345678', phone_normalized: '+201012345678', email: null, governorate: null,
  contact_consent: 'unknown', revision: 1, created_by_employee_id: 'u1',
  created_at: '2026-12-22T00:00:00Z', updated_at: '2026-12-22T00:00:00Z',
}

function renderPage() {
  return render(<ServiceCustomerDirectoryPage />)
}

describe('ServiceCustomerDirectoryPage (AS-002B2-R1)', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    keyCounter = 0
    localStorage.clear()
    clearPendingSubmission('emp-1')
    listEmployeeServiceCenters.mockResolvedValue([center])
    searchServiceCustomerParties.mockResolvedValue([])
    getServiceCustomerParty.mockResolvedValue(party)
  })

  it('renders loading then the registration form', async () => {
    renderPage()
    expect(screen.getByTestId('scd-loading')).toBeInTheDocument()
    await screen.findByTestId('scd-submit')
    expect(screen.getByTestId('scd-name-input')).toBeInTheDocument()
  })

  it('shows confirmed-success state and clears the pending submission', async () => {
    registerServiceCustomerParty.mockResolvedValue(party)
    renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-name-input'), { target: { value: 'Ahmed Hassan' } })
    fireEvent.click(screen.getByTestId('scd-submit'))
    await screen.findByTestId('scd-success')
    expect(screen.getByTestId('scd-success').textContent).toContain('Ahmed Hassan')
    expect(localStorage.getItem('almona:as002b2:customer-party:submission:emp-1')).toBeNull()
  })

  it('a definite rejection reconciles the pending submission (fresh key on reload)', async () => {
    registerServiceCustomerParty.mockRejectedValue(
      Object.assign(new Error('denied'), { code: '42501', outcome: 'definite_rejection' }),
    )
    const first = renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-name-input'), { target: { value: 'Ahmed' } })
    fireEvent.click(screen.getByTestId('scd-submit'))
    await screen.findByTestId('scd-register-error')
    first.unmount()

    // Re-render (reload): the definite rejection reconciled the submission, so a
    // fresh logical submission gets a fresh key.
    const second = renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-name-input'), { target: { value: 'Ahmed' } })
    fireEvent.click(screen.getByTestId('scd-submit'))
    await waitFor(() => expect(registerServiceCustomerParty).toHaveBeenCalledTimes(2))
    const keys = registerServiceCustomerParty.mock.calls.map((c) => c[0].idempotencyKey)
    expect(keys[0]).not.toBe(keys[1])
    second.unmount()
  })

  it('rotates the idempotency key when the payload changes (no stale confirmation)', async () => {
    registerServiceCustomerParty.mockRejectedValue(
      Object.assign(new Error('denied'), { code: '42501', outcome: 'definite_rejection' }),
    )
    renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-name-input'), { target: { value: 'Ahmed' } })
    fireEvent.click(screen.getByTestId('scd-submit'))
    await screen.findByTestId('scd-register-error')

    fireEvent.change(screen.getByTestId('scd-name-input'), { target: { value: 'Ahmed Changed' } })
    fireEvent.click(screen.getByTestId('scd-submit'))
    await waitFor(() => expect(registerServiceCustomerParty).toHaveBeenCalledTimes(2))
    const keys = registerServiceCustomerParty.mock.calls.map((c) => c[0].idempotencyKey)
    expect(keys[0]).not.toBe(keys[1])
  })

  it('enforces duplicate confirmation and offers reuse of an existing customer', async () => {
    registerServiceCustomerParty
      .mockRejectedValueOnce(
        Object.assign(new Error('duplicate'), { code: '23505', details: 'duplicate_match_requires_confirmation', detailCode: 'duplicate_match_requires_confirmation', outcome: 'definite_rejection' }),
      )
      .mockResolvedValueOnce(party)
    searchServiceCustomerParties.mockResolvedValue([party])
    renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-name-input'), { target: { value: 'Ahmed Hassan' } })
    fireEvent.change(screen.getByTestId('scd-phone-input'), { target: { value: '01012345678' } })
    fireEvent.click(screen.getByTestId('scd-submit'))

    await screen.findByTestId('scd-duplicate-choices')
    // Reuse existing customer via search results.
    fireEvent.click(screen.getByTestId('scd-select'))
    await screen.findByTestId('scd-selected')
    expect(getServiceCustomerParty).toHaveBeenCalledWith('p1')
  })

  it('selects and edits an existing customer, surfacing stale-revision', async () => {
    searchServiceCustomerParties.mockResolvedValue([party])
    correctServiceCustomerParty.mockRejectedValue(
      Object.assign(new Error('stale'), { code: '40001', details: 'stale_revision', detailCode: 'stale_revision', outcome: 'definite_rejection' }),
    )
    renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-search-input'), { target: { value: 'Ahmed' } })
    fireEvent.click(screen.getByTestId('scd-search-button'))
    await screen.findByTestId('scd-select')
    fireEvent.click(screen.getByTestId('scd-select'))
    await screen.findByTestId('scd-selected')
    expect(screen.getByTestId('scd-selected').textContent).toContain('Ahmed Hassan')

    fireEvent.click(screen.getByTestId('scd-edit-toggle'))
    await screen.findByTestId('scd-edit-save')
    fireEvent.change(screen.getByTestId('scd-edit-name'), { target: { value: 'Ahmed H.' } })
    fireEvent.click(screen.getByTestId('scd-edit-save'))
    await screen.findByTestId('scd-edit-error')
    expect(screen.getByTestId('scd-edit-error').textContent).toContain('stale')
    expect(correctServiceCustomerParty).toHaveBeenCalledWith(
      expect.objectContaining({ partyId: 'p1', expectedRevision: 1, displayName: 'Ahmed H.' }),
    )
  })

  it('sends empty string (clear) for optional fields, not NULL (unchanged)', async () => {
    searchServiceCustomerParties.mockResolvedValue([party])
    correctServiceCustomerParty.mockResolvedValue({ ...party, phone: null, email: null, governorate: null, revision: 2 })
    renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-search-input'), { target: { value: 'Ahmed' } })
    fireEvent.click(screen.getByTestId('scd-search-button'))
    await screen.findByTestId('scd-select')
    fireEvent.click(screen.getByTestId('scd-select'))
    await screen.findByTestId('scd-selected')
    fireEvent.click(screen.getByTestId('scd-edit-toggle'))
    await screen.findByTestId('scd-edit-save')
    fireEvent.change(screen.getByTestId('scd-edit-phone'), { target: { value: '' } })
    fireEvent.click(screen.getByTestId('scd-edit-save'))
    await waitFor(() => expect(correctServiceCustomerParty).toHaveBeenCalled())
    expect(correctServiceCustomerParty).toHaveBeenCalledWith(
      expect.objectContaining({ phone: '' }),
    )
  })

  it('confirms a duplicate correction through the edit interface', async () => {
    searchServiceCustomerParties.mockResolvedValue([party])
    correctServiceCustomerParty
      .mockRejectedValueOnce(
        Object.assign(new Error('dup'), { code: '23505', details: 'duplicate_match_requires_confirmation', detailCode: 'duplicate_match_requires_confirmation', hint: 'p0', outcome: 'definite_rejection' }),
      )
      .mockResolvedValueOnce({ ...party, revision: 2 })
    renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-search-input'), { target: { value: 'Ahmed' } })
    fireEvent.click(screen.getByTestId('scd-search-button'))
    await screen.findByTestId('scd-select')
    fireEvent.click(screen.getByTestId('scd-select'))
    await screen.findByTestId('scd-selected')
    fireEvent.click(screen.getByTestId('scd-edit-toggle'))
    await screen.findByTestId('scd-edit-save')
    fireEvent.change(screen.getByTestId('scd-edit-phone'), { target: { value: '01099999999' } })
    fireEvent.click(screen.getByTestId('scd-edit-save'))
    await screen.findByTestId('scd-edit-duplicate')
    fireEvent.change(screen.getByTestId('scd-edit-duplicate-reason'), { target: { value: 'shared phone' } })
    fireEvent.click(screen.getByTestId('scd-edit-duplicate-confirm'))
    await waitFor(() => {
      expect(correctServiceCustomerParty).toHaveBeenLastCalledWith(
        expect.objectContaining({ confirmedMatchIds: ['p0'], duplicateReason: 'shared phone' }),
      )
    })
  })

  it('correction renewed confirmation succeeds after a match-set change {A} -> {A,B}', async () => {
    searchServiceCustomerParties.mockResolvedValue([party])
    correctServiceCustomerParty
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505', details: 'duplicate_match_requires_confirmation', detailCode: 'duplicate_match_requires_confirmation', hint: 'p0', outcome: 'definite_rejection' }))
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505', details: 'duplicate_match_requires_confirmation', detailCode: 'duplicate_match_requires_confirmation', hint: 'p0,p1', outcome: 'definite_rejection' }))
      .mockResolvedValueOnce({ ...party, revision: 2 })
    renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-search-input'), { target: { value: 'Ahmed' } })
    fireEvent.click(screen.getByTestId('scd-search-button'))
    await screen.findByTestId('scd-select')
    fireEvent.click(screen.getByTestId('scd-select'))
    await screen.findByTestId('scd-selected')
    fireEvent.click(screen.getByTestId('scd-edit-toggle'))
    await screen.findByTestId('scd-edit-save')
    fireEvent.change(screen.getByTestId('scd-edit-phone'), { target: { value: '01099999999' } })
    fireEvent.click(screen.getByTestId('scd-edit-save'))
    await screen.findByTestId('scd-edit-duplicate')
    fireEvent.change(screen.getByTestId('scd-edit-duplicate-reason'), { target: { value: 'reason for A only' } })
    fireEvent.click(screen.getByTestId('scd-edit-duplicate-confirm'))
    await screen.findByTestId('scd-edit-duplicate')
    // Match set changed {A} -> {A,B}: stale reason cleared -> confirmation disabled.
    expect(screen.getByTestId('scd-edit-duplicate-confirm')).toBeDisabled()
    expect((screen.getByTestId('scd-edit-duplicate-reason') as HTMLInputElement).value).toBe('')
    // Renewed confirmation with a fresh reason and the updated match ids succeeds.
    fireEvent.change(screen.getByTestId('scd-edit-duplicate-reason'), { target: { value: 'reason for both' } })
    fireEvent.click(screen.getByTestId('scd-edit-duplicate-confirm'))
    await waitFor(() => {
      expect(correctServiceCustomerParty).toHaveBeenLastCalledWith(
        expect.objectContaining({ confirmedMatchIds: ['p0', 'p1'], duplicateReason: 'reason for both' }),
      )
    })
  })

  it('reports an unknown outcome for a transport failure (not "not saved")', async () => {
    registerServiceCustomerParty.mockRejectedValue(Object.assign(new Error('Failed to fetch'), { outcome: 'unknown' }))
    renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-name-input'), { target: { value: 'Ahmed' } })
    fireEvent.click(screen.getByTestId('scd-submit'))
    await screen.findByTestId('scd-register-error')
    expect(screen.getByTestId('scd-register-error').textContent).toContain('outcomeUnknown')
  })

  it('reports not-saved for a definite rejection', async () => {
    registerServiceCustomerParty.mockRejectedValue(
      Object.assign(new Error('nope'), { code: '22023', outcome: 'definite_rejection' }),
    )
    renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-name-input'), { target: { value: 'Ahmed' } })
    fireEvent.click(screen.getByTestId('scd-submit'))
    await screen.findByTestId('scd-register-error')
    expect(screen.getByTestId('scd-register-error').textContent).toContain('notSaved')
  })

  it('reports staff-only when the centers RPC is denied', async () => {
    listEmployeeServiceCenters.mockRejectedValue(Object.assign(new Error('denied'), { code: '42501', outcome: 'definite_rejection', status: 403 }))
    renderPage()
    await screen.findByTestId('scd-error')
    expect(screen.getByTestId('scd-error').textContent).toContain('staffOnly')
  })

  it('stale confirmation cannot be submitted after a match-set change', async () => {
    registerServiceCustomerParty
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505', details: 'duplicate_match_requires_confirmation', detailCode: 'duplicate_match_requires_confirmation', hint: 'p0', outcome: 'definite_rejection' }))
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505', details: 'duplicate_match_requires_confirmation', detailCode: 'duplicate_match_requires_confirmation', hint: 'p0,p1', outcome: 'definite_rejection' }))
    renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-name-input'), { target: { value: 'Ahmed' } })
    fireEvent.change(screen.getByTestId('scd-phone-input'), { target: { value: '01012345678' } })
    fireEvent.click(screen.getByTestId('scd-submit'))
    await screen.findByTestId('scd-duplicate-choices')
    fireEvent.change(screen.getByTestId('scd-duplicate-reason'), { target: { value: 'shared' } })
    // Confirm against the current set {p0}.
    fireEvent.click(screen.getByTestId('scd-duplicate-confirm'))
    await screen.findByTestId('scd-match-set-changed')
    // Match set changed -> reason cleared -> stale confirmation cannot be submitted.
    expect(screen.getByTestId('scd-duplicate-confirm')).toBeDisabled()
    expect(registerServiceCustomerParty).toHaveBeenLastCalledWith(
      expect.objectContaining({ confirmedMatchIds: ['p0'] }),
    )
  })

  it('unresolved submission blocks a changed payload and retries with the original key', async () => {
    registerServiceCustomerParty
      .mockRejectedValueOnce(Object.assign(new Error('fetch'), { outcome: 'unknown' }))
      .mockResolvedValueOnce(party)
    renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-name-input'), { target: { value: 'Ahmed' } })
    fireEvent.click(screen.getByTestId('scd-submit'))
    await screen.findByTestId('scd-unresolved-warning')
    // Change the payload -> new submission is blocked.
    fireEvent.change(screen.getByTestId('scd-name-input'), { target: { value: 'Changed' } })
    expect(screen.getByTestId('scd-submit')).toBeDisabled()
    // Retry original reuses the original key.
    fireEvent.click(screen.getByTestId('scd-unresolved-retry'))
    await waitFor(() => expect(registerServiceCustomerParty).toHaveBeenCalledTimes(2))
    const keys = registerServiceCustomerParty.mock.calls.map((c) => c[0].idempotencyKey)
    expect(keys[0]).toBe(keys[1])
  })

  it('unresolved recovery survives reload', async () => {
    registerServiceCustomerParty.mockRejectedValue(Object.assign(new Error('fetch'), { outcome: 'unknown' }))
    const first = renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-name-input'), { target: { value: 'Ahmed' } })
    fireEvent.click(screen.getByTestId('scd-submit'))
    await screen.findByTestId('scd-unresolved-warning')
    first.unmount()
    const second = renderPage()
    await screen.findByTestId('scd-unresolved-warning')
    expect(second.getByTestId('scd-unresolved-warning')).toBeInTheDocument()
    second.unmount()
  })

  it('center switching does not transfer the unresolved submission', async () => {
    listEmployeeServiceCenters.mockResolvedValue([center, center2])
    registerServiceCustomerParty.mockRejectedValue(Object.assign(new Error('fetch'), { outcome: 'unknown' }))
    renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-name-input'), { target: { value: 'Ahmed' } })
    fireEvent.click(screen.getByTestId('scd-submit'))
    await screen.findByTestId('scd-unresolved-warning')
    fireEvent.change(screen.getByTestId('scd-centers'), { target: { value: 'c2' } })
    // The old center's unresolved submission must not authorize a new one.
    expect(screen.getByTestId('scd-submit')).toBeDisabled()
  })

  it('renewed confirmation succeeds against refreshed candidates', async () => {
    registerServiceCustomerParty
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505', details: 'duplicate_match_requires_confirmation', detailCode: 'duplicate_match_requires_confirmation', hint: 'p0', outcome: 'definite_rejection' }))
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505', details: 'duplicate_match_requires_confirmation', detailCode: 'duplicate_match_requires_confirmation', hint: 'p0,p1', outcome: 'definite_rejection' }))
      .mockResolvedValueOnce(party)
    renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-name-input'), { target: { value: 'Ahmed' } })
    fireEvent.change(screen.getByTestId('scd-phone-input'), { target: { value: '01012345678' } })
    fireEvent.click(screen.getByTestId('scd-submit'))
    await screen.findByTestId('scd-duplicate-choices')
    fireEvent.change(screen.getByTestId('scd-duplicate-reason'), { target: { value: 'shared' } })
    fireEvent.click(screen.getByTestId('scd-duplicate-confirm'))
    await screen.findByTestId('scd-match-set-changed')
    expect(screen.getByTestId('scd-duplicate-confirm')).toBeDisabled()
    // Renewed confirmation against refreshed candidates succeeds.
    fireEvent.change(screen.getByTestId('scd-duplicate-reason'), { target: { value: 'shared again' } })
    expect(screen.getByTestId('scd-duplicate-confirm')).toBeEnabled()
    fireEvent.click(screen.getByTestId('scd-duplicate-confirm'))
    await screen.findByTestId('scd-success')
    expect(registerServiceCustomerParty).toHaveBeenLastCalledWith(
      expect.objectContaining({ confirmedMatchIds: ['p0', 'p1'], duplicateReason: 'shared again' }),
    )
  })

  it('recovers a committed registration whose response was lost', async () => {
    registerServiceCustomerParty
      .mockRejectedValueOnce(Object.assign(new Error('fetch'), { outcome: 'unknown' }))
      .mockResolvedValueOnce(party)
    renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-name-input'), { target: { value: 'Ahmed' } })
    fireEvent.click(screen.getByTestId('scd-submit'))
    await screen.findByTestId('scd-unresolved-warning')
    fireEvent.click(screen.getByTestId('scd-unresolved-retry'))
    await screen.findByTestId('scd-success')
    const keys = registerServiceCustomerParty.mock.calls.map((c) => c[0].idempotencyKey)
    expect(keys[0]).toBe(keys[1])
  })

  it('has no unrestricted discard and reconciles on a definite rejection', async () => {
    registerServiceCustomerParty
      .mockRejectedValueOnce(Object.assign(new Error('fetch'), { outcome: 'unknown' }))
      .mockRejectedValueOnce(Object.assign(new Error('bad'), { code: '22023', outcome: 'definite_rejection' }))
    renderPage()
    await screen.findByTestId('scd-submit')
    fireEvent.change(screen.getByTestId('scd-name-input'), { target: { value: 'Ahmed' } })
    fireEvent.click(screen.getByTestId('scd-submit'))
    await screen.findByTestId('scd-unresolved-warning')
    expect(screen.queryByTestId('scd-reconcile-unresolved')).toBeNull()
    fireEvent.click(screen.getByTestId('scd-unresolved-retry'))
    await waitFor(() => expect(screen.queryByTestId('scd-unresolved-warning')).toBeNull())
    expect(screen.getByTestId('scd-submit')).toBeEnabled()
  })

  it('has full Arabic translation coverage (key parity)', () => {
    const walk = (obj: Record<string, unknown>, prefix = ''): string[] => {
      const keys: string[] = []
      for (const [k, v] of Object.entries(obj)) {
        const path = prefix ? `${prefix}.${k}` : k
        if (v && typeof v === 'object') keys.push(...walk(v as Record<string, unknown>, path))
        else keys.push(path)
      }
      return keys
    }
    const enKeys = walk(enLocale as unknown as Record<string, unknown>)
    const arTree = arLocale as unknown as Record<string, unknown>
    const missing = enKeys.filter((k) => {
      const parts = k.split('.')
      let node: unknown = arTree
      for (const p of parts) {
        if (node && typeof node === 'object') node = (node as Record<string, unknown>)[p]
        else return true
      }
      return node === undefined
    })
    expect(missing).toEqual([])
  })
})
