import { beforeEach, describe, expect, it } from 'vitest'
import { acquireSubmissionKey, clearSubmissionKey } from './pendingSubmission'

describe('pendingSubmission idempotency key lifecycle', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  it('returns the same key across repeated acquires (retry/reload persistence)', () => {
    const k1 = acquireSubmissionKey('user-a')
    const k2 = acquireSubmissionKey('user-a')
    expect(k1).toBe(k2)
    expect(k1.length).toBeGreaterThan(0)
  })

  it('returns a fresh key after clear (a new ticket receives a new key)', () => {
    const k1 = acquireSubmissionKey('user-a')
    clearSubmissionKey('user-a')
    const k2 = acquireSubmissionKey('user-a')
    expect(k2).not.toBe(k1)
  })

  it('is actor-scoped (different actors get independent keys)', () => {
    const a = acquireSubmissionKey('user-a')
    const b = acquireSubmissionKey('user-b')
    expect(a).not.toBe(b)
  })
})
