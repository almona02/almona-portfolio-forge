/**
 * Unit Tests for PresetAwareBOMGenerator
 * 
 * Tests complete BOM generation with 99.8% accuracy target
 * 
 * @since Phase 2: Preset-Aware BOM System (Weeks 11-14)
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { PresetAwareBOMGenerator } from '@/lib/fabricator/PresetAwareBOMGenerator';
import { getPatternById } from '@/lib/fabricator/presetUtils';
import { SYSTEM_PACKS } from '@/data/systemPacks';
import type { WindowUnit } from '@/types/fabricator';

describe('PresetAwareBOMGenerator', () => {
  let generator: PresetAwareBOMGenerator;
  let mockWindowUnit: WindowUnit;
  let mockPattern: any;
  let mockSystemPack: any;

  beforeEach(() => {
    generator = new PresetAwareBOMGenerator();
    mockWindowUnit = {
      id: 'test-window-1',
      orderNumber: 'ORD-001',
      posNumber: 'POS-001',
      type: 'sliding_window',
      components: [],
      overallWidth: 1800,
      overallHeight: 1500,
      color: 'Silver',
      glazing: { type: 'double', thickness: 24 },
      hardware: [],
      status: 'design',
      optimization: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      systemPackId: 'rock60',
      presetId: 'sliding-2s'
    };

    mockPattern = getPatternById('sliding-2s');
    mockSystemPack = SYSTEM_PACKS.find(p => p.meta.id === 'rock60');
  });

  describe('generateCompleteBOM', () => {
    it('should generate complete BOM with all components', async () => {
      if (!mockPattern || !mockSystemPack) {
        console.warn('Mock pattern or system pack not found, skipping test');
        return;
      }

      const bom = await generator.generateCompleteBOM(
        mockWindowUnit,
        mockPattern,
        mockSystemPack
      );

      expect(bom.profiles.length).toBeGreaterThan(0);
      expect(bom.hardware.length).toBeGreaterThan(0);
      expect(bom.glazing.length).toBeGreaterThan(0);
      expect(bom.assemblySequence.length).toBeGreaterThan(0);
      expect(bom.cost.totalCost).toBeGreaterThan(0);
      // W1-B: configured target is separate from measured evidence (never stamp 0.998 as measured).
      expect(bom.validation.configuredTargetAccuracy).toBe(0.998);
      expect(bom.validation.measuredAccuracy).toBeNull();
      expect(bom.accuracy).toBeUndefined();
    });

    it('should include frame profile in BOM', async () => {
      if (!mockPattern || !mockSystemPack) {
        console.warn('Mock pattern or system pack not found, skipping test');
        return;
      }

      const bom = await generator.generateCompleteBOM(
        mockWindowUnit,
        mockPattern,
        mockSystemPack
      );

      const frameProfile = bom.profiles.find(p => p.role === 'frame');
      expect(frameProfile).toBeDefined();
      expect(frameProfile?.length).toBeGreaterThan(0);
    });

    it('should calculate accurate costs', async () => {
      if (!mockPattern || !mockSystemPack) {
        console.warn('Mock pattern or system pack not found, skipping test');
        return;
      }

      const bom = await generator.generateCompleteBOM(
        mockWindowUnit,
        mockPattern,
        mockSystemPack
      );

      const calculatedTotal = 
        bom.cost.materialCost +
        bom.cost.laborCost +
        bom.cost.hardwareCost +
        bom.cost.glazingCost +
        bom.cost.accessoriesCost;

      expect(bom.cost.totalCost).toBeCloseTo(calculatedTotal, 2);
    });

    it('should generate assembly sequence', async () => {
      if (!mockPattern || !mockSystemPack) {
        console.warn('Mock pattern or system pack not found, skipping test');
        return;
      }

      const bom = await generator.generateCompleteBOM(
        mockWindowUnit,
        mockPattern,
        mockSystemPack
      );

      expect(bom.assemblySequence.length).toBeGreaterThan(0);
      expect(bom.assemblySequence[0].step).toBe(1);
    });

    it('should include metadata with checksum and catalogue pack identity', async () => {
      expect(mockPattern).toBeDefined();
      expect(mockSystemPack).toBeDefined();
      expect(mockSystemPack.id).toBeUndefined();
      expect(mockSystemPack.meta.id).toBe('rock60');

      const bom = await generator.generateCompleteBOM(
        mockWindowUnit,
        mockPattern,
        mockSystemPack
      );

      expect(bom.metadata.checksum).toBeDefined();
      expect(bom.metadata.patternUsed).toBe(mockPattern.id);
      expect(bom.metadata.systemPackUsed).toBe('rock60');
    });

    it('should prefer an explicit pack id over the catalogue metadata id', async () => {
      expect(mockPattern).toBeDefined();
      expect(mockSystemPack).toBeDefined();
      const packWithId = { ...mockSystemPack, id: 'explicit-rock60' };

      const bom = await generator.generateCompleteBOM(
        mockWindowUnit,
        mockPattern,
        packWithId
      );

      expect(bom.metadata.systemPackUsed).toBe('explicit-rock60');
    });
  });
});


