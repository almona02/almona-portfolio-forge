/**
 * FP-029 / F01 — Export lifecycle must not claim transport success without ack.
 */
import { describe, expect, it } from 'vitest';
import {
  advanceMachineExportLifecycle,
  MACHINE_EXPORT_LIFECYCLE_STATES,
  requiresTransportAcknowledgement,
} from './machineExportLifecycle';

describe('machineExportLifecycle (F01)', () => {
  it('enumerates generated → downloaded → transmitted → accepted → completed', () => {
    expect(MACHINE_EXPORT_LIFECYCLE_STATES).toEqual([
      'generated',
      'downloaded',
      'transmitted',
      'accepted',
      'completed',
    ]);
  });

  it('allows generated and downloaded without transport ack', () => {
    expect(
      advanceMachineExportLifecycle('generated', 'gcode', {
        note: 'G-code generated',
        at: '2026-12-12T00:00:00.000Z',
      })
    ).toMatchObject({ state: 'generated', format: 'gcode' });
    expect(
      advanceMachineExportLifecycle('downloaded', 'mdb-json-intermediate', {
        note: 'Intermediate JSON downloaded — not controller-ready',
        at: '2026-12-12T00:00:00.000Z',
      })
    ).toMatchObject({ state: 'downloaded', format: 'mdb-json-intermediate' });
  });

  it('rejects transmitted/accepted/completed without transport acknowledgement', () => {
    for (const state of ['transmitted', 'accepted', 'completed'] as const) {
      expect(requiresTransportAcknowledgement(state)).toBe(true);
      expect(() => advanceMachineExportLifecycle(state, 'gcode')).toThrow(
        /without a real transport acknowledgement/i
      );
    }
  });

  it('allows transport states only when acknowledgement is explicit', () => {
    expect(
      advanceMachineExportLifecycle('accepted', 'mdb-binary', {
        transportAcknowledged: true,
        at: '2026-12-12T00:00:00.000Z',
      }).state
    ).toBe('accepted');
  });
});
