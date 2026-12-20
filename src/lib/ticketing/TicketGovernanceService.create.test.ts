import { beforeEach, describe, expect, it, vi } from 'vitest'

const { from, rpc, recordServiceEvent } = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  recordServiceEvent: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: { from, rpc, auth: { getUser: vi.fn() } },
}))

vi.mock('@/lib/ticketing/serviceEventLedger', () => ({
  recordServiceEvent,
}))

vi.mock('@/lib/ticketGovernanceApi', () => ({
  governTicketAssign: vi.fn(),
}))

import { governedCreateTicket, retryLinkTicketMachine } from './TicketGovernanceService'
import { governTicketAssign } from '@/lib/ticketGovernanceApi'

function createdRow(ticketId: string, extra: Record<string, unknown> = {}) {
  return {
    id: ticketId,
    ticket_number: 'TKT-2026-000001',
    status: 'open',
    assigned_to: null,
    type: 'general',
    priority: 'medium',
    machine_id: null,
    sla_response_due: '2026-12-20T00:00:00.000Z',
    sla_resolution_due: '2026-12-23T00:00:00.000Z',
    ...extra,
  }
}

/** profiles select chain that supports both role-by-id and candidates-by-role. */
function profilesMock(opts: { actorRole: string | null; candidateIds?: string[] }) {
  return {
    select: vi.fn().mockImplementation((cols: string) => {
      if (cols === 'role') {
        return {
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: opts.actorRole ? { role: opts.actorRole } : null,
              error: null,
            }),
          }),
        }
      }
      // select('id') for assignee candidates
      return {
        eq: vi.fn().mockResolvedValue({
          data: (opts.candidateIds ?? []).map((id) => ({ id })),
          error: null,
        }),
      }
    }),
  }
}

function activeCountsMock() {
  return {
    select: vi.fn().mockReturnValue({
      in: vi.fn().mockReturnValue({
        in: vi.fn().mockResolvedValue({ data: [], error: null }),
      }),
    }),
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  recordServiceEvent.mockResolvedValue({ ok: true })
  rpc.mockResolvedValue({ data: null, error: null })
})

function mockProfilesOnly(actorRole: string | null, candidateIds: string[] = []) {
  from.mockImplementation((table: string) => {
    if (table === 'profiles') return profilesMock({ actorRole, candidateIds })
    return activeCountsMock()
  })
}

