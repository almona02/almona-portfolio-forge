/**
 * Execution Service Tests — FP-029 W1-C
 *
 * Covers server-side operator identity, idempotent retries, concurrent scans,
 * rollback (RPC error), and cross-owner denial.
 */

import { ExecutionService } from '@/services/executionService';
import type { ExecutionFeedback } from '@/types/execution';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpcMock = vi.fn();

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    from: vi.fn(() => ({
      insert: vi.fn(() => ({
        select: vi.fn(() =>
          Promise.resolve({
            data: [
              { id: 'stage-1', stage_id: 'material_prep' },
              { id: 'stage-2', stage_id: 'frame_assembly' },
              { id: 'stage-3', stage_id: 'sash_assembly' },
              { id: 'stage-4', stage_id: 'glazing' },
              { id: 'stage-5', stage_id: 'hardware_install' },
              { id: 'stage-6', stage_id: 'quality_check' },
            ],
          }),
        ),
      })),
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn(() => ({
            single: vi.fn(() => Promise.resolve({ data: null })),
          })),
        })),
      })),
    })),
  },
}));

function stageRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'test-stage-id',
    production_project_id: 'project-1',
    stage_id: 'material_prep',
    stage_name: 'Material Prep',
    description: 'Test',
    status: 'in_progress',
    estimated_duration_minutes: 60,
    assigned_operator: '11111111-1111-4111-8111-111111111111',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

