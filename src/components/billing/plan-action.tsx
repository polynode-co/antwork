'use client';

import { flatButtonClass } from '@/components/ui/flat-button';
import { cn } from '@/lib/utils';

/**
 * What one plan's button does here: `current` is the inert "Your current
 * plan", `primary` the one flame action (the plan a link or a limit pointed
 * at), `neutral` everything else. `sub` is the mono line under it.
 */
export interface PlanAction {
  label: string;
  sub?: string | null;
  tone: 'primary' | 'neutral' | 'current';
  onClick?: () => void;
  disabled?: boolean;
  /** What the click does: a checkout, a trial (switch), a plan switch to confirm, the move to Free. */
  kind: 'checkout' | 'trial' | 'switch' | 'free' | 'current' | 'resume' | 'scroll';
  /**
   * A second, quieter way to the same plan, as a link under the button. Inside
   * a trial another plan's button pays for it, and this moves the trial there
   * for free instead (same end date).
   */
  alt?: { label: string; onClick: () => void; disabled?: boolean };
}

export function PlanActionButton({ action, className }: { action: PlanAction; className?: string }) {
  if (action.tone === 'current' || !action.onClick) {
    // A status, not a button: plain text that wraps ("Your plan from Nov 18"
    // does not fit a narrow column on one line).
    return (
      <span
        className={cn(
          'flex min-h-8 items-center justify-center rounded-[6px] border border-dashed border-rule px-2 py-1.5 text-center font-sans text-[12px] font-medium leading-[1.3] text-ink-muted',
          className,
        )}
      >
        {action.label}
      </span>
    );
  }
  const button = (
    <button
      type="button"
      onClick={action.onClick}
      disabled={action.disabled}
      className={flatButtonClass(action.tone === 'primary' ? 'primary' : 'neutral', 'sm', className)}
    >
      {action.label}
    </button>
  );
  if (!action.alt) return button;
  return (
    <span className="flex shrink-0 flex-col items-stretch gap-1">
      {button}
      <button
        type="button"
        onClick={action.alt.onClick}
        disabled={action.alt.disabled}
        className="font-sans text-[11.5px] leading-[1.3] text-ink-muted underline underline-offset-2 hover:text-ink disabled:opacity-50"
      >
        {action.alt.label}
      </button>
    </span>
  );
}
