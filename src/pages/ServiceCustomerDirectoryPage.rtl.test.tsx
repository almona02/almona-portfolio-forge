import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import i18n from '@/lib/i18n'

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'emp-1', role: 'support' }, loading: false, isProfileResolved: true }),
}))

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn() } }))

const listEmployeeServiceCenters = vi.fn()
const searchServiceCustomerParties = vi.fn()
const registerServiceCustomerParty = vi.fn()
const getServiceCustomerParty = vi.fn()
const correctServiceCustomerParty = vi.fn()

vi.mock('@/lib/serviceCustomerPartyApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/serviceCustomerPartyApi')>()
  return {
    ...actual,
    listEmployeeServiceCenters: (...a: unknown[]) => listEmployeeServiceCenters(...a),
    searchServiceCustomerParties: (...a: unknown[]) => searchServiceCustomerParties(...a),
    registerServiceCustomerParty: (...a: unknown[]) => registerServiceCustomerParty(...a),
    getServiceCustomerParty: (...a: unknown[]) => getServiceCustomerParty(...a),
    correctServiceCustomerParty: (...a: unknown[]) => correctServiceCustomerParty(...a),
  }
})

import { ServiceCustomerDirectoryPage } from './ServiceCustomerDirectoryPage'

const center = { id: 'c1', name: 'مركز القاهرة التجريبي', slug: 'cairo-pilot', governorate: 'Cairo', is_active: true }

describe('ServiceCustomerDirectoryPage — Arabic RTL', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    listEmployeeServiceCenters.mockResolvedValue([center])
    searchServiceCustomerParties.mockResolvedValue([])
    getServiceCustomerParty.mockResolvedValue({
      id: 'p1', service_center_id: 'c1', customer_type: 'individual', display_name: 'أحمد حسن',
      phone: '01012345678', phone_normalized: '+201012345678', email: null, governorate: null,
      contact_consent: 'unknown', revision: 1, created_by_employee_id: 'u1',
      created_at: '2026-12-22T00:00:00Z', updated_at: '2026-12-22T00:00:00Z',
    })
  })

  it('renders real Arabic strings and sets RTL document direction', async () => {
    await i18n.changeLanguage('ar')
    render(<ServiceCustomerDirectoryPage />)
    await screen.findByTestId('scd-submit')
    // Real Arabic translation (not a key fallback).
    expect(screen.getByText('عملاء الخدمة')).toBeInTheDocument()
    // RTL direction applied at the document level.
    expect(document.documentElement.dir).toBe('rtl')
    await i18n.changeLanguage('en')
  })
})