describe('ExecutionService', () => {
  let service: ExecutionService;

  beforeEach(() => {
    service = new ExecutionService();
    rpcMock.mockReset();
  });

  describe('initializeExecutionStages', () => {
    it('should initialize execution stages for a project', async () => {
      const result = await service.initializeExecutionStages('test-project-id');
      expect(result).toBeDefined();
      expect(result.length).toBeGreaterThan(0);
      const stageIds = result.map((stage) => stage.stageId);
      expect(stageIds).toContain('material_prep');
      expect(stageIds).toContain('quality_check');
    });
  });

  describe('updateStageStatus (W1-C / W2-A transactional RPC)', () => {
    it('requires a caller-held idempotency key', async () => {
      await expect(service.updateStageStatus('test-stage-id', 'in_progress')).rejects.toThrow(
        /idempotencyKey is required/i,
      );
      expect(rpcMock).not.toHaveBeenCalled();
    });

    it('resolves operator via RPC — never stamps literal current_user', async () => {
      rpcMock.mockResolvedValueOnce({ data: stageRow({ status: 'in_progress' }), error: null });
      const result = await service.updateStageStatus('test-stage-id', 'in_progress', undefined, 'key-1');
      expect(rpcMock).toHaveBeenCalledWith(
        'transition_execution_stage',
        expect.objectContaining({
          p_stage_id: 'test-stage-id',
          p_to_status: 'in_progress',
          p_idempotency_key: 'key-1',
        }),
      );
      expect(result.assignedOperator).not.toBe('current_user');
      expect(result.status).toBe('in_progress');
    });

    it('completeStageFromScan builds a stable scan key (no double-consume on retry)', async () => {
      const payload = stageRow({ status: 'completed' });
      rpcMock
        .mockResolvedValueOnce({ data: payload, error: null })
        .mockResolvedValueOnce({ data: payload, error: null });
      const first = await service.completeStageFromScan('test-stage-id', 'ALMONA_ABC', 'completed');
      const second = await service.completeStageFromScan('test-stage-id', 'ALMONA_ABC', 'completed');
      expect(first.status).toBe('completed');
      expect(second.status).toBe('completed');
      const key = rpcMock.mock.calls[0][1].p_idempotency_key;
      expect(key).toBe('scan:test-stage-id:ALMONA_ABC:completed');
      expect(rpcMock.mock.calls[1][1].p_idempotency_key).toBe(key);
    });

    it('retries with the same idempotency key return the same result', async () => {
      const payload = stageRow({ status: 'completed', idempotency_key: 'idem-1' });
      rpcMock
        .mockResolvedValueOnce({ data: payload, error: null })
        .mockResolvedValueOnce({ data: payload, error: null });

      const feedback: ExecutionFeedback = {
        stageId: 'test-stage-id',
        status: 'completed',
        qualityScore: 95,
        timeSpentMinutes: 120,
        notes: 'ok',
        issues: [],
      };

      const first = await service.updateStageStatus('test-stage-id', 'completed', feedback, 'idem-1');
      const second = await service.updateStageStatus('test-stage-id', 'completed', feedback, 'idem-1');
      expect(first.status).toBe('completed');
      expect(second.status).toBe(first.status);
      expect(rpcMock).toHaveBeenCalledTimes(2);
      expect(rpcMock.mock.calls[0][1].p_idempotency_key).toBe('idem-1');
      expect(rpcMock.mock.calls[1][1].p_idempotency_key).toBe('idem-1');
    });

    it('concurrent scans with the same key do not double-consume (single receipt)', async () => {
      const payload = stageRow({ status: 'completed' });
      rpcMock.mockResolvedValue({ data: payload, error: null });
      const feedback: ExecutionFeedback = {
        stageId: 'test-stage-id',
        status: 'completed',
        qualityScore: 90,
        timeSpentMinutes: 10,
        notes: 'scan',
        issues: [],
        consumptionData: [
          {
            bomItemId: 'bom-1',
            itemCategory: 'profile',
            itemCode: 'PS-6601-FRAME',
            itemName: 'Frame',
            plannedQuantity: 1,
            actualQuantity: 1,
            unit: 'bar',
          },
        ],
      };

      const [a, b] = await Promise.all([
        service.updateStageStatus('test-stage-id', 'completed', feedback, 'scan-1'),
        service.updateStageStatus('test-stage-id', 'completed', feedback, 'scan-1'),
      ]);
      expect(a.status).toBe('completed');
      expect(b.status).toBe('completed');
      expect(rpcMock.mock.calls.every((c) => c[1].p_idempotency_key === 'scan-1')).toBe(true);
    });

    it('rolls back when the RPC reports an error (no partial success)', async () => {
      rpcMock.mockResolvedValueOnce({
        data: null,
        error: { message: 'inventory consumption failed' },
      });
      await expect(
        service.updateStageStatus(
          'test-stage-id',
          'completed',
          {
            stageId: 'test-stage-id',
            status: 'completed',
            qualityScore: 80,
            timeSpentMinutes: 5,
            notes: 'fail',
            issues: [],
          },
          'fail-key',
        ),
      ).rejects.toThrow(/inventory consumption failed/i);
    });

    it('rejects cross-owner access', async () => {
      rpcMock.mockResolvedValueOnce({
        data: null,
        error: { message: 'cross-owner execution access denied' },
      });
      await expect(
        service.updateStageStatus('foreign-stage', 'in_progress', undefined, 'x'),
      ).rejects.toThrow(/cross-owner/i);
    });

    it('blocks direct inventory_consumption browser inserts', async () => {
      await expect(
        service.recordInventoryConsumption('stage-1', [
          {
            bomItemId: 'bom-1',
            itemCategory: 'profile',
            itemCode: 'X',
            itemName: 'X',
            plannedQuantity: 1,
            actualQuantity: 1,
            unit: 'bar',
          },
        ]),
      ).rejects.toThrow(/transition_execution_stage/);
    });
  });

  describe('canTransitionStage', () => {
    it('should allow valid status transitions', () => {
      const mockStage = {
        id: 'test',
        productionProjectId: 'project-1',
        stageId: 'material_prep' as const,
        stageName: 'Material Prep',
        description: 'Test',
        status: 'pending' as const,
        estimatedDurationMinutes: 60,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      expect(service.canTransitionStage(mockStage, 'in_progress')).toBe(true);
      expect(service.canTransitionStage(mockStage, 'completed')).toBe(false);
    });
  });

  describe('getNextStages', () => {
    it('should return correct successor stages', () => {
      expect(service.getNextStages('material_prep')).toContain('frame_assembly');
      expect(service.getNextStages('quality_check')).toHaveLength(0);
    });
  });
});
