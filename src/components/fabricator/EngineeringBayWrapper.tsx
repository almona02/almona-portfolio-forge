import { publishActiveProject } from '@/lib/fabricator/activeProjectBridge';
/**
 * EngineeringBayWrapper - Connects EngineeringBay to FabricatorWorkspaceContext
 * 
 * This wrapper component:
 * - Reads currentProject from FabricatorWorkspaceContext
 * - Handles project loading from route params (optional projectId)
 * - Passes project data and callbacks to EngineeringBay
 * - Manages profile data from context or props
 */

import { useFabricatorWorkspace } from '@/context/FabricatorWorkspaceContext';
import { useProjectPositions, useUpsertPose } from '@/hooks/useFabricatorQueries';
import { catalogProfilesOrEmpty } from '@/lib/fabricator/catalog/CatalogResolver';
import type { DesignCompletionPayload } from '@/lib/fabricator/engineering/designCompletion';
import { fabricatorRoutes } from '@/lib/fabricator/routes';
import { saveThenNavigate } from '@/lib/fabricator/saveThenNavigate';
import { FeatureFlags } from '@/lib/featureFlags';
import { isFabricatorUuid, persistenceErrorMessage } from '@/lib/supabase/fabricatorClientV2';
import { useJobsStore } from '@/store/jobsStore';
import { useWorkflowStore } from '@/store/workflowStore';
import { Profile, WindowUnit } from '@/types/fabricator';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { toast } from 'sonner';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DesignWorkspaceShell } from './shell/DesignWorkspaceShell';
import { EngineeringBay } from './EngineeringBay';

// Optional: If projectId is provided in route, we can load it
// Otherwise, use currentProject from context
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
interface EngineeringBayWrapperProps {
  // No props needed - uses context and route params
}

