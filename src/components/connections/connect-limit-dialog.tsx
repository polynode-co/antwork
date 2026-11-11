'use client';

import { useTranslations } from 'next-intl';
import { RaisedButton } from '@/components/ui/raised-button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/**
 * Connect at the plan's account limit (#2698, Iker 2026-11-11): said before the
 * platform's sign-in, with the two ways on. Upgrade opens `/billing` on the next
 * plan (its one-click checkout, #2669); choosing which accounts stay active
 * (#2636) frees a slot, because a paused account does not count against the
 * limit. It replaced a jump straight to `/billing`, which offered no swap.
 */
export function ConnectLimitDialog({
  open,
  onOpenChange,
  plan,
  used,
  limit,
  upgradePlan,
  onUpgrade,
  onChoose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: string;
  used: number;
  limit: number;
  upgradePlan: string;
  onUpgrade: () => void;
  onChoose: () => void;
}) {
  const t = useTranslations('socials.connectLimit');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('body', { plan, used, limit })}</DialogDescription>
        </DialogHeader>
        <p className="font-sans text-[13px] leading-[1.45] text-ink-soft">{t('swapHint')}</p>
        <DialogFooter className="gap-2 sm:justify-between">
          <button
            type="button"
            onClick={onChoose}
            className="border border-ink bg-white px-4 py-2.5 font-sans text-[14px] font-semibold text-ink hover:bg-band"
          >
            {t('choose')}
          </button>
          <RaisedButton variant="primary" className="px-4 py-2.5 text-[14px] font-semibold" onClick={onUpgrade}>
            {t('upgrade', { plan: upgradePlan })}
          </RaisedButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