describe('governedCreateTicket (canonical create_service_ticket RPC)', () => {
  it('creates via the RPC and never supplies a client ticket_number or SLA', async () => {
    mockProfilesOnly('customer')
    rpc.mockResolvedValue({ data: createdRow('cust-ticket'), error: null })

    await governedCreateTicket(
      { title: 'Issue', description: 'enough text here', type: 'general', priority: 'medium' } as never,
      'cust-1',
      'cust-1',
      'key-1',
    )

    expect(rpc).toHaveBeenCalledTimes(1)
    const [fn, args] = rpc.mock.calls[0] as [string, Record<string, unknown>]
    expect(fn).toBe('create_service_ticket')
    expect(args).not.toHaveProperty('ticket_number')
    expect(args).not.toHaveProperty('sla_response_due')
    expect(args.p_title).toBe('Issue')
    expect(args.p_idempotency_key).toBe('key-1')
  })

  it('generates an idempotency key when the caller does not supply one', async () => {
    mockProfilesOnly('customer')
    rpc.mockResolvedValue({ data: createdRow('cust-ticket'), error: null })

    await governedCreateTicket(
      { title: 'Issue', description: 'd', type: 'general', priority: 'medium' } as never,
      'cust-1',
      'cust-1',
    )

    const [, args] = rpc.mock.calls[0] as [string, Record<string, unknown>]
    expect(typeof args.p_idempotency_key).toBe('string')
    expect((args.p_idempotency_key as string).length).toBeGreaterThan(0)
  })

  it('returns created ticket unassigned when customer cannot assign', async () => {
    mockProfilesOnly('customer', ['tech-1', 'tech-2'])
    rpc.mockResolvedValue({ data: createdRow('cust-ticket'), error: null })

    const result = await governedCreateTicket(
      { title: 'Issue', description: 'd', type: 'general', priority: 'medium' } as never,
      'cust-1',
      'cust-1',
    )

    expect(result.row.id).toBe('cust-ticket')
    expect(result.assignment).toEqual({ status: 'unassigned', reason: 'not_authorized' })
    expect(governTicketAssign).not.toHaveBeenCalled()
  })

  it('returns created ticket unassigned on assign authorization denial without failing create', async () => {
    mockProfilesOnly('admin', ['tech-1'])
    rpc.mockResolvedValue({ data: createdRow('admin-ticket'), error: null })
    vi.mocked(governTicketAssign).mockRejectedValue(
      new Error('42501: Only admin/support may assign tickets'),
    )

    const result = await governedCreateTicket(
      { title: 'Issue', description: 'd', type: 'general', priority: 'medium' } as never,
      'admin-1',
      'admin-1',
    )

    expect(result.row.id).toBe('admin-ticket')
    expect(result.assignment.status).toBe('unassigned')
    if (result.assignment.status === 'unassigned') {
      expect(result.assignment.reason).toBe('assign_denied')
    }
  })

  it('preserves the created ticket on unexpected assignment failure', async () => {
    mockProfilesOnly('admin', ['tech-1'])
    rpc.mockResolvedValue({ data: createdRow('admin-ticket-2'), error: null })
    vi.mocked(governTicketAssign).mockRejectedValue(new Error('connection reset'))

    const result = await governedCreateTicket(
      { title: 'Issue', description: 'd', type: 'general', priority: 'medium' } as never,
      'admin-1',
      'admin-1',
    )

    expect(result.row.id).toBe('admin-ticket-2')
    expect(result.assignment.status).toBe('unassigned')
    if (result.assignment.status === 'unassigned') {
      expect(result.assignment.reason).toBe('assign_failed')
    }
  })

  it('transmits p_on_behalf_of_customer_id when the intended owner differs from the actor', async () => {
    mockProfilesOnly('customer')
    rpc.mockResolvedValue({ data: createdRow('ob-ticket'), error: null })

    await governedCreateTicket(
      { title: 'Issue', description: 'd', type: 'general', priority: 'medium' } as never,
      'cust-999',
      'admin-1',
      'key-ob',
    )

    const [, args] = rpc.mock.calls[0] as [string, Record<string, unknown>]
    expect(args.p_on_behalf_of_customer_id).toBe('cust-999')
  })

  it('does not transmit on-behalf when the owner equals the actor', async () => {
    mockProfilesOnly('customer')
    rpc.mockResolvedValue({ data: createdRow('self-ticket'), error: null })

    await governedCreateTicket(
      { title: 'Issue', description: 'd', type: 'general', priority: 'medium' } as never,
      'cust-1',
      'cust-1',
      'key-self',
    )

    const [, args] = rpc.mock.calls[0] as [string, Record<string, unknown>]
    expect(args.p_on_behalf_of_customer_id).toBeNull()
  })

  it('reports a linked outcome when the RPC returns a machine_id', async () => {
    mockProfilesOnly('customer')
    rpc.mockResolvedValue({
      data: createdRow('link-ticket', { machine_id: 'mach-1' }),
      error: null,
    })

    const result = await governedCreateTicket(
      { title: 'Issue', description: 'enough text here', type: 'general', priority: 'medium', machine_id: 'mach-1' } as never,
      'cust-1',
      'cust-1',
    )

    expect(result.row.machine_id).toBe('mach-1')
    expect(result.machineLink).toEqual({ status: 'linked', machineId: 'mach-1' })
  })

  it('allows tickets without a machine_id (not_requested)', async () => {
    mockProfilesOnly('customer')
    rpc.mockResolvedValue({ data: createdRow('legacy-ticket'), error: null })

    const result = await governedCreateTicket(
      {
        title: 'Issue',
        description: 'enough text here',
        type: 'general',
        priority: 'medium',
        machine_serial_number: 'FREE-TEXT-1',
      } as never,
      'cust-1',
      'cust-1',
    )

    expect(result.row.id).toBe('legacy-ticket')
    expect(result.machineLink).toEqual({ status: 'unlinked', reason: 'not_requested' })
  })

  it('rejects create when the RPC denies the request (no partial ticket)', async () => {
    mockProfilesOnly('customer')
    rpc.mockResolvedValue({ data: null, error: { message: 'Not authorized for machine' } })

    await expect(
      governedCreateTicket(
        { title: 'Issue', description: 'd', type: 'general', priority: 'medium', machine_id: 'foreign-mach' } as never,
        'cust-1',
        'cust-1',
      ),
    ).rejects.toThrow(/Not authorized for machine/)
  })
})

describe('retryLinkTicketMachine', () => {
  it('retries link against the original ticket without inserting another ticket', async () => {
    from.mockImplementation(() => {
      throw new Error('retry path must not insert tickets')
    })
    rpc.mockResolvedValue({
      data: { id: 'deny-ticket', machine_id: 'mach-1', ticket_number: 'TKT-1' },
      error: null,
    })

    const result = await retryLinkTicketMachine('deny-ticket', 'mach-1')

    expect(rpc).toHaveBeenCalledWith('link_ticket_machine', {
      p_ticket_id: 'deny-ticket',
      p_machine_id: 'mach-1',
    })
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(result).toEqual({
      status: 'linked',
      ticketId: 'deny-ticket',
      machineId: 'mach-1',
      row: { id: 'deny-ticket', machine_id: 'mach-1', ticket_number: 'TKT-1' },
    })
  })
})
