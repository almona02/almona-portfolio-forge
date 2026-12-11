import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isSaveThenNavigateInFlight, saveThenNavigate } from './saveThenNavigate';

describe('saveThenNavigate', () => {
  beforeEach(() => {
    // Drain any leftover in-flight lock from a failed prior test.
    expect(isSaveThenNavigateInFlight()).toBe(false);
  });

  it('awaits save before navigating', async () => {
    const order: string[] = [];
    const ok = await saveThenNavigate(
      { kind: 'pose', poseId: 'b' },
      {
        save: async () => {
          order.push('save');
          return true;
        },
        resolveTarget: () => 'b',
        navigate: async () => {
          order.push('nav');
        },
      },
    );
    expect(ok).toBe(true);
    expect(order).toEqual(['save', 'nav']);
  });

  it('stays put when save fails', async () => {
    const navigate = vi.fn();
    const ok = await saveThenNavigate(
      { kind: 'next' },
      {
        save: async () => false,
        resolveTarget: () => 'next-id',
        navigate,
      },
    );
    expect(ok).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('rejects concurrent navigations', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = saveThenNavigate(
      { kind: 'pose', poseId: 'a' },
      {
        save: async () => {
          await gate;
          return true;
        },
        resolveTarget: () => 'a',
        navigate: () => undefined,
      },
    );
    const second = saveThenNavigate(
      { kind: 'pose', poseId: 'b' },
      {
        save: async () => true,
        resolveTarget: () => 'b',
        navigate: () => undefined,
      },
    );
    expect(await second).toBe(false);
    release();
    expect(await first).toBe(true);
  });
});
