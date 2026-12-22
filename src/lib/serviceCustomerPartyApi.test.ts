import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
  },
}))

import {
  listEmployeeServiceCenters,
  searchServiceCustomerParties,
  registerServiceCustomerParty,
  correctServiceCustomerParty,
  newCustomerPartyIdempotencyKey,
  customerPartyFingerprint,
  loadPendingSubmission,
  savePendingSubmission,
  clearPendingSubmission,
  loadPendingForm,
  parseDuplicateMatchHint,
} from './serviceCustomerPartyApi'

describe('serviceCustomerPartyApi (AS-002B2-R1)', () => {
  beforeEach(() => {
    rpc.mockReset()
    localStorage.clear()
    clearPendingSubmission('emp-1')
  })

  it('maps an authz deny to 403', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Role not permitted', code: '42501', details: null, hint: null } })
    await expect(listEmployeeServiceCenters()).rejects.toMatchObject({ status: 403, outcome: 'definite_rejection' })
  })

  it('returns the centers list from the RPC', async () => {
    rpc.mockResolvedValue({ data: { centers: [{ id: 'c1', name: 'Cairo', slug: 'cairo', governorate: 'Cairo', is_active: true }] }, error: null })
    const centers = await listEmployeeServiceCenters()
    expect(centers).toHaveLength(1)
    expect(rpc).toHaveBeenCalledWith('list_employee_service_centers', {})
  })

  it('forwards search arguments to the RPC', async () => {
    rpc.mockResolvedValue({ data: { parties: [] }, error: null })
    await searchServiceCustomerParties({ centerId: 'c1', query: 'Ahmed', phone: '010', customerType: 'individual' })
    expect(rpc).toHaveBeenCalledWith('search_service_customer_parties', {
      p_center_id: 'c1', p_query: 'Ahmed', p_phone: '010', p_customer_type: 'individual', p_limit: 20,
    })
  })

  it('never sends an actor field on registration (no spoofing surface)', async () => {
    rpc.mockResolvedValue({ data: { id: 'p1' }, error: null })
    await registerServiceCustomerParty({
      centerId: 'c1', customerType: 'individual', displayName: 'Ahmed', contactConsent: 'unknown', idempotencyKey: 'k1',
    })
    const [, args] = rpc.mock.calls[0]
    expect(args).not.toHaveProperty('p_actor_id')
    expect(args).not.toHaveProperty('p_employee_id')
    expect(args.p_idempotency_key).toBe('k1')
  })

  it('maps duplicate-match rejection to 409 with the detail code', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Possible duplicate', code: '23505', details: 'duplicate_match_requires_confirmation', hint: 'id1,id2' } })
    await expect(registerServiceCustomerParty({
      centerId: 'c1', customerType: 'individual', displayName: 'Ahmed', contactConsent: 'unknown', idempotencyKey: 'k1',
    })).rejects.toMatchObject({ status: 409, detailCode: 'duplicate_match_requires_confirmation', outcome: 'definite_rejection' })
  })

  it('maps stale-revision correction to 409 and forwards confirmation params', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Stale revision', code: '40001', details: 'stale_revision', hint: '2' } })
    await expect(correctServiceCustomerParty({ partyId: 'p1', expectedRevision: 1, displayName: 'X' })).rejects.toMatchObject({
      status: 409, detailCode: 'stale_revision', outcome: 'definite_rejection',
    })
    expect(rpc).toHaveBeenCalledWith('correct_service_customer_party', expect.objectContaining({
      p_confirmed_match_ids: null, p_duplicate_reason: null,
    }))
  })

  it('forwards the confirmed match ids on registration', async () => {
    rpc.mockResolvedValue({ data: { id: 'p1' }, error: null })
    await registerServiceCustomerParty({
      centerId: 'c1', customerType: 'individual', displayName: 'Ahmed', contactConsent: 'unknown', idempotencyKey: 'k1',
      confirmedMatchIds: ['m1', 'm2'], duplicateReason: 'shared phone',
    })
    const [, args] = rpc.mock.calls[0]
    expect(args.p_confirmed_match_ids).toEqual(['m1', 'm2'])
  })

  it('classifies a transport failure as an unknown outcome (not "not saved")', async () => {
    rpc.mockRejectedValue(new Error('Failed to fetch'))
    await expect(registerServiceCustomerParty({
      centerId: 'c1', customerType: 'individual', displayName: 'Ahmed', contactConsent: 'unknown', idempotencyKey: 'k1',
    })).rejects.toMatchObject({ outcome: 'unknown' })
  })

  it('classifies a non-SQLSTATE (gateway/proxy) error as unknown', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Bad gateway', code: 'HTTP502', details: null, hint: null } })
    await expect(registerServiceCustomerParty({
      centerId: 'c1', customerType: 'individual', displayName: 'Ahmed', contactConsent: 'unknown', idempotencyKey: 'k1',
    })).rejects.toMatchObject({ outcome: 'unknown' })
  })

  it('parses and sorts duplicate-match hint ids', () => {
    expect(parseDuplicateMatchHint('id2, id1, id2')).toEqual(['id1', 'id2'])
    expect(parseDuplicateMatchHint(null)).toEqual([])
    expect(parseDuplicateMatchHint('')).toEqual([])
  })

  it('falls back to in-memory storage when localStorage is unavailable', () => {
    const getSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('disabled') })
    const setSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('disabled') })
    const form = { centerId: 'c1', customerType: 'individual' as const, displayName: 'Ahmed', phone: '', email: '', governorate: '', contactConsent: 'unknown' as const }
    savePendingSubmission('emp-1', { idempotencyKey: 'k', fingerprint: 'fp', unresolved: true, matchedPartyIds: [] }, form)
    expect(loadPendingSubmission('emp-1')).toEqual({ idempotencyKey: 'k', fingerprint: 'fp', unresolved: true, matchedPartyIds: [] })
    expect(loadPendingForm('emp-1')).toEqual(form)
    getSpy.mockRestore()
    setSpy.mockRestore()
  })

  it('generates stable, distinct idempotency keys', () => {
    const a = newCustomerPartyIdempotencyKey()
    const b = newCustomerPartyIdempotencyKey()
    expect(a).toMatch(/^cust-/)
    expect(a).not.toBe(b)
  })

  it('fingerprint is deterministic and changes with the payload', () => {
    const base = { centerId: 'c1', customerType: 'individual' as const, displayName: 'Ahmed', phone: '', email: '', governorate: '', contactConsent: 'unknown' as const }
    expect(customerPartyFingerprint(base)).toBe(customerPartyFingerprint(base))
    expect(customerPartyFingerprint({ ...base, displayName: 'Other' })).not.toBe(customerPartyFingerprint(base))
    expect(customerPartyFingerprint({ ...base, centerId: 'c2' })).not.toBe(customerPartyFingerprint(base))
  })

  it('persists and clears the pending submission scoped to the employee', () => {
    const form = { centerId: 'c1', customerType: 'individual' as const, displayName: 'Ahmed', phone: '', email: '', governorate: '', contactConsent: 'unknown' as const }
    expect(loadPendingSubmission('emp-1')).toBeNull()
    savePendingSubmission('emp-1', { idempotencyKey: 'k1', fingerprint: 'fp1', unresolved: false, matchedPartyIds: [] }, form)
    expect(loadPendingSubmission('emp-1')).toEqual({ idempotencyKey: 'k1', fingerprint: 'fp1', unresolved: false, matchedPartyIds: [] })
    expect(loadPendingSubmission('emp-2')).toBeNull()
    clearPendingSubmission('emp-1')
    expect(loadPendingSubmission('emp-1')).toBeNull()
    expect(loadPendingForm('emp-1')).toBeNull()
  })
})
