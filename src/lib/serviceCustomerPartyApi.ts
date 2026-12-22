import { supabase } from '@/lib/supabase'

// ---------------------------------------------------------------------------
// AS-002B2-R1: account-free service customer party API.
// All operations route through the bounded, authorized RPCs; there is no
// direct table access from the browser. Actor identity is derived server-side
// from the authenticated session (auth.uid()); no actor field is sent.
// ---------------------------------------------------------------------------

export const CUSTOMER_DIRECTORY_DETAIL_CODES = [
  'duplicate_match_requires_confirmation',
  'stale_revision',
] as const
export type CustomerDirectoryDetailCode = (typeof CUSTOMER_DIRECTORY_DETAIL_CODES)[number]

export type ServiceCenter = {
  id: string
  name: string
  slug: string
  governorate: string | null
  is_active: boolean
}

export type CustomerType = 'individual' | 'company'
export type ContactConsent = 'unknown' | 'granted' | 'declined'

export type ServiceCustomerParty = {
  id: string
  service_center_id: string
  customer_type: CustomerType
  display_name: string
  phone: string | null
  phone_normalized: string | null
  email: string | null
  governorate: string | null
  contact_consent: ContactConsent
  revision: number
  created_by_employee_id: string
  created_at: string
  updated_at: string
}

/** `definite_rejection` = server answered with a code; `unknown` = network/transport
 *  failure whose server commitment is unknowable (must not be reported as "not saved"). */
export type ServiceCustomerPartyRpcError = Error & {
  code?: string
  status?: number
  details?: string | null
  hint?: string | null
  detailCode?: CustomerDirectoryDetailCode | string | null
  outcome: 'definite_rejection' | 'unknown'
}

function mapError(error: {
  message: string
  code?: string
  details?: string | null
  hint?: string | null
}): ServiceCustomerPartyRpcError {
  const err = new Error(error.message) as ServiceCustomerPartyRpcError
  err.code = error.code
  err.details = error.details ?? null
  err.hint = error.hint ?? null
  const detail = (error.details ?? '').trim()
  if (detail) err.detailCode = detail
  if (error.code === '42501') {
    err.status = 403
  } else if (detail === 'duplicate_match_requires_confirmation') {
    err.status = 409
  } else if (detail === 'stale_revision') {
    err.status = 409
  } else if (error.code === '23505') {
    err.status = 409
  } else if (error.code === '22023') {
    err.status = 422
  }
  // Only a real SQLSTATE is a definite server rejection; anything else (missing
  // code, gateway/proxy 5xx, transport) is an ambiguous/unknown outcome.
  err.outcome = error.code && /^[0-9A-Z]{5}$/.test(error.code) ? 'definite_rejection' : 'unknown'
  return err
}

function unknownOutcome(err: unknown): ServiceCustomerPartyRpcError {
  const e = new Error(err instanceof Error ? err.message : 'Network error') as ServiceCustomerPartyRpcError
  e.outcome = 'unknown'
  e.status = 0
  return e
}

/** Invoke an RPC and normalize a transport rejection into an `unknown` outcome. */
async function invoke<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  try {
    const { data, error } = await supabase.rpc(fn, args)
    if (error) {
      throw mapError({
        message: error.message,
        code: error.code,
        details: (error as { details?: string | null }).details ?? null,
        hint: (error as { hint?: string | null }).hint ?? null,
      })
    }
    return data as T
  } catch (err) {
    if (err instanceof Error && (err as ServiceCustomerPartyRpcError).outcome === 'definite_rejection') {
      throw err
    }
    throw unknownOutcome(err)
  }
}

export async function listEmployeeServiceCenters(): Promise<ServiceCenter[]> {
  const payload = await invoke<{ centers: ServiceCenter[] }>('list_employee_service_centers', {})
  return payload.centers ?? []
}

export type SearchCustomerPartiesInput = {
  centerId: string
  query?: string | null
  phone?: string | null
  customerType?: CustomerType | null
  limit?: number
}

export async function searchServiceCustomerParties(
  input: SearchCustomerPartiesInput,
): Promise<ServiceCustomerParty[]> {
  const payload = await invoke<{ parties: ServiceCustomerParty[] }>('search_service_customer_parties', {
    p_center_id: input.centerId,
    p_query: input.query ?? null,
    p_phone: input.phone ?? null,
    p_customer_type: input.customerType ?? null,
    p_limit: input.limit ?? 20,
  })
  return payload.parties ?? []
}

export type RegisterCustomerPartyInput = {
  centerId: string
  customerType: CustomerType
  displayName: string
  phone?: string | null
  email?: string | null
  governorate?: string | null
  contactConsent: ContactConsent
  idempotencyKey: string
  /** Exact canonical match set the caller confirms against; null = not confirmed. */
  confirmedMatchIds?: string[] | null
  duplicateReason?: string | null
}

export async function registerServiceCustomerParty(
  input: RegisterCustomerPartyInput,
): Promise<ServiceCustomerParty> {
  return invoke<ServiceCustomerParty>('register_service_customer_party', {
    p_center_id: input.centerId,
    p_customer_type: input.customerType,
    p_display_name: input.displayName,
    p_phone: input.phone ?? null,
    p_email: input.email ?? null,
    p_governorate: input.governorate ?? null,
    p_contact_consent: input.contactConsent,
    p_idempotency_key: input.idempotencyKey,
    p_confirmed_match_ids: input.confirmedMatchIds ?? null,
    p_duplicate_reason: input.duplicateReason ?? null,
  })
}

