import { isCadDesktopLayout, useStudioBreakpoint, type StudioBreakpoint } from '@/hooks/useStudioBreakpoint';
import { useContainerSize } from '@/hooks/useContainerSize';
import { isRTL } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Link, useParams } from 'react-router-dom';
import { fabricatorRoutes } from '@/lib/fabricator/routes';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/shared/ui/ui/sheet';
import { PanelLeft, PanelRight } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DesktopWorkspaceNotice } from './DesktopWorkspaceNotice';
import { EngineeringInspector, type InspectorSelectionKind } from './EngineeringInspector';
import { ProjectPositionNavigator } from './ProjectPositionNavigator';
import type { WindowUnit } from '@/types/fabricator';

/** Same bands as useStudioBreakpoint, but from measured shell width (not window). */
function breakpointFromWidth(width: number): StudioBreakpoint {
  if (width < 768) return 'mobile';
  if (width < 1024) return 'tablet';
  if (width < 1440) return 'laptop';
  return 'desktop';
}

export interface DesignWorkspaceShellProps {
  positions: WindowUnit[];
  project: WindowUnit | null;
  onSelectPosition: (id: string) => void;
  /**
   * Optional guarded select (save-then-navigate). When provided, the position
   * list uses this instead of onSelectPosition so dirty designs persist first.
   */
  onSelectPositionGuarded?: (id: string) => void;
  onAddPosition?: () => void;
  selectionKind?: InspectorSelectionKind;
  children: React.ReactNode;
  /** When true, right inspector is omitted (DraftingWorkbench already has one). */
  hideOuterInspector?: boolean;
}

