/**
 * PoseQuickEditModal — Inline metadata editing for a single pose.
 *
 * Allows rapid editing of position metadata (flat, floor, zone, remarks)
 * plus core properties (status, quantity, color, system pack) without
 * leaving the current view.
 *
 * @since Phase 3 — UX Enhancements (2026-02-08)
 */

import { SYSTEM_PACKS } from '@/data/systemPacks';
import { useUpsertPose, windowUnitFromSaveReceipt } from '@/hooks/useFabricatorQueries';
import { Button } from '@/shared/ui/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/shared/ui/ui/dialog';
import { Input } from '@/shared/ui/ui/input';
import { Label } from '@/shared/ui/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/shared/ui/ui/select';
import type { WindowUnit } from '@/types/fabricator';
import { Loader2, Save } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

interface PoseQuickEditModalProps {
  pose: WindowUnit | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Called after a successful save with the acknowledged revision + write payload
   * merged into a WindowUnit. Parents must prefer this over the pre-save form copy.
   */
  onSaved?: (updated: WindowUnit) => void;
}

function readFormSnapshot(args: {
  status: string;
  quantity: number;
  color: string;
  systemPackId: string;
  flatNumber: string;
  floor: string;
  buildingBlock: string;
  roomOrZone: string;
  elevation: string;
  remarks: string;
}) {
  return args;
}

