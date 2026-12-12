/**
 * ALM 6510 MDB Export Service
 * ============================
 *
 * Downloads the ALM 6510 INTERMEDIATE JSON payload (.mdb.json) produced by
 * the backend. This is not a binary MDB file and must not be presented as
 * controller-ready: verify it in the Yilmaz controller software before any
 * production use.
 *
 * F04: client gate runs before the network call; revision identity and
 * approved settings are forwarded so the server gate is not inert.
 */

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
  /** Pose revision identity (number). Defaults from project.revision. */
  expectedRevision?: number | null;
  /** Optimization artifact revision identity (number). Defaults from optimization.revision. */
  artifactRevision?: number | null;
  /** Approved manufacturing settings snapshot forwarded to the server gate. */
  approvedSettings?: { sawKerfMm: number; trimCutMm: number } | null;
}

export class ALM6510MDBExportService {
  private apiBaseUrl: string;

  constructor(apiBaseUrl: string = '/api/v2') {
    this.apiBaseUrl = apiBaseUrl;
  }

  private buildRequestBody(
    project: WindowUnit,
    optimization: OptimizationResult,
    options: ALM6510ExportOptions,
    cuttingPlanData: ReturnType<ALM6510MDBExportService['prepareCuttingPlanData']>,
    profilesData: Array<{ id: string; name: string; code: string; material: string }>
  ): Record<string, unknown> {
    const gateContext = buildProductionExportGateContext(project, optimization, {
      expectedRevision: options.expectedRevision,
      artifactRevision: options.artifactRevision,
      approvedSettings: options.approvedSettings,
    });
    return {
      orderNumber: options.orderNumber || project.orderNumber || `ORDER-${Date.now()}`,
      customerCode: options.customerCode || project.customer || '',
      customerName: options.customerName || project.customer || '',
      cuttingPlan: cuttingPlanData,
      profiles: profilesData,
      project: options.project || {
        positionNumber: parseInt(project.posNumber || '1'),
      },
      expectedRevision: gateContext.expectedRevision ?? undefined,
      artifactRevision: gateContext.artifactRevision ?? undefined,
      approvedSettings: gateContext.approvedSettings ?? undefined,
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
      expectedRevision: options.expectedRevision,
      artifactRevision: options.artifactRevision,
      approvedSettings: options.approvedSettings,
    });

    const cuttingPlanData = this.prepareCuttingPlanData(optimization.cuttingPlan);

    if (cuttingPlanData.length === 0) {
      throw new Error('No cuts found in cutting plan. Please check your design.');
    }

    const profilesData = project.components.map((comp) => ({
      id: comp.profile?.id || '',
      name: comp.profile?.name || '',
      code: comp.profile?.id || '',
      material: comp.profile?.material || 'aluminum',
    }));

    try {
      const response = await fetch(`${this.apiBaseUrl}/alm6510/generate-mdb`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(
          this.buildRequestBody(project, optimization, options, cuttingPlanData, profilesData)
        ),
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
      expectedRevision: options.expectedRevision,
      artifactRevision: options.artifactRevision,
      approvedSettings: options.approvedSettings,
    });

    const cuttingPlanData = this.prepareCuttingPlanData(optimization.cuttingPlan);
    if (cuttingPlanData.length === 0) {
      throw new Error('No cuts found in cutting plan. Please check your design.');
    }
    const profilesData = project.components.map((comp) => ({
      id: comp.profile?.id || '',
      name: comp.profile?.name || '',
      code: comp.profile?.id || '',
      material: comp.profile?.material || 'aluminum',
    }));

    const response = await fetch(`${this.apiBaseUrl}/alm6510/generate-mdb-file`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        this.buildRequestBody(project, optimization, options, cuttingPlanData, profilesData)
      ),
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

  /**
   * Prepare cutting plan data for API
   */
  private prepareCuttingPlanData(cuttingPlans: CuttingPlan[]): Array<Record<string, unknown>> {
    const cuts: Array<Record<string, unknown>> = [];

    cuttingPlans.forEach((plan, planIndex) => {
      const profile = plan.profile;
      plan.cuts.forEach((cut, cutIndex) => {
        cuts.push({
          length: cut.length,
          // Fail-closed: never invent 90° — missing angle is rejected by the gate/server.
          angle: cut.angle,
          width: profile.width || 0,
          height: profile.height || 0,
          barIndex: planIndex + 1,
          cutIndex: cutIndex + 1,
          componentId: cut.componentId || '',
          componentType: cut.componentType || '',
          profile: {
            id: profile.id || '',
            name: profile.name || '',
            code: profile.id || '',
            material: profile.material || 'aluminum',
          },
          operationCode: null,
          robotY: 0,
          robotZ: 0,
          robotVertical: 0,
        });
      });
    });

    return cuts;
  }
}

// Export singleton instance
export const alm6510MDBExport = new ALM6510MDBExportService();