export const DesignWorkspaceShell: React.FC<DesignWorkspaceShellProps> = ({
  positions,
  project,
  onSelectPosition,
  onSelectPositionGuarded,
  onAddPosition,
  selectionKind = 'pose',
  children,
  hideOuterInspector = false,
}) => {
  const { ref, size } = useContainerSize<HTMLDivElement>();
  const retainedWorkspaceRef = useRef<HTMLDivElement | null>(null);
  const viewportBp = useStudioBreakpoint();
  // Prefer measured shell width so nested rails do not compound with the viewport;
  // fall back to viewport breakpoint only while ResizeObserver is unmeasured.
  const bp = size.width != null && size.width > 0 ? breakpointFromWidth(size.width) : viewportBp;
  const { projectId, poseId } = useParams<{ projectId?: string; poseId?: string }>();
  const { t, i18n } = useTranslation('fabricator');
  const rtl = isRTL(i18n.language);
  const cadOk = isCadDesktopLayout(bp);
  const [navOpen, setNavOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  // React 18: set inert via DOM so retained CAD workspace cannot receive keyboard focus.
  useEffect(() => {
    const el = retainedWorkspaceRef.current;
    if (!el) return;
    if (!cadOk) {
      el.setAttribute('inert', '');
      if (el.contains(document.activeElement)) {
        (document.activeElement as HTMLElement).blur?.();
      }
    } else {
      el.removeAttribute('inert');
    }
  }, [cadOk]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNavOpen(false);
        setInspectorOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggleNav = useCallback(() => setNavOpen((v) => !v), []);
  const toggleInspector = useCallback(() => setInspectorOpen((v) => !v), []);

  const selectPose = onSelectPositionGuarded ?? onSelectPosition;
  const nav = (
    <ProjectPositionNavigator
      positions={positions}
      activeId={project?.id}
      onSelect={(id) => {
        selectPose(id);
        setNavOpen(false);
      }}
      onAdd={onAddPosition}
    />
  );

  const inspector = (
    <EngineeringInspector project={project} selectionKind={selectionKind} />
  );

  const showInlineRails = bp === 'desktop';
  const collapseLeft = bp === 'laptop';

  return (
    <div
      ref={ref}
      className="h-full w-full flex min-h-0 overflow-hidden"
      data-testid="design-workspace-shell"
      data-breakpoint={bp}
      data-container-width={size.width ?? undefined}
    >
      {showInlineRails && (
        <div className="w-56 flex-shrink-0 border-e border-amber-600/20 min-h-0">
          {nav}
        </div>
      )}

      {collapseLeft && (
        <button
          type="button"
          onClick={toggleNav}
          className="w-8 flex-shrink-0 border-e border-amber-600/20 flex items-start justify-center pt-3 text-warning hover:bg-amber-500/10"
          aria-label={t('industrial.positions.open', 'Open positions')}
          aria-expanded={navOpen}
        >
          <PanelLeft size={16} />
        </button>
      )}

      {bp === 'tablet' && (
        <button
          type="button"
          onClick={toggleNav}
          className="w-8 flex-shrink-0 border-e border-amber-600/20 flex items-start justify-center pt-3 text-warning hover:bg-amber-500/10"
          aria-label={t('industrial.positions.open', 'Open positions')}
          aria-expanded={navOpen}
        >
          <PanelLeft size={16} />
        </button>
      )}

      <div className={cn('relative flex-1 min-w-0 min-h-0', !cadOk && 'overflow-auto')}>
        {/* Keep workspace children mounted across CAD-threshold resizes so 3D state survives.
            `inert` removes the subtree from sequential focus / input while retained. */}
        <div
          ref={retainedWorkspaceRef}
          className={cn('h-full min-h-0', !cadOk && 'absolute inset-0 opacity-0')}
          aria-hidden={!cadOk}
          data-cad-workspace={cadOk ? 'active' : 'retained'}
          data-inert={!cadOk ? 'true' : undefined}
        >
          {children}
        </div>
        {!cadOk ? (
          <div className="p-3 space-y-3">
            {project && (
              <section aria-label="Position design summary" className="rounded border border-amber-600/30 p-4 text-sm text-warning break-words">
                <h2 className="font-semibold">{project.posNumber || 'Position'} · Design summary</h2>
                <p className="mt-2">{project.overallWidth} × {project.overallHeight} mm</p>
                <p>{project.systemPackId || 'System not selected'}</p>
                {projectId && poseId && <div className="mt-3 flex flex-wrap gap-3">
                  <Link className="rounded border border-amber-600/40 px-3 py-2" to={fabricatorRoutes.poseMeasuring(projectId, poseId)}>Edit measurements</Link>
                  <Link className="rounded border border-amber-600/40 px-3 py-2" to={fabricatorRoutes.poseBOM(projectId, poseId)}>Review BOM</Link>
                </div>}
              </section>
            )}
            <DesktopWorkspaceNotice />
          </div>
        ) : null}
      </div>

      {!hideOuterInspector && showInlineRails && (
        <div className="w-72 flex-shrink-0 border-s border-amber-600/20 min-h-0">
          {inspector}
        </div>
      )}

      {!hideOuterInspector && (bp === 'laptop' || bp === 'tablet') && (
        <button
          type="button"
          onClick={toggleInspector}
          className="w-8 flex-shrink-0 border-s border-amber-600/20 flex items-start justify-center pt-3 text-warning hover:bg-amber-500/10"
          aria-label={t('industrial.inspector.open', 'Open inspector')}
          aria-expanded={inspectorOpen}
        >
          <PanelRight size={16} />
        </button>
      )}

      <Sheet open={navOpen} onOpenChange={setNavOpen}>
        <SheetContent
          side={rtl ? 'right' : 'left'}
          className="w-72 p-0 bg-background border-amber-600/30"
        >
          <SheetHeader className="p-3 border-b border-amber-600/20">
            <SheetTitle className="text-warning text-sm">
              {t('industrial.positions.title', 'Positions')}
            </SheetTitle>
            <SheetDescription className="sr-only">
              {t('industrial.positions.search', 'Search positions')}
            </SheetDescription>
          </SheetHeader>
          <div className="h-[calc(100%-52px)]">{nav}</div>
        </SheetContent>
      </Sheet>

      {!hideOuterInspector && (
        <Sheet open={inspectorOpen} onOpenChange={setInspectorOpen}>
          <SheetContent
            side={rtl ? 'left' : 'right'}
            className="w-80 p-0 bg-background border-amber-600/30"
          >
            <SheetHeader className="p-3 border-b border-amber-600/20">
              <SheetTitle className="text-warning text-sm">
                {t('industrial.inspector.title', 'Properties')}
              </SheetTitle>
              <SheetDescription className="sr-only">
                {t('industrial.inspector.title', 'Properties')}
              </SheetDescription>
            </SheetHeader>
            <div className="h-[calc(100%-52px)]">{inspector}</div>
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
};
