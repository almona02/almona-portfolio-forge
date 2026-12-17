/**
 * Execution Service - Phase 2: Closed-Loop Production
 *
 * Manages production execution stages, status transitions, feedback capture,
 * and inventory consumption tracking.
 */

import { supabase } from '@/lib/supabase';
import {
  buildScanIdempotencyKey,
  type ScanCompletionTarget,
} from '@/lib/fabricator/production/scanIdempotency';
import { EXECUTION_WORKFLOW, type ExecutionFeedback, type ExecutionLog, type ExecutionStage, type ExecutionStageId, type ExecutionStatus, type ExecutionSummary, type InventoryConsumption, type LogType } from '@/types/execution';

export class ExecutionService {
  /**
   * Initialize execution stages for a production project
   */
  async initializeExecutionStages(projectId: string): Promise<ExecutionStage[]> {
    const stages: ExecutionStage[] = EXECUTION_WORKFLOW.stages.map(stageDef => ({
      id: '', // Will be set by database
      productionProjectId: projectId,
      stageId: stageDef.id,
      stageName: stageDef.name,
      description: stageDef.description,
      status: 'pending' as const,
      estimatedDurationMinutes: stageDef.estimatedDurationMinutes,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }));

    // Insert all stages in batch
    const { data, error } = await supabase
      .from('execution_stages')
      .insert(stages.map(stage => ({
        production_project_id: stage.productionProjectId,
        stage_id: stage.stageId,
        stage_name: stage.stageName,
        description: stage.description,
        status: stage.status,
        estimated_duration_minutes: stage.estimatedDurationMinutes
      })) as any)
      .select();

    if (error) {
      throw new Error(`Failed to initialize execution stages: ${error.message}`);
    }

    return (data || []).map(this.mapExecutionStageFromDB);
  }

  /**
   * Get execution stages for a project
   */
  async getExecutionStages(projectId: string): Promise<ExecutionStage[]> {
    const { data, error } = await supabase
      .from('execution_stages')
      .select('*')
      .eq('production_project_id', projectId)
      .order('created_at');

    if (error) {
      throw new Error(`Failed to fetch execution stages: ${error.message}`);
    }

    return (data || []).map(this.mapExecutionStageFromDB);
  }

  /**
   * Update execution stage status.
   * FP-029 W1-C / W2-A: operator identity is resolved server-side (auth.uid());
   * transition + stock consumption + audit run in one idempotent RPC transaction.
   * Caller-held idempotencyKey is required — never invent a random key per attempt.
   */
  async updateStageStatus(
    stageId: string,
    status: ExecutionStatus,
    feedback?: ExecutionFeedback,
    idempotencyKey?: string,
  ): Promise<ExecutionStage> {
    const key = idempotencyKey?.trim() ?? '';
    if (!key) {
      throw new Error('idempotencyKey is required for execution transitions (W2-A)');
    }

    const { data, error } = await (supabase as any).rpc('transition_execution_stage', {
      p_stage_id: stageId,
      p_to_status: status,
      p_feedback: feedback
        ? {
            timeSpentMinutes: feedback.timeSpentMinutes,
            qualityScore: feedback.qualityScore,
            notes: feedback.notes,
            issues: feedback.issues ?? [],
            consumptionData: feedback.consumptionData ?? [],
          }
        : null,
      p_idempotency_key: key,
    });

    if (error) {
      throw new Error(`Failed to update stage status: ${error.message}`);
    }
    if (!data) {
      throw new Error('Failed to update stage status: empty RPC result');
    }

    // Guard: never accept a literal client-side operator placeholder.
    const mapped = this.mapExecutionStageFromDB(data);
    if (mapped.assignedOperator === 'current_user') {
      throw new Error('Server returned invalid operator identity');
    }
    return mapped;
  }

  /**
   * FP-029 W2-A: barcode scan → lookup → completion.
   * Duplicate scans reuse the same key and must not double-consume stock.
   */
  async completeStageFromScan(
    stageId: string,
    barcode: string,
    toStatus: ScanCompletionTarget,
    feedback?: ExecutionFeedback,
  ): Promise<ExecutionStage> {
    const key = buildScanIdempotencyKey(stageId, barcode, toStatus);
    return this.updateStageStatus(stageId, toStatus, feedback, key);
  }

  /**
   * Log execution event
   */
  async logExecutionEvent(
    stageId: string,
    logType: LogType,
    message: string,
    metadata?: Record<string, any>
  ): Promise<void> {
    const { error } = await supabase
      .from('execution_logs')
      .insert({
        execution_stage_id: stageId,
        log_type: logType,
        message,
        metadata: metadata || {}
      } as any);

    if (error) {
      console.error('Failed to log execution event:', error);
      // Don't throw - logging failures shouldn't break execution flow
    }
  }

  /**
   * Inventory consumption is transactional with stage transition (W2-A).
   * Direct browser inserts are forbidden — pass consumptionData via updateStageStatus.
   */
  async recordInventoryConsumption(
    _stageId: string,
    _consumptionData: {
      bomItemId: string;
      itemCategory: string;
      itemCode: string;
      itemName: string;
      plannedQuantity: number;
      actualQuantity: number;
      unit: string;
      wastageQuantity?: number;
      wastageReason?: string;
      supplier?: string;
      batchNumber?: string;
      qualityCheckPassed?: boolean;
    }[]
  ): Promise<void> {
    throw new Error(
      'inventory_consumption writes must go through transition_execution_stage (W2-A). Pass consumptionData in stage feedback.',
    );
  }

