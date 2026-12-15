/**
 * FP-DXF-002 — Interactive industrial profile recognition workspace.
 * Mounts beside DXFProfileImporter inside Profile Tuning Studio (Smartscan).
 * Not a parallel studio or second extraction engine.
 */

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Button } from '@/shared/ui/ui/button';
import { Badge } from '@/shared/ui/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/ui/card';
import { Input } from '@/shared/ui/ui/input';
import { Label } from '@/shared/ui/ui/label';
import { Checkbox } from '@/shared/ui/ui/checkbox';
import { Alert, AlertDescription } from '@/shared/ui/ui/alert';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/ui/select';
import { toast } from 'sonner';
import { Crosshair, UploadCloud, ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';
import type { Profile, SystemPack } from '@/types/fabricator';
import type { DxfExtractResponse } from '@/lib/fabricator/dxf/dxfContourBridge';
import { generateProfileCrossSection } from '@/lib/3d/windowGeometry';
import { validateProfileContour } from '@/lib/3d/profileContourGeometry';
import {
  candidateViewBox,
  computeDrawingViewBox,
  handlesForCandidate,
  pointsToPath,
  toSvgViewBox,
} from '@/lib/fabricator/dxf/dxfSourceViewModel';
import {
  confirmSelectedCandidate,
  createEmptyRecognitionSession,
  getSelectedCandidate,
  isConfirmationStale,
  parseDatumCoordinate,
  saveConfirmedContourWorkshopRevision,
  selectCandidate,
  sessionFromExtract,
  setSessionDatum,
  setSessionLayers,
  setSessionRole,
  validateDatumMm,
  type DxfRecognitionSession,
} from '@/lib/fabricator/dxf/dxfRecognitionSession';
import type { ProfileRole } from '@/components/fabricator/smartscan/RoleTagger';
import { getApiBase } from '@/lib/apiBase';

async function extractContoursFile(
  file: File,
  opts?: {
    unitOverrideMmFactor?: number;
    includeLayers?: string[];
    includeHandles?: string[];
  },
): Promise<DxfExtractResponse> {
  const form = new FormData();
  form.append('file', file);
  if (opts?.unitOverrideMmFactor != null && Number.isFinite(opts.unitOverrideMmFactor)) {
    form.append('unit_override_mm_factor', String(opts.unitOverrideMmFactor));
  }
  if (opts?.includeLayers?.length) {
    if (opts.includeLayers.some((n) => n.includes(','))) {
      throw new Error('invalid_include_layers:comma_in_name_unsupported');
    }
    form.append('include_layers', opts.includeLayers.join(','));
  }
  if (opts?.includeHandles?.length) {
    if (opts.includeHandles.some((n) => n.includes(','))) {
      throw new Error('invalid_include_handles:comma_in_name_unsupported');
    }
    form.append('include_handles', opts.includeHandles.join(','));
  }
  const res = await fetch(`${getApiBase()}/api/v2/profile-import/extract-contours`, {
    method: 'POST',
    body: form,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof json.detail === 'string' ? json.detail : `HTTP ${res.status}`);
  }
  return json as DxfExtractResponse;
}

const ROLES: ProfileRole[] = ['frame', 'sash', 'mullion', 'transom', 'glazing_bead', 'panel'];

export type DxfProfileRecognitionWorkspaceProps = {
  baseProfile?: Profile | null;
  workshopPack?: SystemPack | null;
  ownerUserId?: string | null;
  onConfirmedProfile?: (profile: Profile) => void;
  onWorkshopSaved?: (pack: SystemPack, version: number) => void;
};

export const DxfProfileRecognitionWorkspace: React.FC<DxfProfileRecognitionWorkspaceProps> = ({
  baseProfile,
  workshopPack,
  ownerUserId,
  onConfirmedProfile,
  onWorkshopSaved,
}) => {
  const [session, setSession] = useState<DxfRecognitionSession>(createEmptyRecognitionSession);
  const [busy, setBusy] = useState(false);
  const [unitOverride, setUnitOverride] = useState('');
  const [hoverCandidateId, setHoverCandidateId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [fitMode, setFitMode] = useState<'drawing' | 'candidate'>('drawing');
  const [datumDraft, setDatumDraft] = useState<{ x: string; y: string }>({ x: '0', y: '0' });
  const [datumError, setDatumError] = useState<string | null>(null);
  const fileRef = useRef<File | null>(null);
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const selected = getSelectedCandidate(session);
  const highlightId = hoverCandidateId ?? session.selectedCandidateId;
  const highlightCand =
    session.extract?.candidates?.find((c) => c.candidate_id === highlightId) ?? null;
  const highlightHandles = highlightCand ? handlesForCandidate(highlightCand) : new Set<string>();

  const viewBox = useMemo(() => {
    if (fitMode === 'candidate' && selected) return candidateViewBox(selected);
    return computeDrawingViewBox(session.extract);
  }, [fitMode, selected, session.extract]);

  const base: Profile = useMemo(
    () =>
      baseProfile ?? {
        id: `dxf-ws-${session.extract?.source_sha256?.slice(0, 8) ?? 'new'}`,
        name: session.extract?.source_filename?.replace(/\.(dxf|dwg)$/i, '') ?? 'DXF Profile',
        material: 'aluminum',
        width: selected?.derived_width_mm ?? 50,
        height: selected?.derived_depth_mm ?? 30,
        color: '#C0C0C0',
        costPerMeter: 0,
        cuttingAllowance: 3,
        stockQuantity: 0,
        minStockLevel: 0,
        supplier: 'DXF Import',
        profileRole: 'frame',
      },
    [baseProfile, session.extract, selected],
  );

  const representationLabel = useMemo(() => {
    if (!session.lastDecision?.profile?.contourGeometry) {
      if (session.phase === 'confirmed' || session.phase === 'saved') return 'unresolved';
      return 'pending';
    }
    const section = generateProfileCrossSection(session.lastDecision.profile);
    return section.representation ?? 'unknown';
  }, [session.lastDecision, session.phase]);

  const runExtract = useCallback(
    async (file: File, scope?: { layers?: string[]; handles?: string[] }) => {
      setBusy(true);
      try {
        fileRef.current = file;
        const override =
          unitOverride.trim() === '' ? undefined : Number(unitOverride.trim());
        if (unitOverride.trim() !== '' && !(Number.isFinite(override) && (override as number) > 0)) {
          toast.error('Unit override must be a finite number > 0');
          return;
        }
        const extract = await extractContoursFile(file, {
          unitOverrideMmFactor: override,
          includeLayers: scope?.layers,
          includeHandles: scope?.handles,
        });
        const next = sessionFromExtract(extract);
        setSession(next);
        setDatumDraft({ x: String(next.datum.x), y: String(next.datum.y) });
        setDatumError(null);
        setFitMode('drawing');
        setZoom(1);
        setPan({ x: 0, y: 0 });
        if (extract.scope?.scope_warning) {
          toast.message(extract.scope.scope_warning);
        }
        if (extract.status === 'needs_unit_confirmation') {
          toast.message('Drawing units unknown — enter mm factor and re-extract.');
        } else if ((extract.candidate_count ?? 0) === 0) {
          toast.message('No closed contour candidates — selection unresolved.');
        } else {
          toast.message(
            `${extract.candidate_count} candidate(s) discovered — pending operator selection (largest is not manufacturing truth).`,
          );
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Extraction failed');
      } finally {
        setBusy(false);
      }
    },
    [unitOverride],
  );

  const onFile = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    void runExtract(file);
  };

  const reextractScoped = () => {
    if (!fileRef.current) {
      toast.message('Upload a DXF first');
      return;
    }
    const layers = Object.entries(session.visibleLayers)
      .filter(([, on]) => on)
      .map(([name]) => name);
    const allOn =
      layers.length === 0 ||
      layers.length === Object.keys(session.visibleLayers).length;
    void runExtract(fileRef.current, allOn ? undefined : { layers });
  };

  const applyDatumDraft = (): boolean => {
    const x = parseDatumCoordinate(datumDraft.x);
    const y = parseDatumCoordinate(datumDraft.y);
    if (!x.ok) {
      setDatumError(`Invalid datum X: ${x.reason}`);
      return false;
    }
    if (!y.ok) {
      setDatumError(`Invalid datum Y: ${y.reason}`);
      return false;
    }
    const checked = validateDatumMm({
      x: x.value,
      y: y.value,
      description: session.datum.description,
    });
    if (!checked.ok) {
      setDatumError(`Invalid datum: ${checked.reason}`);
      return false;
    }
    setDatumError(null);
    setSession((s) => setSessionDatum(s, checked.datum));
    return true;
  };

  const handleConfirm = () => {
    if (!session.selectedCandidateId) {
      toast.error('Select a candidate before confirmation (discovery is not confirmation).');
      return;
    }
    if (!applyDatumDraft()) {
      toast.error(datumError ?? 'Fix datum values before confirmation.');
      return;
    }
    // Re-read session after datum apply via functional update path:
    const withDatum = (() => {
      const x = parseDatumCoordinate(datumDraft.x);
      const y = parseDatumCoordinate(datumDraft.y);
      if (!x.ok || !y.ok) return session;
      const checked = validateDatumMm({
        x: x.value,
        y: y.value,
        description: session.datum.description,
      });
      if (!checked.ok) return session;
      return setSessionDatum(session, checked.datum);
    })();
    const { session: next, decision } = confirmSelectedCandidate(withDatum, base);
    setSession(next);
    if (!decision.accepted) {
      toast.error(`Confirmation blocked: ${decision.reason}`);
      // Do not call onConfirmedProfile / advance confirmation / publish revision.
      return;
    }
    onConfirmedProfile?.(decision.profile);
    toast.success('Geometry confirmed for design/simulation workshop use (not commercial approval).');
  };

  const handleSave = async () => {
    if (!workshopPack) {
      toast.error('No workshop pack bound — confirmation retained locally only.');
      return;
    }
    if (!session.lastDecision?.profile) {
      toast.error('Confirm geometry before save');
      return;
    }
    setBusy(true);
    try {
      const result = await saveConfirmedContourWorkshopRevision({
        session,
        confirmedProfile: session.lastDecision.profile,
        basePack: workshopPack,
        ownerUserId: ownerUserId ?? null,
      });
      setSession(result.session);
      if (!result.ok) {
        toast.error(`Save failed: ${result.reason}`);
        return;
      }
      if (result.pack && result.historyVersion != null) {
        onWorkshopSaved?.(result.pack, result.historyVersion);
      }
      toast.success(`Workshop revision v${result.historyVersion} saved (authority unavailable).`);
    } finally {
      setBusy(false);
    }
  };

  const stale = session.confirmation ? isConfirmationStale(session) : false;
  const blocking = session.extract?.blocking_diagnostics ?? [];
  const unsupported = session.extract?.inventory?.unsupported_present ?? [];

  return (
    <Card
      className="border-amber-500/40 bg-slate-950/40 shadow-premium"
      data-testid="dxf-recognition-workspace"
      data-phase={session.phase}
    >
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Crosshair className="h-5 w-5 text-amber-400" />
          DXF Profile Recognition Workspace
          <Badge variant="outline" className="text-xs">
            FP-DXF-002
          </Badge>
          <Badge variant="secondary" className="text-xs uppercase" data-testid="dxf-recognition-phase">
            {session.phase}
          </Badge>
        </CardTitle>
        <CardDescription>
          Select, inspect, confirm and save extracted contours. Discovery ≠ confirmation ≠
          manufacturing authority. Source overlay uses millimetre space after unit conversion —
          not a complete CAD viewer.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label htmlFor="dxf2-file">Authorized DXF</Label>
            <Input
              id="dxf2-file"
              type="file"
              accept=".dxf,.DXF"
              disabled={busy}
              onChange={(e) => onFile(e.target.files)}
              className="max-w-xs"
              data-testid="dxf-recognition-upload"
            />
          </div>
          <div>
            <Label htmlFor="dxf2-units">Unit → mm (if unitless)</Label>
            <Input
              id="dxf2-units"
              value={unitOverride}
              onChange={(e) => setUnitOverride(e.target.value)}
              placeholder="e.g. 1.0"
              className="w-28"
              data-testid="dxf-recognition-unit-override"
            />
          </div>
          <Button
            type="button"
            variant="secondary"
            disabled={busy || !fileRef.current}
            onClick={() => fileRef.current && void runExtract(fileRef.current)}
            data-testid="dxf-recognition-reextract"
          >
            <UploadCloud className="h-4 w-4 me-2" />
            Re-extract
          </Button>
        </div>

        {session.extract && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            {/* Viewer */}
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setZoom((z) => Math.min(8, z * 1.25))}>
                  <ZoomIn className="h-4 w-4" />
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setZoom((z) => Math.max(0.25, z / 1.25))}>
                  <ZoomOut className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setFitMode('drawing');
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                >
                  <Maximize2 className="h-4 w-4 me-1" /> Fit drawing
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!selected}
                  onClick={() => {
                    setFitMode('candidate');
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                >
                  Fit candidate
                </Button>
              </div>
              <div
                className="relative h-[360px] overflow-hidden rounded border border-slate-700 bg-slate-900 touch-none"
                data-testid="dxf-recognition-source-overlay"
                onPointerDown={(e) => {
                  dragRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
                  (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (!dragRef.current) return;
                  setPan({
                    x: dragRef.current.panX + (e.clientX - dragRef.current.x),
                    y: dragRef.current.panY + (e.clientY - dragRef.current.y),
                  });
                }}
                onPointerUp={() => {
                  dragRef.current = null;
                }}
              >
                <svg
                  className="h-full w-full"
                  viewBox={toSvgViewBox(viewBox)}
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                    transformOrigin: 'center',
                  }}
                >
                  {/* Source edges */}
                  {(session.extract.source_preview?.entities ?? []).map((ent) => {
                    if (session.visibleLayers[ent.layer] === false) return null;
                    const active = highlightHandles.has(ent.handle);
                    return (
                      <path
                        key={`${ent.handle}-${ent.dxftype}`}
                        d={pointsToPath(ent.points_mm, false)}
                        fill="none"
                        stroke={active ? '#fbbf24' : '#64748b'}
                        strokeWidth={active ? viewBox.width * 0.004 : viewBox.width * 0.002}
                        opacity={active ? 1 : 0.55}
                      />
                    );
                  })}
                  {/* Candidate overlays */}
                  {(session.extract.candidates ?? []).map((c) => {
                    const active = c.candidate_id === highlightId;
                    const selectedFlag = c.candidate_id === session.selectedCandidateId;
                    return (
                      <g key={c.candidate_id}>
                        <path
                          d={pointsToPath(c.outer.points_mm, true)}
                          fill={selectedFlag ? 'rgba(52,211,153,0.12)' : 'transparent'}
                          stroke={active ? '#34d399' : '#94a3b8'}
                          strokeWidth={viewBox.width * (active ? 0.005 : 0.0025)}
                          strokeDasharray={active ? undefined : `${viewBox.width * 0.01}`}
                        />
                        {c.cavities.map((cav, i) => (
                          <path
                            key={`${c.candidate_id}-cav-${i}`}
                            d={pointsToPath(cav.points_mm, true)}
                            fill="rgba(15,23,42,0.55)"
                            stroke={active ? '#38bdf8' : '#475569'}
                            strokeWidth={viewBox.width * 0.002}
                          />
                        ))}
                      </g>
                    );
                  })}
                </svg>
                <div className="pointer-events-none absolute bottom-2 start-2 rounded bg-black/60 px-2 py-1 text-[10px] text-slate-200">
                  mm overlay · source edges {session.extract.source_preview?.note ? '(tessellated curves possible)' : ''} · Y↑
                </div>
              </div>
              {unsupported.length > 0 && (
                <Alert>
                  <AlertDescription className="text-xs">
                    Unsupported / non-edge content reported: {unsupported.join(', ')}. Candidate-only
                    reconstruction is not a complete original DXF viewer.
                  </AlertDescription>
                </Alert>
              )}
            </div>

            {/* Explorer + inspection */}
            <div className="space-y-3">
              <div>
                <div className="mb-1 text-sm font-medium">Candidates</div>
                <div
                  className="max-h-48 space-y-1 overflow-auto rounded border border-slate-700 p-2"
                  data-testid="dxf-recognition-candidates"
                >
                  {(session.extract.candidates ?? []).map((c) => (
                    <button
                      key={c.candidate_id}
                      type="button"
                      data-testid={`dxf-recognition-candidate-${c.candidate_id}`}
                      aria-pressed={session.selectedCandidateId === c.candidate_id}
                      className={`w-full rounded px-2 py-1.5 text-start text-xs ${
                        session.selectedCandidateId === c.candidate_id
                          ? 'bg-emerald-900/40 ring-1 ring-emerald-500'
                          : 'hover:bg-slate-800'
                      }`}
                      onMouseEnter={() => setHoverCandidateId(c.candidate_id)}
                      onMouseLeave={() => setHoverCandidateId(null)}
                      onClick={() => {
                        setSession((s) => {
                          const next = selectCandidate(s, c.candidate_id);
                          setDatumDraft({ x: String(next.datum.x), y: String(next.datum.y) });
                          setDatumError(null);
                          return next;
                        });
                      }}
                    >
                      <div className="font-mono">{c.candidate_id}</div>
                      <div>
                        {c.derived_width_mm.toFixed(2)} × {c.derived_depth_mm.toFixed(2)} mm · net{' '}
                        {c.net_area_mm2.toFixed(1)} mm² · cavities {c.cavities.length}
                      </div>
                      <div className="text-slate-400">
                        handles {(c.outer.source_entity_handles ?? []).slice(0, 4).join(', ') || '—'}
                      </div>
                    </button>
                  ))}
                  {(session.extract.candidate_count ?? 0) === 0 && (
                    <div className="text-xs text-slate-400">No closed candidates (unresolved).</div>
                  )}
                </div>
              </div>

              <div data-testid="dxf-recognition-layers">
                <div className="mb-1 text-sm font-medium">Layers</div>
                <div className="flex max-h-28 flex-wrap gap-2 overflow-auto">
                  {Object.keys(session.visibleLayers).map((layer) => (
                    <label key={layer} className="flex items-center gap-1 text-xs">
                      <Checkbox
                        checked={session.visibleLayers[layer] !== false}
                        onCheckedChange={(v) =>
                          setSession((s) =>
                            setSessionLayers(s, { ...s.visibleLayers, [layer]: Boolean(v) }),
                          )
                        }
                      />
                      {layer}
                    </label>
                  ))}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="mt-2"
                  onClick={reextractScoped}
                  data-testid="dxf-recognition-reextract-layers"
                >
                  Re-extract visible layers
                </Button>
              </div>

              {selected && (
                <div
                  className="space-y-2 rounded border border-slate-700 p-3 text-xs"
                  data-testid="dxf-recognition-inspection"
                >
                  <div className="font-medium">Inspection — {selected.candidate_id}</div>
                  <div>
                    Outer {selected.outer.area_mm2.toFixed(2)} mm² · Net {selected.net_area_mm2.toFixed(2)}{' '}
                    mm² · Cavities {selected.cavities.length}
                  </div>
                  <div>
                    Units: {session.extract.unit_declaration} (×{session.extract.unit_to_mm_factor})
                  </div>
                  <div>
                    Provenance: {session.extract.provenance?.kind} — commercial qualification blocked
                  </div>
                  <div>
                    Chord tol: {String((session.extract.tolerances as { chord_dev_mm?: number } | undefined)?.chord_dev_mm ?? '—')}{' '}
                    mm (approximation, not fabrication)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label htmlFor="dxf2-datum-x">Datum X (mm)</Label>
                      <Input
                        id="dxf2-datum-x"
                        inputMode="decimal"
                        value={datumDraft.x}
                        data-testid="dxf-recognition-datum-x"
                        onChange={(e) => {
                          setDatumDraft((d) => ({ ...d, x: e.target.value }));
                          setDatumError(null);
                        }}
                        onBlur={() => {
                          applyDatumDraft();
                        }}
                      />
                    </div>
                    <div>
                      <Label htmlFor="dxf2-datum-y">Datum Y (mm)</Label>
                      <Input
                        id="dxf2-datum-y"
                        inputMode="decimal"
                        value={datumDraft.y}
                        data-testid="dxf-recognition-datum-y"
                        onChange={(e) => {
                          setDatumDraft((d) => ({ ...d, y: e.target.value }));
                          setDatumError(null);
                        }}
                        onBlur={() => {
                          applyDatumDraft();
                        }}
                      />
                    </div>
                  </div>
                  {datumError && (
                    <div className="text-xs text-red-400" role="alert" data-testid="dxf-recognition-datum-error">
                      {datumError} — confirmation and save are blocked until both coordinates are finite numbers.
                    </div>
                  )}
                  {session.extract.scope?.classification === 'layer_or_handle_scoped' && (
                    <Alert>
                      <AlertDescription className="text-xs">
                        Layer/handle-scoped extraction — may omit cavities or geometry from excluded
                        layers. Not a complete original supplier profile. Commercial qualification
                        remains blocked.
                      </AlertDescription>
                    </Alert>
                  )}
                  <div>
                    <Label>Profile role</Label>
                    <Select
                      value={String(session.profileRole)}
                      onValueChange={(v) => setSession((s) => setSessionRole(s, v as ProfileRole))}
                    >
                      <SelectTrigger data-testid="dxf-recognition-role">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ROLES.map((r) => (
                          <SelectItem key={r} value={r}>
                            {r}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>Orientation: {session.orientation} (unsupported transforms remain blocked)</div>
                  <div data-testid="dxf-recognition-preview-status">
                    Preview representation:{' '}
                    <Badge variant="outline">{representationLabel}</Badge>
                  </div>
                </div>
              )}

              {blocking.length > 0 && (
                <Alert variant="destructive">
                  <AlertDescription className="text-xs">
                    Blocking diagnostics (cannot confirm by click alone):{' '}
                    {blocking.map((b) => `${b.category}×${b.count}`).join(', ')}
                  </AlertDescription>
                </Alert>
              )}

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={!selected || busy || blocking.length > 0}
                  onClick={handleConfirm}
                  data-testid="dxf-recognition-confirm"
                >
                  Confirm selected geometry
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={session.phase !== 'confirmed' || stale || busy}
                  onClick={() => void handleSave()}
                  data-testid="dxf-recognition-save-workshop"
                >
                  Save workshop revision
                </Button>
              </div>
              {stale && (
                <div className="text-xs text-amber-400" data-testid="dxf-recognition-stale">
                  Previous confirmation invalidated — file/units/candidate/datum/role changed.
                </div>
              )}
              {session.phase === 'saved' && (
                <div className="text-xs text-emerald-400" data-testid="dxf-recognition-saved-revision">
                  Saved revision v{session.lastSaveRevision} · fingerprint {session.lastSaveFingerprint?.slice(0, 16)}…
                </div>
              )}
              <div className="text-[10px] text-slate-500" data-testid="dxf-recognition-authority">
                Manufacturing authority: unavailable · Source sha:{' '}
                {session.extract.source_sha256?.slice(0, 16)}…
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

/** Test helper: topology check used by confirmation path. */
export function inspectCandidateTopology(candidate: {
  outer: { points_mm: { x: number; y: number }[] };
  cavities: { points_mm: { x: number; y: number }[] }[];
  derived_width_mm: number;
  derived_depth_mm: number;
}) {
  return validateProfileContour(
    {
      units: 'mm',
      outer: candidate.outer.points_mm,
      cavities: candidate.cavities.map((c) => c.points_mm),
      datum: { x: 0, y: 0, description: 'inspect' },
      orientation: 'local_xy_extrude_z',
      revision: 'inspect',
      provenance: {
        kind: 'source_file_geometry',
        label: 'inspect',
      },
      representation: 'contour_derived',
    },
    { widthMm: candidate.derived_width_mm, depthMm: candidate.derived_depth_mm },
  );
}

export default DxfProfileRecognitionWorkspace;
