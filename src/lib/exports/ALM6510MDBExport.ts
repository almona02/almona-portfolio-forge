/**
 * ALM 6510 MDB Export Service
 * ============================
 *
 * Downloads the ALM 6510 INTERMEDIATE JSON payload (.mdb.json) produced by
 * the backend. This is not a binary MDB file and must not be presented as
 * controller-ready: verify it in the Yilmaz controller software before any
 * production use.
 *
 * F04: client gate runs before the network call; revision identity,
 * approved settings, and canonical piece-ledger inputs are forwarded so the
 * server can independently recompute the ledger hash.
 */

import { getApiBase } from '@/lib/apiBase';
import { supabase } from '@/lib/supabase';
import { hashPieceLedger } from '@/lib/fabricator/positionRelease';
import { CuttingPlan, OptimizationResult, WindowUnit } from '@/types/fabricator';
import {
  assertProductionExportAllowed,
  buildProductionExportGateContext,
} from '@/lib/fabricator/production/machineExportPreflight';

export interface ALM6510ExportOptions {
  orderNumber: string;
  customerCode?: string;
  customerName?: string;
  project?: {
    positionNumber?: number;
    [key: string]: unknown;
  };
  projectId?: string;
  positionId?: string;
  positionSource?: 'v1' | 'v2';
  revision?: number | null;
  expectedRevision?: number | null;
  artifactRevision?: number | null;
  approvedSettings?: { sawKerfMm: number; trimCutMm: number } | null;
}

export type CanonicalBarInput = {
  stockLength: number;
  waste: number;
  usage: number;
  profile: { id: string };
  cuts: Array<{
    id: string;
    length: number;
    angle: number;
    profile: string;
  }>;
};

export function canonicalBarsFromCuttingPlan(cuttingPlans: CuttingPlan[]): CanonicalBarInput[] {
  return cuttingPlans.map((plan) => ({
    stockLength: plan.stockLength,
    waste: plan.totalWaste,
    usage: plan.utilization,
    profile: { id: plan.profile?.id || '' },
    cuts: plan.cuts.map((cut) => ({
      id: cut.cutId ?? cut.componentId ?? '',
      length: cut.length,
      angle: cut.angle,
      profile: plan.profile?.id || '',
      cutId: cut.cutId,
      componentId: cut.componentId,
      leftAngle: cut.angle,
      rightAngle: cut.angle,
    })),
  }));
}

export function requiredPieceIdsFromCuttingPlan(cuttingPlans: CuttingPlan[]): string[] {
  return cuttingPlans.flatMap((plan) =>
    plan.cuts.map((cut) => cut.cutId ?? cut.componentId ?? '').filter(Boolean),
  );
}