  /**
   * Get execution logs for a stage
   */
  async getExecutionLogs(stageId: string): Promise<ExecutionLog[]> {
    const { data, error } = await supabase
      .from('execution_logs')
      .select('*')
      .eq('execution_stage_id', stageId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(`Failed to fetch execution logs: ${error.message}`);
    }

    return (data || []).map(this.mapExecutionLogFromDB);
  }

  /**
   * Get inventory consumption for a stage
   */
  async getInventoryConsumption(stageId: string): Promise<InventoryConsumption[]> {
    const { data, error } = await supabase
      .from('inventory_consumption')
      .select('*')
      .eq('execution_stage_id', stageId)
      .order('created_at');

    if (error) {
      throw new Error(`Failed to fetch inventory consumption: ${error.message}`);
    }

    return (data || []).map(this.mapInventoryConsumptionFromDB);
  }

  /**
   * Generate execution summary for a project
   */
  async getExecutionSummary(projectId: string): Promise<ExecutionSummary> {
    const stages = await this.getExecutionStages(projectId);

    const totalStages = stages.length;
    const completedStages = stages.filter(s => s.status === 'completed').length;
    const failedStages = stages.filter(s => s.status === 'failed').length;

    const qualityScores = stages
      .filter(s => s.qualityScore !== undefined)
      .map(s => s.qualityScore!);
    const averageQualityScore = qualityScores.length > 0
      ? qualityScores.reduce((sum, score) => sum + score, 0) / qualityScores.length
      : 0;

    const totalTimeSpent = stages
      .filter(s => s.actualDurationMinutes !== undefined)
      .reduce((sum, stage) => sum + stage.actualDurationMinutes!, 0);

    const estimatedTime = stages.reduce((sum, stage) => sum + stage.estimatedDurationMinutes, 0);
    const efficiency = estimatedTime > 0 ? totalTimeSpent / estimatedTime : 0;

    // Calculate wastage summary
    const wastageData = await Promise.all(
      stages.map(stage => this.getInventoryConsumption(stage.id))
    );

    const allWastage = wastageData.flat();
    const totalWastage = allWastage.reduce((sum, item) => sum + item.wastageQuantity, 0);

    const wastageByCategory = allWastage.reduce((acc, item) => {
      acc[item.itemCategory] = (acc[item.itemCategory] || 0) + item.wastageQuantity;
      return acc;
    }, {} as Record<string, number>);

    const wastageReasons = allWastage
      .filter(item => item.wastageReason)
      .map(item => item.wastageReason!)
      .reduce((acc, reason) => {
        acc[reason] = (acc[reason] || 0) + 1;
        return acc;
      }, {} as Record<string, number>);

    const primaryReasons = Object.entries(wastageReasons)
      .sort(([,a], [,b]) => b - a)
      .slice(0, 3)
      .map(([reason]) => reason);

    return {
      projectId,
      totalStages,
      completedStages,
      failedStages,
      averageQualityScore,
      totalTimeSpent,
      efficiency,
      wastageSummary: {
        totalWastage,
        wastageByCategory,
        primaryReasons
      }
    };
  }

  /**
   * Check if stage can transition to new status
   */
  canTransitionStage(stage: ExecutionStage, newStatus: ExecutionStatus): boolean {
    const currentStatus = stage.status;

    // Define valid transitions
    const validTransitions: Record<ExecutionStatus, ExecutionStatus[]> = {
      pending: ['in_progress', 'skipped'],
      in_progress: ['completed', 'failed'],
      completed: [], // Terminal state
      failed: ['in_progress'], // Can retry
      skipped: [] // Terminal state
    };

    return validTransitions[currentStatus]?.includes(newStatus) || false;
  }

  /**
   * Get next available stages based on workflow
   */
  getNextStages(currentStageId: ExecutionStageId): ExecutionStageId[] {
    const stageDef = EXECUTION_WORKFLOW.stages.find(s => s.id === currentStageId);
    return stageDef?.successorStages || [];
  }

  // Private mapping methods
  private mapExecutionStageFromDB = (data: any): ExecutionStage => {
    return {
      id: data.id,
      productionProjectId: data.production_project_id,
      stageId: data.stage_id,
      stageName: data.stage_name,
      description: data.description,
      status: data.status,
      estimatedDurationMinutes: data.estimated_duration_minutes,
      actualDurationMinutes: data.actual_duration_minutes,
      startedAt: data.started_at,
      completedAt: data.completed_at,
      assignedOperator: data.assigned_operator,
      notes: data.notes,
      qualityScore: data.quality_score,
      createdAt: data.created_at,
      updatedAt: data.updated_at
    };
  }

  private mapExecutionLogFromDB = (data: any): ExecutionLog => {
    return {
      id: data.id,
      executionStageId: data.execution_stage_id,
      logType: data.log_type,
      message: data.message,
      operatorId: data.operator_id,
      metadata: data.metadata,
      createdAt: data.created_at
    };
  }

  private mapInventoryConsumptionFromDB = (data: any): InventoryConsumption => {
    return {
      id: data.id,
      executionStageId: data.execution_stage_id,
      bomItemId: data.bom_item_id,
      itemCategory: data.item_category,
      itemCode: data.item_code,
      itemName: data.item_name,
      plannedQuantity: data.planned_quantity,
      actualQuantity: data.actual_quantity,
      unit: data.unit,
      wastageQuantity: data.wastage_quantity,
      wastageReason: data.wastage_reason,
      supplier: data.supplier,
      batchNumber: data.batch_number,
      qualityCheckPassed: data.quality_check_passed,
      createdAt: data.created_at,
      updatedAt: data.updated_at
    };
  }
}

// Singleton instance
export const executionService = new ExecutionService();