export async function getServiceCustomerParty(partyId: string): Promise<ServiceCustomerParty> {
  return invoke<ServiceCustomerParty>('get_service_customer_party', { p_party_id: partyId })
}

export type CorrectCustomerPartyInput = {
  partyId: string
  expectedRevision: number
  customerType?: CustomerType | null
  displayName?: string | null
  phone?: string | null
  email?: string | null
  governorate?: string | null
  contactConsent?: ContactConsent | null
  correctionReason?: string | null
  confirmedMatchIds?: string[] | null
  duplicateReason?: string | null
}

export async function correctServiceCustomerParty(
  input: CorrectCustomerPartyInput,
): Promise<ServiceCustomerParty> {
  return invoke<ServiceCustomerParty>('correct_service_customer_party', {
    p_party_id: input.partyId,
    p_expected_revision: input.expectedRevision,
    p_customer_type: input.customerType ?? null,
    p_display_name: input.displayName ?? null,
    p_phone: input.phone ?? null,
    p_email: input.email ?? null,
    p_governorate: input.governorate ?? null,
    p_contact_consent: input.contactConsent ?? null,
    p_correction_reason: input.correctionReason ?? null,
    p_confirmed_match_ids: input.confirmedMatchIds ?? null,
    p_duplicate_reason: input.duplicateReason ?? null,
  })
}

/** Stable idempotency key per logical submission; reused across retries/reloads. */
export function newCustomerPartyIdempotencyKey(): string {
  const rand = crypto.getRandomValues(new Uint32Array(2))
  return `cust-${Date.now().toString(36)}-${rand[0].toString(36)}${rand[1].toString(36)}`
}

// ---------------------------------------------------------------------------
// Durable registration lifecycle (F3): the pending idempotency key is persisted
// across reloads, scoped to the employee and the logical submission (payload
// fingerprint). A changed customer/center produces a new fingerprint -> a new
// key, so a stale duplicate confirmation never carries over.
// ---------------------------------------------------------------------------

function hashString(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) + h + s.charCodeAt(i)) | 0
  }
  return (h >>> 0).toString(36)
}

export type CustomerPartyForm = {
  centerId: string
  customerType: CustomerType
  displayName: string
  phone: string
  email: string
  governorate: string
  contactConsent: ContactConsent
}

export function customerPartyFingerprint(input: CustomerPartyForm): string {
  const parts = [
    input.centerId,
    input.customerType,
    input.displayName.trim(),
    (input.phone ?? '').trim(),
    (input.email ?? '').trim(),
    (input.governorate ?? '').trim(),
    input.contactConsent,
  ]
  return hashString(parts.join('\u001f'))
}

export type PendingCustomerPartySubmission = {
  idempotencyKey: string
  fingerprint: string
  /** Unknown-outcome submissions must be reconciled before a new logical submission. */
  unresolved: boolean
  /** Sorted matching party ids captured when the duplicate was detected. */
  matchedPartyIds: string[]
}

// In-memory-only original form (NOT persisted to localStorage) so an unresolved
// submission can be retried within the session without storing raw PII on disk.
type MemorySubmission = PendingCustomerPartySubmission & { form: CustomerPartyForm }
const memorySubmissions = new Map<string, MemorySubmission>()

const SUBMISSION_PREFIX = 'almona:as002b2:customer-party:submission:'

export function loadPendingSubmission(employeeId: string): PendingCustomerPartySubmission | null {
  try {
    const raw = localStorage.getItem(SUBMISSION_PREFIX + employeeId)
    if (raw) {
      const parsed = JSON.parse(raw) as PendingCustomerPartySubmission
      if (parsed.idempotencyKey && parsed.fingerprint) return parsed
    }
  } catch {
    /* fall through to in-memory */
  }
  const mem = memorySubmissions.get(employeeId)
  return mem ? { idempotencyKey: mem.idempotencyKey, fingerprint: mem.fingerprint, unresolved: mem.unresolved, matchedPartyIds: mem.matchedPartyIds } : null
}

export function savePendingSubmission(employeeId: string, sub: PendingCustomerPartySubmission, form: CustomerPartyForm): void {
  memorySubmissions.set(employeeId, { ...sub, form })
  const persisted: PendingCustomerPartySubmission = { idempotencyKey: sub.idempotencyKey, fingerprint: sub.fingerprint, unresolved: sub.unresolved, matchedPartyIds: sub.matchedPartyIds }
  try {
    localStorage.setItem(SUBMISSION_PREFIX + employeeId, JSON.stringify(persisted))
  } catch {
    /* storage unavailable — in-memory fallback already set */
  }
}

/** Original form for an unresolved submission (in-memory only; null after reload). */
export function loadPendingForm(employeeId: string): CustomerPartyForm | null {
  return memorySubmissions.get(employeeId)?.form ?? null
}

export function clearPendingSubmission(employeeId: string): void {
  memorySubmissions.delete(employeeId)
  try {
    localStorage.removeItem(SUBMISSION_PREFIX + employeeId)
  } catch {
    /* ignore */
  }
}

/** Parse the duplicate-match HINT (comma-separated UUIDs) into a sorted id list. */
export function parseDuplicateMatchHint(hint: string | null | undefined): string[] {
  const ids = (hint ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  return [...new Set(ids)].sort()
}
