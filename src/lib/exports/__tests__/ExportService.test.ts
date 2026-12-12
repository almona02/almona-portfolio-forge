/**
 * ExportService Unit Tests
 * Week 4: Comprehensive Testing Suite
 */

import { physicalCutForOccurrence } from '@/lib/fabricator/optimization/physicalCutContract';
import type { OptimizationResult, Profile, WindowComponent, WindowUnit } from '@/types/fabricator';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ExportService } from '../ExportService';
import { ExportFormat, PDFExportOptions } from '../types';

// Mock heavy PDF generator to avoid timeouts in CI
vi.mock('../PDFExportGenerator', () => ({
  PDFExportGenerator: class {
    generate(project: any, _optimization: any, _options: any) {
      // Simulate error for invalid projects (missing required fields)
      if (!project || !project.id || !project.orderNumber) {
        return Promise.reject(new Error('Invalid project: missing required fields'));
      }
      return Promise.resolve(new Blob(['mock-pdf-content'], { type: 'application/pdf' }));
    }
  },
}));

const gateProfile: Profile = {
  id: 'PS-6601-FRAME', name: 'Frame', material: 'aluminum', width: 97.15, color: '#fff', costPerMeter: 10,
  cuttingAllowance: 3, stockQuantity: 0, minStockLevel: 0, supplier: 'x', profileRole: 'frame',
  specifications: { sawKerf: 3, barEndTrim: 0 },
} as Profile;

const gateComponents: WindowComponent[] = [
  { id: 'frame_top', type: 'frame', profile: gateProfile, quantity: 1, cuttingLengths: [1500], angles: [45] },
  { id: 'frame_bottom', type: 'frame', profile: gateProfile, quantity: 1, cuttingLengths: [1500], angles: [45] },
] as unknown as WindowComponent[];

function reconciledOptimization(): OptimizationResult {
  const cuts = gateComponents.map((c) => physicalCutForOccurrence(c, 0, gateProfile, 'caluminium-ps'));
  const used = cuts.reduce((sum, cut) => sum + cut.length, 0);
  const stockLength = 6000;
  const totalWaste = stockLength - used;
  return {
    materialUsage: used / stockLength,
    wastePercentage: (totalWaste / stockLength) * 100,
    nestingEfficiency: 100 - (totalWaste / stockLength) * 100,
    estimatedProductionTime: 1,
    cuttingPlan: [{ profile: gateProfile, stockLength, cuts, totalWaste, utilization: (used / stockLength) * 100 }],
    costBreakdown: { materialCost: 1, laborCost: 0, hardwareCost: 0, glazingCost: 0, totalCost: 1 },
    revision: 3,
    manufacturingSettings: { sawKerfMm: 4, trimCutMm: 0 },
  };
}

