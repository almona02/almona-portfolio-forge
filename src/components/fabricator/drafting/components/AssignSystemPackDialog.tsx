/**
 * AssignSystemPackDialog - Pick a system pack for the selected frame (context menu).
 * Uses the engineering catalog (built-ins + owner-saved packs), same as the drafting sidebar.
 */

import { useEngineeringSystemPacks } from '@/hooks/fabricator/useEngineeringSystemPacks';
import { Button } from '@/shared/ui/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/ui/dialog';
import { ScrollArea } from '@/shared/ui/ui/scroll-area';
import type { SystemPack } from '@/types/fabricator';
import React, { useCallback } from 'react';

export interface AssignSystemPackDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (systemPackId: string) => void;
  /** Optional override — defaults to useEngineeringSystemPacks(). */
  packs?: SystemPack[];
}

export const AssignSystemPackDialog: React.FC<AssignSystemPackDialogProps> = ({
  open,
  onOpenChange,
  onSelect,
  packs: packsProp,
}) => {
  const engineeringPacks = useEngineeringSystemPacks();
  const packs = packsProp ?? engineeringPacks;

  const handlePick = useCallback(
    (id: string) => {
      onSelect(id);
      onOpenChange(false);
    },
    [onSelect, onOpenChange]
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-background border-border text-foreground sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-warning">Assign System Pack</DialogTitle>
        </DialogHeader>
        <ScrollArea className="max-h-[60vh] pr-2">
          <ul className="space-y-1" role="listbox">
            {packs.map((pack) => (
              <li key={pack.meta.id}>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full justify-start text-left text-foreground hover:bg-card hover:text-warning"
                  onClick={() => handlePick(pack.meta.id)}
                >
                  {pack.meta.name}
                </Button>
              </li>
            ))}
          </ul>
        </ScrollArea>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="border-border text-foreground"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
