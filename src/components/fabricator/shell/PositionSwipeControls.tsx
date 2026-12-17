/**
 * Previous / next + swipe gesture for project positions.
 * Always invokes onNavigate — callers must route through saveThenNavigate.
 */

import { ChevronLeft, ChevronRight } from 'lucide-react';
import React, { useCallback, useRef } from 'react';
import { cn } from '@/lib/utils';

export interface PositionSwipeControlsProps {
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  /** Optional label between arrows (e.g. "2 / 10"). */
  label?: string;
  className?: string;
  disabled?: boolean;
}

const SWIPE_THRESHOLD_PX = 48;

export const PositionSwipeControls: React.FC<PositionSwipeControlsProps> = ({
  canPrev,
  canNext,
  onPrev,
  onNext,
  label,
  className,
  disabled = false,
}) => {
  const touchStartX = useRef<number | null>(null);

  const onTouchStart = useCallback((event: React.TouchEvent) => {
    touchStartX.current = event.changedTouches[0]?.clientX ?? null;
  }, []);

  const onTouchEnd = useCallback((event: React.TouchEvent) => {
    if (disabled || touchStartX.current == null) return;
    const endX = event.changedTouches[0]?.clientX;
    if (endX == null) return;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < SWIPE_THRESHOLD_PX) return;
    if (delta < 0 && canNext) onNext();
    if (delta > 0 && canPrev) onPrev();
  }, [canNext, canPrev, disabled, onNext, onPrev]);

  return (
    <div
      className={cn('inline-flex items-center gap-1 select-none', className)}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      data-testid="position-swipe-controls"
    >
      <button
        type="button"
        aria-label="Previous position"
        disabled={disabled || !canPrev}
        onClick={onPrev}
        className="h-7 w-7 inline-flex items-center justify-center rounded border border-border text-foreground hover:bg-card disabled:opacity-40"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      {label ? (
        <span className="px-1 font-mono text-[10px] text-muted-foreground min-w-[3rem] text-center" dir="ltr">
          {label}
        </span>
      ) : null}
      <button
        type="button"
        aria-label="Next position"
        disabled={disabled || !canNext}
        onClick={onNext}
        className="h-7 w-7 inline-flex items-center justify-center rounded border border-border text-foreground hover:bg-card disabled:opacity-40"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
};