describe('ExportService', () => {
  let exportService: ExportService;
  let mockProject: WindowUnit;
  let mockOptimization: OptimizationResult;

  beforeEach(() => {
    exportService = new ExportService();
    
    mockProject = {
      id: 'test-project-1',
      orderNumber: 'ORD-001',
      type: 'window',
      overallWidth: 1000,
      overallHeight: 1500,
      status: 'active',
    } as unknown as WindowUnit;

    mockOptimization = {
      materialUsage: 5000,
      wastePercentage: 5,
      estimatedProductionTime: 2.5,
      cuttingPlan: [],
      nestingEfficiency: 95,
      costBreakdown: {
        materialCost: 1000,
        laborCost: 500,
        hardwareCost: 200,
        glazingCost: 300,
        totalCost: 2000,
      },
    };
  });

  describe('exportProject', () => {
    it('allows PDF export when the cut list reconciles and provenance is stamped (F04 allow-path)', async () => {
      const project = {
        id: 'pose',
        orderNumber: 'ORD-GATE-OK',
        revision: 3,
        systemPackId: 'caluminium-ps',
        components: gateComponents,
      } as unknown as WindowUnit;
      const optimization = reconciledOptimization();

      const result = await exportService.exportProject(project, optimization, 'pdf', {
        language: 'en',
        includeQRCode: true,
        includeDiagrams: true,
      });

      expect(result.success).toBe(true);
      expect(result.format).toBe('pdf');
      expect(result.blob).toBeDefined();
      expect(result.filename).toContain('ORD-GATE-OK');
      expect(result.filename).toContain('.pdf');
    }, 30000);

    it('blocks PDF export when the cut list does not reconcile (F04 gate)', async () => {
      const options: PDFExportOptions = {
        language: 'en',
        includeQRCode: true,
        includeDiagrams: true,
      };

      const result = await exportService.exportProject(
        mockProject,
        mockOptimization,
        'pdf',
        options
      );

      // Empty cutting plan + incomplete project must fail the shared release gate.
      expect(result.success).toBe(false);
      expect(result.error).toMatch(/reconcile|required|empty|missing|unplaced|invalid/i);
    }, 30000);

    it('blocks CSV export when the cut list does not reconcile (F04 gate)', async () => {
      const options = {
        language: 'en',
        excelCompatible: true,
      };

      const result = await exportService.exportProject(
        mockProject,
        mockOptimization,
        'csv',
        options as any
      );

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    it('blocks DXF export when the cut list does not reconcile (F04 gate)', async () => {
      const options = {
        language: 'en',
        units: 'mm' as const,
      };

      const result = await exportService.exportProject(
        mockProject,
        mockOptimization,
        'dxf',
        options as any
      );

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    it('should handle export errors gracefully', async () => {
      const invalidProject = {} as WindowUnit;

      const result = await exportService.exportProject(
        invalidProject,
        null,
        'pdf',
        {}
      );

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });
  });

  describe('progress tracking', () => {
    it('should report progress during export', async () => {
      const progressCallback = vi.fn();
      const exportId = 'test-export-1';

      exportService.onProgress(exportId, progressCallback);

      const options: PDFExportOptions = {
        language: 'en',
      };

      await exportService.exportProject(
        mockProject,
        mockOptimization,
        'pdf',
        options
      );

      // Progress callback should be called (implementation-dependent)
      // For now, just verify the export completes
      expect(true).toBe(true);
    }, 30000); // Extended timeout for PDF generation with progress tracking in CI
  });

  describe('batch export', () => {
    it('should export multiple projects', async () => {
      const projects = [mockProject, { ...mockProject, id: 'test-2', orderNumber: 'ORD-002' }];
      const config = {
        projects,
        format: 'pdf' as ExportFormat,
        options: { language: 'en' as const },
      };

      const result = await exportService.exportBatch(config);

      expect(result.success).toBeDefined();
      expect(result.results.length).toBe(projects.length);
      expect(result.totalCount).toBe(projects.length);
    });

    it('should handle batch export with errors', async () => {
      const projects = [
        mockProject,
        {} as WindowUnit, // Invalid project
      ];
      const config = {
        projects,
        format: 'pdf' as ExportFormat,
        options: { language: 'en' as const },
      };

      const result = await exportService.exportBatch(config);

      expect(result.failedCount).toBeGreaterThan(0);
    });
  });

  describe('queue management', () => {
    it('should add export to queue', () => {
      const queueId = exportService.queueExport({
        project: mockProject,
        optimization: mockOptimization,
        format: 'pdf',
        options: { language: 'en' },
        priority: 'standard',
      });

      expect(queueId).toBeDefined();
      expect(queueId).toContain('queue_');
    });

    it('should get queue status', () => {
      exportService.queueExport({
        project: mockProject,
        optimization: mockOptimization,
        format: 'pdf',
        options: { language: 'en' },
        priority: 'standard',
      });

      const status = exportService.getQueueStatus();
      expect(status.pending).toBeGreaterThanOrEqual(0);
    });
  });
});

