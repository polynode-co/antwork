'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/components/auth/auth-context';
import { useWorkspace } from '@/contexts/workspace-context';
import { reportHandledError } from '@/lib/error-reporting';
import { trackEvent } from '@/lib/analytics';
import { EVENTS } from '@/lib/events';
import { getPlatformDisplayName } from '@/lib/platform-utils';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { RaisedButton } from '@/components/ui/raised-button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { fetchOwnedAccounts } from '@/lib/socials/workspace-accounts-client';

interface OwnedAccount {
  id: string;
  platform: string;
  accountName?: string;
  accountHandle?: string;
  workspaceId?: string;
}

/**
 * What an OAuth connect past the allowance lands on, instead of Stripe.
 *
 * The callback used to redirect straight from the platform's sign-in to a card
 * form, which read like an error and offered no other way on. So this says
 * what happened and offers the three real answers: pay for it, swap it for an
 * account they already have, or decide later (the parked account waits in the
 * pending rows for 48h).
 *
 * The account is already parked `pending_payment` by `provisionPaidAccount`.
 * "Add" and "swap" both finish through `resume-checkout`, which opens Checkout,
 * or activates the account when the allowance has room — which a swap creates.
 */
export function PaywallDialog({
  open,
  onOpenChange,
  pending,
  waiting,
  platform,
  allowance,
  price,
  onAdd,
  onSwap,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The parked account, once the page's pending list has loaded it. */
  pending: OwnedAccount | null;
  /**
   * Every parked account. A batch connect (several Facebook Pages, a LinkedIn
   * profile plus its company page) can park more than one, and "add" pays for
   * all of them through `resume-checkout`, so the copy has to say how many.
   */
  waiting: number;
  /** From the callback's `?platform=`, so the copy is right before that load. */
  platform: string;
  allowance: number;
  price: number;
  onAdd: () => Promise<void>;
  /** Disconnects `replaceId`, then activates the parked account in its slot. */
  onSwap: (replaceId: string) => Promise<void>;
}) {
  const t = useTranslations('socials.paywall');
  const { user } = useAuth();
  const { workspaces } = useWorkspace();

  const [step, setStep] = useState<'choose' | 'swap'>('choose');
  const [owned, setOwned] = useState<OwnedAccount[] | null>(null);
  const [replaceId, setReplaceId] = useState<string | null>(null);
  const [busy, setBusy] = useState<'add' | 'swap' | null>(null);

  const platformName = getPlatformDisplayName(pending?.platform ?? platform);
  const account = pending?.accountName
    ? t('accountOn', { name: pending.accountName, platform: platformName })
    : platformName;

  useEffect(() => {
    if (!open) {
      setStep('choose');
      setReplaceId(null);
      setBusy(null);
    }
  }, [open]);

  // Owner-wide, not this workspace: the allowance is per user, and a user's
  // other accounts can be in other workspaces. Read
  // through the server, without credentials; a handful of documents, read once
  // when the dialog opens.
  useEffect(() => {
    if (!open || !user?.uid) return;
    let cancelled = false;
    fetchOwnedAccounts(user)
      .then((accounts) => {
        if (cancelled) return;
        setOwned(accounts.filter((a) => a.isActive === true) as unknown as OwnedAccount[]);
      })
      .catch((error) => {
        reportHandledError(error, 'paywall_dialog.load_accounts');
        if (!cancelled) setOwned([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, user]);

  const workspaceName = (id?: string) => workspaces.find((w) => w.id === id)?.name;

  const choose = (action: 'add' | 'swap' | 'later') =>
    trackEvent(EVENTS.ACCOUNT_PAYWALL_CHOICE, { action, platform: pending?.platform ?? platform });

  const add = async () => {
    choose('add');
    setBusy('add');
    try {
      await onAdd();
    } finally {
      setBusy(null);
    }
  };

  const swap = async () => {
    if (!replaceId) return;
    choose('swap');
    setBusy('swap');
    try {
      await onSwap(replaceId);
    } finally {
      setBusy(null);
    }
  };

  const later = () => {
    choose('later');
    onOpenChange(false);
  };

  // One swap frees one slot, so it only resolves a single parked account.
  const many = waiting > 1;
  const canSwap = !many && owned !== null && owned.length > 0;

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : later())}>
      <DialogContent className="max-w-md">
        {step === 'choose' ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('title', { allowance })}</DialogTitle>
              <DialogDescription>
                {many
                  ? t('bodyMany', { allowance, count: waiting, price })
                  : t('body', { allowance, account, price })}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
              <RaisedButton
                variant="primary"
                className="w-full justify-center px-4 py-2.5 text-[14px] font-semibold"
                disabled={busy !== null}
                onClick={add}
              >
                {busy === 'add'
                  ? t('opening')
                  : many
                    ? t('addMany', { count: waiting, price })
                    : t('add', { price })}
              </RaisedButton>
              {canSwap && (
                <RaisedButton
                  className="w-full justify-center px-4 py-2.5 text-[14px] font-semibold"
                  disabled={busy !== null}
                  onClick={() => setStep('swap')}
                >
                  {t('swap')}
                </RaisedButton>
              )}
              <button
                type="button"
                className="font-sans text-[13px] text-ink-soft underline underline-offset-2 hover:text-ink py-1"
                disabled={busy !== null}
                onClick={later}
              >
                {t('later')}
              </button>
              <p className="font-sans text-[12px] text-ink-muted text-center">
                {many ? t('laterHintMany') : t('laterHint', { account })}
              </p>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('swapTitle', { account })}</DialogTitle>
              <DialogDescription>{t('swapHint')}</DialogDescription>
            </DialogHeader>
            <div role="radiogroup" className="border-[1.5px] border-ink divide-y-[1.5px] divide-ink">
              {(owned ?? []).map((a) => {
                const brand = PLATFORM_BRAND[a.platform as keyof typeof PLATFORM_BRAND];
                const other = a.workspaceId !== pending?.workspaceId ? workspaceName(a.workspaceId) : undefined;
                const selected = replaceId === a.id;
                return (
                  <button
                    key={a.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setReplaceId(a.id)}
                    className={`w-full flex items-center gap-[11px] px-3 py-2.5 text-left ${selected ? 'bg-flame-tint' : 'bg-paper hover:bg-band'}`}
                  >
                    <span className="w-[26px] h-[26px] shrink-0 flex items-center justify-center bg-band border border-[#D8D3C9] rounded-[4px]">
                      {brand ? (
                        <Image src={brand.logo} alt="" width={14} height={14} className="object-contain w-[14px] h-[14px]" unoptimized />
                      ) : null}
                    </span>
                    <span className="flex flex-col min-w-0">
                      <span className="font-sans text-[14px] font-semibold text-ink truncate">
                        {a.accountName || getPlatformDisplayName(a.platform)}
                      </span>
                      <span className="font-mono text-[11px] text-ink-muted truncate">
                        {getPlatformDisplayName(a.platform)}
                        {other ? ` · ${t('inWorkspace', { workspace: other })}` : ''}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <DialogFooter className="gap-2">
              <button
                type="button"
                className="font-sans text-[13px] text-ink-soft underline underline-offset-2 hover:text-ink"
                disabled={busy !== null}
                onClick={() => setStep('choose')}
              >
                {t('back')}
              </button>
              <RaisedButton
                variant="primary"
                className="px-4 py-2.5 text-[14px] font-semibold"
                disabled={!replaceId || busy !== null}
                onClick={swap}
              >
                {busy === 'swap'
                  ? t('swapping')
                  : t('swapConfirm', {
                      name:
                        owned?.find((a) => a.id === replaceId)?.accountName ??
                        t('swapConfirmFallback'),
                    })}
              </RaisedButton>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
