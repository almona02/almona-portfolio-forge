/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/no-misused-promises, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment */
import { describe, expect, it, beforeEach } from 'vitest';
import { useWorkflowStore } from './workflowStore';
import type { WindowUnit } from '@/types/fabricator';

const baseProject = () =>
  ({
    id: 'pos1',
    projectId: 'p1',
    revision: 3,
    overallWidth: 1200,
    overallHeight: 1400,
    type: 'window',
    systemPackId: 'rock60',
    color: '#fff',
    glazing: {},
    grid: { rows: 1, cols: 1, cells: [{ id: '0-0', row: 0, col: 0, type: 'fixed' }] },
    components: [],
    hardware: [],
    positionMeta: {},
    quantity: 1,
    status: 'design',
  }) as unknown as WindowUnit;

const identity = { ownerUserId: 'u1', projectId: 'p1', positionId: 'pos1', source: 'v2' as const, revision: 3 };

describe('workflowStore.acknowledgePoseRevision', () => {
  beforeEach(() => useWorkflowStore.getState().clearWorkflow());

  it('advances the acknowledged revision and clears dirty when nothing changed in flight', () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity, baseProject());
    const { editGeneration, editSessionId } = useWorkflowStore.getState();

    useWorkflowStore.getState().acknowledgePoseRevision({
      positionId: 'pos1', ownerUserId: 'u1', revision: 4, submittedGeneration: editGeneration, submittedSessionId: editSessionId,
    });

    const s = useWorkflowStore.getState();
    expect(s.workflowIdentity?.revision).toBe(4);
    expect(s.currentProject?.revision).toBe(4);
    expect(s.workflowDraftDirty).toBe(false);
  });

  it('supports two sequential saves using the acknowledged revision (no refresh)', () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity, baseProject());
    const sessionId = useWorkflowStore.getState().editSessionId;

    useWorkflowStore.getState().acknowledgePoseRevision({ positionId: 'pos1', ownerUserId: 'u1', revision: 4, submittedGeneration: 0, submittedSessionId: sessionId });
    useWorkflowStore.getState().setDesignData({ ...baseProject(), revision: 4 });
    const gen = useWorkflowStore.getState().editGeneration;
    useWorkflowStore.getState().acknowledgePoseRevision({ positionId: 'pos1', ownerUserId: 'u1', revision: 5, submittedGeneration: gen, submittedSessionId: sessionId });

    const s = useWorkflowStore.getState();
    expect(s.workflowIdentity?.revision).toBe(5);
    expect(s.currentProject?.revision).toBe(5);
  });

  it('advances revision but preserves newer edits made while the save was in flight', () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity, baseProject());
    const { editGeneration, editSessionId } = useWorkflowStore.getState();

    useWorkflowStore.getState().setDesignData({ ...baseProject(), overallWidth: 1300, revision: 3 });

    useWorkflowStore.getState().acknowledgePoseRevision({
      positionId: 'pos1', ownerUserId: 'u1', revision: 4, submittedGeneration: editGeneration, submittedSessionId: editSessionId,
    });

    const s = useWorkflowStore.getState();
    expect(s.currentProject?.revision).toBe(4);
    expect(s.currentProject?.overallWidth).toBe(1300);
    expect(s.workflowDraftDirty).toBe(true);
  });

  it('does not touch the active position when it differs from the saved pose', () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity, baseProject());
    const sessionId = useWorkflowStore.getState().editSessionId;
    useWorkflowStore.getState().alignShellProject({ ...baseProject(), id: 'pos2', projectId: 'p2', revision: 3 });

    useWorkflowStore.getState().acknowledgePoseRevision({
      positionId: 'pos1', ownerUserId: 'u1', revision: 4, submittedGeneration: 0, submittedSessionId: sessionId,
    });

    const s = useWorkflowStore.getState();
    expect(s.currentProject?.id).toBe('pos2');
    expect(s.currentProject?.revision).toBe(3);
  });

  it('does not advance a new session from an old response (A→B→A)', () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity, baseProject()); // session 1, rev 3
    const { editGeneration, editSessionId } = useWorkflowStore.getState();

    // Navigate A→B→A: hydrate B (identity change), then re-hydrate A.
    useWorkflowStore.getState().hydrateAuthoritativePosition(
      { ownerUserId: 'u1', projectId: 'p2', positionId: 'pos2', source: 'v2' as const, revision: 1 },
      { ...baseProject(), id: 'pos2', projectId: 'p2', revision: 1 },
    );
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity, baseProject()); // session 3, rev 3

    // Old response (rev 4) from session 1 exceeds the newly hydrated rev 3.
    useWorkflowStore.getState().acknowledgePoseRevision({
      positionId: 'pos1', ownerUserId: 'u1', revision: 4, submittedGeneration: editGeneration, submittedSessionId: editSessionId,
    });

    const s = useWorkflowStore.getState();
    expect(s.workflowIdentity?.revision).toBe(3); // NOT advanced to 4
    expect(s.currentProject?.revision).toBe(3);
  });

  it('does not reuse a session token after clearWorkflow + reopen', () => {
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity, baseProject()); // session 1
    const { editSessionId } = useWorkflowStore.getState();

    useWorkflowStore.getState().clearWorkflow(); // must NOT reset editSessionId
    useWorkflowStore.getState().hydrateAuthoritativePosition(identity, baseProject()); // session 2

    useWorkflowStore.getState().acknowledgePoseRevision({
      positionId: 'pos1', ownerUserId: 'u1', revision: 4, submittedGeneration: 0, submittedSessionId: editSessionId,
    });

    const s = useWorkflowStore.getState();
    expect(s.workflowIdentity?.revision).toBe(3); // old-session ack skipped (token not reused)
    expect(s.currentProject?.revision).toBe(3);
  });
});