export async function getExportAuthHeaders(): Promise<Record<string, string>> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) {
    throw new Error('Authentication required to export machine files.');
  }
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export class ALM6510MDBExportService {
  private apiBaseUrl: string;

  constructor(apiBaseUrl?: string) {
    const root = (apiBaseUrl ?? getApiBase()).replace(/\/$/, '');
    this.apiBaseUrl = `${root}/api/v2`;
  }

  buildRequestBody(
    project: WindowUnit,
    optimization: OptimizationResult,
    options: ALM6510ExportOptions,
  ): Record<string, unknown> {
    const gateContext = buildProductionExportGateContext(project, optimization, {
      expectedRevision: options.expectedRevision ?? options.revision ?? project.revision,
      artifactRevision: options.artifactRevision ?? optimization.revision,
      approvedSettings: options.approvedSettings,
    });
    const bars = canonicalBarsFromCuttingPlan(optimization.cuttingPlan);
    const revision =
      options.revision ??
      gateContext.expectedRevision ??
      gateContext.artifactRevision ??
      null;
    return {
      orderNumber: options.orderNumber || project.orderNumber || `ORDER-${Date.now()}`,
      customerCode: options.customerCode || project.customer || '',
      customerName: options.customerName || project.customer || '',
      cuttingPlan: bars,
      profiles: project.components.map((comp) => ({
        id: comp.profile?.id || '',
        name: comp.profile?.name || '',
        code: comp.profile?.id || '',
        material: comp.profile?.material || 'aluminum',
      })),
      project: options.project || {
        positionNumber: parseInt(project.posNumber || '1', 10),
      },
      projectId: options.projectId || project.projectId,
      positionId: options.positionId || project.id,
      positionSource: options.positionSource || 'v2',
      revision,
      expectedRevision: gateContext.expectedRevision ?? revision ?? undefined,
      artifactRevision: gateContext.artifactRevision ?? revision ?? undefined,
      approvedSettings: gateContext.approvedSettings ?? undefined,
      requiredPieceIds: requiredPieceIdsFromCuttingPlan(optimization.cuttingPlan),
      wastePercentage: optimization.wastePercentage,
      materialUsage: optimization.materialUsage,
      pieceLedgerHash: hashPieceLedger(optimization),
    };
  }

  /**
   * Generate ALM 6510 intermediate JSON from optimization result.
   */
  async generateMDB(
    project: WindowUnit,
    optimization: OptimizationResult,
    options: ALM6510ExportOptions
  ): Promise<Blob> {
    if (!project || !optimization) {
      throw new Error('Project and optimization data are required');
    }

    if (!optimization.cuttingPlan || optimization.cuttingPlan.length === 0) {
      throw new Error('No cutting plan data available. Please generate optimization first.');
    }

    assertProductionExportAllowed(project, optimization, 'mdb', {
      expectedRevision: options.expectedRevision ?? options.revision ?? project.revision,
      artifactRevision: options.artifactRevision ?? optimization.revision,
      approvedSettings: options.approvedSettings,
    });

    const bars = canonicalBarsFromCuttingPlan(optimization.cuttingPlan);
    if (bars.length === 0 || bars.every((bar) => bar.cuts.length === 0)) {
      throw new Error('No cuts found in cutting plan. Please check your design.');
    }

    try {
      const headers = await getExportAuthHeaders();
      const response = await fetch(`${this.apiBaseUrl}/alm6510/generate-mdb`, {
        method: 'POST',
        headers,
        body: JSON.stringify(this.buildRequestBody(project, optimization, options)),
      });

      if (!response.ok) {
        let errorMessage = 'Failed to generate MDB file';
        try {
          const errorData = await response.json();
          errorMessage = errorData.detail || errorData.message || errorMessage;
          console.error('ALM 6510 API error:', errorData);
        } catch {
          try {
            const errorText = await response.text();
            errorMessage = errorText || errorMessage;
            console.error('ALM 6510 API error (text):', errorText);
          } catch {
            errorMessage = `HTTP ${response.status}: ${response.statusText}`;
          }
        }
        throw new Error(errorMessage);
      }

      let jsonData;
      try {
        jsonData = await response.json();
      } catch (error) {
        console.error('Failed to parse JSON response:', error);
        throw new Error('Invalid response format from server');
      }

      if (!jsonData || !jsonData.rows || jsonData.rows.length === 0) {
        throw new Error('No data returned from server. Please check your cutting plan.');
      }

      const jsonString = JSON.stringify(jsonData, null, 2);
      return new Blob([jsonString], { type: 'application/json' });
    } catch (error) {
      console.error('ALM 6510 MDB generation error:', error);
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to generate MDB file: ' + String(error));
    }
  }

  /**
   * Download the binary Jet (.mdb) file from the workshop host writer.
   * Fails with the server's guidance message when the workshop setup
   * (pyodbc + Access driver + template) is missing — never a fake file.
   */
  async downloadBinaryMDB(
    project: WindowUnit,
    optimization: OptimizationResult,
    options: ALM6510ExportOptions
  ): Promise<void> {
    if (!project || !optimization) {
      throw new Error('Project and optimization data are required');
    }
    if (!optimization.cuttingPlan || optimization.cuttingPlan.length === 0) {
      throw new Error('No cutting plan data available. Please generate optimization first.');
    }

    assertProductionExportAllowed(project, optimization, 'mdb', {
      expectedRevision: options.expectedRevision ?? options.revision ?? project.revision,
      artifactRevision: options.artifactRevision ?? optimization.revision,
      approvedSettings: options.approvedSettings,
    });

    const bars = canonicalBarsFromCuttingPlan(optimization.cuttingPlan);
    if (bars.length === 0 || bars.every((bar) => bar.cuts.length === 0)) {
      throw new Error('No cuts found in cutting plan. Please check your design.');
    }

    const headers = await getExportAuthHeaders();
    const response = await fetch(`${this.apiBaseUrl}/alm6510/generate-mdb-file`, {
      method: 'POST',
      headers,
      body: JSON.stringify(this.buildRequestBody(project, optimization, options)),
    });

    if (!response.ok) {
      let errorMessage = 'Failed to generate binary MDB file';
      try {
        const errorData = await response.json();
        errorMessage = errorData.detail || errorData.message || errorMessage;
      } catch {
        errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      }
      throw new Error(errorMessage);
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const timestamp = new Date().toISOString().split('T')[0].replace(/-/g, '');
    const orderNum = options.orderNumber || project.orderNumber || 'ORDER';
    link.download = `ALM6510_${orderNum}_${timestamp}.mdb`;
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }, 100);
  }

  /**
   * Download intermediate JSON (.mdb.json).
   */
  async downloadMDB(
    project: WindowUnit,
    optimization: OptimizationResult,
    options: ALM6510ExportOptions
  ): Promise<void> {
    try {
      const blob = await this.generateMDB(project, optimization, options);

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;

      const timestamp = new Date().toISOString().split('T')[0].replace(/-/g, '');
      const orderNum = options.orderNumber || project.orderNumber || 'ORDER';
      link.download = `ALM6510_${orderNum}_${timestamp}.mdb.json`;

      document.body.appendChild(link);
      link.click();

      setTimeout(() => {
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }, 100);
    } catch (error) {
      console.error('Error downloading ALM 6510 MDB:', error);
      throw error;
    }
  }
}

// Export singleton instance
export const alm6510MDBExport = new ALM6510MDBExportService();