export const PoseQuickEditModal: React.FC<PoseQuickEditModalProps> = ({
  pose,
  open,
  onOpenChange,
  onSaved,
}) => {
  const upsertPose = useUpsertPose();
  const skipNextPoseSyncRef = useRef(false);
  const liveFormRef = useRef(readFormSnapshot({
    status: pose?.status ?? 'design',
    quantity: pose?.quantity ?? 1,
    color: pose?.color ?? '',
    systemPackId: pose?.systemPackId ?? '',
    flatNumber: '',
    floor: '',
    buildingBlock: '',
    roomOrZone: '',
    elevation: '',
    remarks: '',
  }));

  // ─── Local form state ──────────────────────────────────────────
  const [status, setStatus] = useState(pose?.status ?? 'design');
  const [quantity, setQuantity] = useState(pose?.quantity ?? 1);
  const [color, setColor] = useState(pose?.color ?? '');
  const [systemPackId, setSystemPackId] = useState(pose?.systemPackId ?? '');

  // Position metadata
  const [flatNumber, setFlatNumber] = useState('');
  const [floor, setFloor] = useState('');
  const [buildingBlock, setBuildingBlock] = useState('');
  const [roomOrZone, setRoomOrZone] = useState('');
  const [elevation, setElevation] = useState('');
  const [remarks, setRemarks] = useState('');

  useEffect(() => {
    liveFormRef.current = readFormSnapshot({
      status, quantity, color, systemPackId, flatNumber, floor, buildingBlock, roomOrZone, elevation, remarks,
    });
  }, [status, quantity, color, systemPackId, flatNumber, floor, buildingBlock, roomOrZone, elevation, remarks]);

  // Sync form state when pose changes (skip once after an in-flight edit survives save).
  useEffect(() => {
    if (!pose) return;
    if (skipNextPoseSyncRef.current) {
      skipNextPoseSyncRef.current = false;
      return;
    }
    setStatus(pose.status ?? 'design');
    setQuantity(pose.quantity ?? 1);
    setColor(pose.color ?? '');
    setSystemPackId(pose.systemPackId ?? '');
    const meta = pose.positionMeta ?? {};
    setFlatNumber(meta.flatNumber ?? '');
    setFloor(meta.floor ?? '');
    setBuildingBlock(meta.buildingBlock ?? '');
    setRoomOrZone(meta.roomOrZone ?? '');
    setElevation(meta.elevation ?? '');
    setRemarks(meta.remarks ?? '');
  }, [pose]);

  const handleSave = useCallback(async () => {
    if (!pose) return;

    const submittedForm = { ...liveFormRef.current };

    const updated: WindowUnit = {
      ...pose,
      status: submittedForm.status as WindowUnit['status'],
      quantity: submittedForm.quantity,
      color: submittedForm.color,
      systemPackId: submittedForm.systemPackId || pose.systemPackId,
      positionMeta: {
        ...pose.positionMeta,
        flatNumber: submittedForm.flatNumber || undefined,
        floor: submittedForm.floor || undefined,
        buildingBlock: submittedForm.buildingBlock || undefined,
        roomOrZone: submittedForm.roomOrZone || undefined,
        elevation: submittedForm.elevation || undefined,
        remarks: submittedForm.remarks || undefined,
      },
      updatedAt: new Date(),
    };

    const revision = pose.revision;
    if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 1) {
      toast.error('Cannot save: position revision is unavailable.');
      return;
    }
    try {
      const receipt = await upsertPose.mutateAsync({
        mode: 'update',
        expected: { positionId: pose.id, projectId: pose.projectId ?? null, revision },
        windowUnit: updated,
      });
      const acknowledged = windowUnitFromSaveReceipt(updated, receipt);
      toast.success(`Pose ${pose.posNumber} updated`);
      const live = liveFormRef.current;
      const formChangedDuringSave =
        live.status !== submittedForm.status
        || live.quantity !== submittedForm.quantity
        || live.color !== submittedForm.color
        || live.systemPackId !== submittedForm.systemPackId
        || live.flatNumber !== submittedForm.flatNumber
        || live.floor !== submittedForm.floor
        || live.buildingBlock !== submittedForm.buildingBlock
        || live.roomOrZone !== submittedForm.roomOrZone
        || live.elevation !== submittedForm.elevation
        || live.remarks !== submittedForm.remarks;
      if (formChangedDuringSave) {
        // Parent advances revision/content baseline; keep local edits intact.
        skipNextPoseSyncRef.current = true;
        onSaved?.(acknowledged);
      } else {
        onSaved?.(acknowledged);
        onOpenChange(false);
      }
    } catch (err) {
      toast.error(`Failed to save: ${err as string}`);
    }
  }, [pose, upsertPose, onSaved, onOpenChange]);

  if (!pose) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-background border-amber-600/30">
        <DialogHeader>
          <DialogTitle className="text-warning">
            Quick Edit: {pose.posNumber}
          </DialogTitle>
          <DialogDescription className="text-warning/70">
            {pose.orderNumber} &mdash; {pose.overallWidth} x {pose.overallHeight} mm
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-2">
          {/* Core properties */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs text-warning">Status</Label>
              <Select value={status} onValueChange={(value) => setStatus(value as WindowUnit['status'])}>
                <SelectTrigger className="bg-background border-amber-600/30 text-warning h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-background border-amber-600/30 text-warning">
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="design">Design</SelectItem>
                  <SelectItem value="production">Production</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-warning">Quantity</Label>
              <Input
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
                className="bg-background border-amber-600/30 text-warning h-8 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs text-warning">Color / Material</Label>
              <Input
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder="e.g. RAL 9016"
                className="bg-background border-amber-600/30 text-warning h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-warning">System Pack</Label>
              <Select value={systemPackId} onValueChange={setSystemPackId}>
                <SelectTrigger className="bg-background border-amber-600/30 text-warning h-8 text-xs">
                  <SelectValue placeholder="Select" />
                </SelectTrigger>
                <SelectContent className="bg-background border-amber-600/30 text-warning max-h-48">
                  {SYSTEM_PACKS.map((pack) => (
                    <SelectItem key={pack.meta.id} value={pack.meta.id}>
                      {pack.meta.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Divider */}
          <div className="border-t border-amber-600/20 pt-3">
            <span className="text-[10px] text-warning/70 uppercase tracking-wider">Position Metadata</span>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[10px] text-warning/70">Flat #</Label>
              <Input
                value={flatNumber}
                onChange={(e) => setFlatNumber(e.target.value)}
                className="bg-background border-amber-600/30 text-warning h-7 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10px] text-warning/70">Floor</Label>
              <Input
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
                className="bg-background border-amber-600/30 text-warning h-7 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10px] text-warning/70">Building Block</Label>
              <Input
                value={buildingBlock}
                onChange={(e) => setBuildingBlock(e.target.value)}
                className="bg-background border-amber-600/30 text-warning h-7 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[10px] text-warning/70">Room / Zone</Label>
              <Input
                value={roomOrZone}
                onChange={(e) => setRoomOrZone(e.target.value)}
                className="bg-background border-amber-600/30 text-warning h-7 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10px] text-warning/70">Elevation</Label>
              <Input
                value={elevation}
                onChange={(e) => setElevation(e.target.value)}
                className="bg-background border-amber-600/30 text-warning h-7 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-[10px] text-warning/70">Remarks</Label>
            <Input
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Special notes for this position..."
              className="bg-background border-amber-600/30 text-warning h-7 text-xs"
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="border-amber-600/30 text-warning hover:bg-amber-900/20"
          >
            Cancel
          </Button>
          <Button
            onClick={() => void handleSave()}
            disabled={upsertPose.isPending}
            className="bg-amber-500 hover:bg-amber-600 text-black"
          >
            {upsertPose.isPending ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Save className="h-4 w-4 mr-2" />
            )}
            Save Changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default PoseQuickEditModal;