export const EngineeringBayWrapper: React.FC<EngineeringBayWrapperProps> = () => {
  const { projectId, poseId } = useParams<{ projectId?: string; poseId?: string }>();
  const navigate = useNavigate();
  const upsertPose = useUpsertPose();
  const savingDesign = useRef(false);
  const persistDesignRef = useRef<() => Promise<boolean>>(async () => true);
  // Owner/project/position routes are authoritative by contract. The rollout
  // flag applies only to legacy routes that do not carry the full identity.
  const useV2 = Boolean(projectId && poseId) || FeatureFlags.FABRICATOR_READ_V2;
  const { state, dispatch } = useFabricatorWorkspace();
  const { jobs, setSelectedJob } = useJobsStore();
  const { currentProject: authoritativeProject, setCurrentProject, setDesignData, completeStep, workflowIdentity } = useWorkflowStore();
  const effectivePoseId = useV2 ? poseId : (poseId ?? projectId);

  // Pose-centric: when v2 and route has poseId, load from usePose(poseId); else jobs + context
  const currentProject = useMemo<WindowUnit | null>(() => {
    if (useV2) return authoritativeProject?.id === effectivePoseId ? authoritativeProject : null;
    if (effectivePoseId) {
      const foundJob = jobs.find((job) => job.id === effectivePoseId);
      if (foundJob) return foundJob;
    }
    return state.currentProject;
  }, [useV2, effectivePoseId, authoritativeProject, jobs, state.currentProject]);

  useEffect(() => {
    if (effectivePoseId) {
      if (useV2 && currentProject) {
        dispatch({ type: 'SET_CURRENT_PROJECT', payload: currentProject });
        setSelectedJob(effectivePoseId);
      } else {
        const foundJob = jobs.find((job) => job.id === effectivePoseId);
        if (foundJob) {
          dispatch({ type: 'SET_CURRENT_PROJECT', payload: foundJob });
          setSelectedJob(effectivePoseId);
          setCurrentProject(foundJob);
          setDesignData(foundJob);
        }
      }
    }
  }, [useV2, effectivePoseId, currentProject, jobs, dispatch, setSelectedJob, setCurrentProject, setDesignData]);

  // UP-06: resolve catalog profiles for the active pack only — never substitute ROCK60/first pack.
  const profiles = useMemo<Profile[]>(
    () => catalogProfilesOrEmpty(currentProject?.systemPackId),
    [currentProject?.systemPackId],
  );

  // Get related positions (sibling poses within the same project)
  const resolvedProjectId = useMemo<string | undefined>(() => {
    if (projectId && isFabricatorUuid(projectId)) return projectId;
    const cp = currentProject as WindowUnit & { projectId?: string } | null;
    if (cp?.projectId && isFabricatorUuid(cp.projectId)) return cp.projectId;
    return cp?.projectCode ?? projectId ?? undefined;
  }, [projectId, currentProject]);

  const allSiblingPositions = useProjectPositions(resolvedProjectId);

  const relatedPositions = useMemo<WindowUnit[]>(() => {
    if (!currentProject) return allSiblingPositions;
    const others = allSiblingPositions.filter((wu) => wu.id !== currentProject.id);
    const currentInList = allSiblingPositions.some((wu) => wu.id === currentProject.id);
    if (currentInList) return allSiblingPositions;
    return [currentProject, ...others];
  }, [currentProject, allSiblingPositions]);

  const handleDesignComplete = async (payload: DesignCompletionPayload) => {
    // Fail closed for awaiters (validateAsync / saveThenNavigate): never resolve as
    // success when persistence did not complete.
    if (!currentProject) {
      const message = 'Cannot save design: project data is missing.';
      toast.error(message);
      throw new Error(message);
    }
    if (savingDesign.current) {
      throw new Error('Cannot save design: a save is already in progress.');
    }

    const updatedProject: WindowUnit = {
      ...currentProject,
      components: payload.components,
      grid: payload.grid,
      systemPackId: payload.systemPackId ?? undefined,
      presetId: payload.presetId ?? undefined,
    };

    dispatch({ type: 'SET_CURRENT_PROJECT', payload: updatedProject });
    dispatch({ type: 'UPDATE_PROJECT_COMPONENTS', payload: payload.components });

    setCurrentProject(updatedProject);
    setDesignData(updatedProject);
    if (useV2) {
      if (!workflowIdentity) {
        const message = 'Cannot save design: authoritative position identity is unavailable.';
        toast.error(message);
        throw new Error(message);
      }
      savingDesign.current = true;
      try {
        await upsertPose.mutateAsync({
          mode: 'update',
          expected: {
            positionId: workflowIdentity.positionId,
            projectId: workflowIdentity.projectId,
            revision: workflowIdentity.revision,
          },
          windowUnit: updatedProject,
          grid: payload.grid as unknown as Record<string, unknown>,
          selectedPreset: payload.presetId ?? undefined,
        });
      } catch (error) {
        toast.error(`Failed to save design: ${persistenceErrorMessage(error)}`);
        throw error instanceof Error ? error : new Error(persistenceErrorMessage(error));
      } finally {
        savingDesign.current = false;
      }
    }
    if (payload.closeAfterSave) { void publishActiveProject(null); void navigate(fabricatorRoutes.studioProjects()); return; }
    // Pose swipe / save-then-navigate: persist only, stay on design step.
    if (payload.persistOnly) return;
    completeStep('design');

    const projKey = resolvedProjectId ?? projectId ?? 'default';
    const poseKey = effectivePoseId ?? currentProject.id;
    void navigate(fabricatorRoutes.poseBOM(projKey, poseKey));
  };

  const handleBackToMeasuring = () => {
    if (projectId && poseId) {
      void navigate(fabricatorRoutes.poseMeasuring(projectId, poseId));
    } else {
      void navigate(fabricatorRoutes.newProjectWizard());
    }
  };

  const navigateToPosition = useCallback((id: string) => {
    if (useV2) {
      // V2: navigate directly; usePoseV2 will load it from Supabase
      const projKey = resolvedProjectId ?? 'default';
      void navigate(fabricatorRoutes.poseDesign(projKey, id));
    } else {
      const foundJob = jobs.find((job) => job.id === id);
      if (foundJob) {
        dispatch({ type: 'SET_CURRENT_PROJECT', payload: foundJob });
        setSelectedJob(id);
        const projectKey = (foundJob as WindowUnit & { projectId?: string }).projectId ?? foundJob.projectCode ?? foundJob.orderNumber;
        void navigate(fabricatorRoutes.poseDesign(projectKey, id));
      }
    }
  }, [useV2, resolvedProjectId, jobs, navigate, dispatch, setSelectedJob]);

  const handleSelectPosition = useCallback((id: string) => {
    navigateToPosition(id);
  }, [navigateToPosition]);

  const handleSelectPositionGuarded = useCallback((id: string) => {
    if (currentProject?.id === id) return;
    void (async () => {
      const ok = await saveThenNavigate(
        { kind: 'pose', poseId: id },
        {
          save: () => persistDesignRef.current(),
          resolveTarget: () => id,
          navigate: navigateToPosition,
        },
      );
      if (!ok) {
        toast.error('Save failed — stayed on current position.');
      }
    })();
  }, [currentProject?.id, navigateToPosition]);

  // Bare /studio/design (no ids) → project/pose picker, not a dead-end alert
  if (!projectId || !poseId) {
    const recent = jobs.slice(0, 12);
    return (
      <div
        className="h-full w-full bg-background p-8 text-warning overflow-auto"
        data-testid="design-pose-picker"
      >
        <h1 className="text-xl font-semibold text-warning mb-2">Select a project position</h1>
        <p className="text-sm text-muted-foreground mb-6">
          Design Studio needs a project and position. Open Projects or pick a recent unit below.
        </p>
        <Link
          to={fabricatorRoutes.studioProjects()}
          className="inline-flex px-4 py-2 rounded bg-amber-600 text-white text-sm font-medium hover:bg-amber-500"
        >
          Open Projects
        </Link>
        {recent.length > 0 && (
          <ul className="mt-8 space-y-2 max-w-lg">
            {recent.map((job) => {
              const projKey =
                (job as WindowUnit & { projectId?: string }).projectId ??
                job.projectCode ??
                job.orderNumber ??
                'default';
              return (
                <li key={job.id}>
                  <Link
                    to={fabricatorRoutes.poseDesign(String(projKey), job.id)}
                    className="block px-3 py-2 rounded border border-amber-900/40 hover:border-amber-600/60 text-sm truncate"
                    title={job.id}
                  >
                    {job.projectCode || projKey} ·{' '}
                    {job.positionMeta?.posNumber || job.positionMeta?.roomOrZone || job.id.slice(0, 8)}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

  if (useV2 && (!effectivePoseId || !currentProject)) {
    return <div role="alert" className="h-full w-full bg-background p-8 text-destructive">Authoritative project and position data is unavailable.</div>;
  }

  return (
    <div className="h-full w-full flex flex-col overflow-hidden">
      <DesignWorkspaceShell
        positions={relatedPositions}
        project={currentProject}
        onSelectPosition={handleSelectPosition}
        onSelectPositionGuarded={handleSelectPositionGuarded}
        onAddPosition={undefined}
      >
        <EngineeringBay
          project={currentProject}
          onDesignComplete={handleDesignComplete}
          profiles={profiles}
          relatedPositions={relatedPositions}
          onSelectPosition={handleSelectPosition}
          onBackToMeasuring={handleBackToMeasuring}
          onAddNewPose={undefined}
          onRegisterPersist={(persist) => {
            persistDesignRef.current = persist;
          }}
        />
      </DesignWorkspaceShell>
    </div>
  );
};

