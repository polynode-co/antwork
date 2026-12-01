'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { useWorkspace } from '@/contexts/workspace-context';
import { apiResponseError, reportClientFailure } from '@/lib/client-failure';
import { getPlatformDisplayName } from '@/lib/platform-utils';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { RaisedButton } from '@/components/ui/raised-button';
import { SwappedText } from '@/components/ui/swapped-text';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface Option {
  id: string;
  platform: string;
  accountName: string;
  accountHandle: string;
  workspaceId: string | null;
  active: boolean;
}

/**
 * Which accounts the plan keeps active, chosen by the owner
 * (`/api/socials/active-accounts`, `choose-active-accounts.ts`).
 *
 * Above the plan's limit the newest accounts were paused; the only way to
 * change which was to disconnect one, losing its tokens. Here every account,
 * active or paused, is a checkbox, up to the limit. Owner-wide, like the limit.
 */
export function ChooseActiveDialog({
  open,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** After a saved choice: reload the account list and the plan summary. */
  onDone: () => Promise<void> | void;
}) {
  const t = useTranslations('socials.chooseActive');
  const { user } = useAuth();
  const { workspaces } = useWorkspace();
  const [options, setOptions] = useState<Option[] | null>(null);
  const [limit, setLimit] = useState<number | null>(null);
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !user) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/socials/active-accounts', {
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
          cache: 'no-store',
        });
        if (!res.ok) throw await apiResponseError(res, 'Could not load accounts to choose from');
        const body = (await res.json()) as { limit: number | null; accounts: Option[] };
        if (cancelled) return;
        setLimit(body.limit);
        setOptions(body.accounts);
        setKeep(new Set(body.accounts.filter((a) => a.active).map((a) => a.id)));
      } catch (error) {
        reportClientFailure(error, 'choose_active_dialog.load');
        if (!cancelled) setOptions([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, user]);

  const full = limit !== null && keep.size >= limit;
  const changed = options !== null && options.some((a) => a.active !== keep.has(a.id));
  const multiWorkspace = new Set((options ?? []).map((a) => a.workspaceId)).size > 1;
  const workspaceName = (id: string | null) => workspaces.find((w) => w.id === id)?.name;

  const toggle = (id: string) => {
    setKeep((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (limit === null || next.size < limit) next.add(id);
      return next;
    });
  };

  const save = async () => {
    if (!user || keep.size === 0) return;
    setSaving(true);
    try {
      const res = await fetch('/api/socials/active-accounts', {
        method: 'POST',
        headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ keep: [...keep] }),
      });
      if (!res.ok) throw await apiResponseError(res, 'Could not change which accounts are active');
      const result = (await res.json()) as { postsHeld: number; postsRestored: number };
      toast.success(t('saved'), {
        description:
          result.postsHeld > 0 || result.postsRestored > 0
            ? t('savedPosts', { held: result.postsHeld, restored: result.postsRestored })
            : undefined,
      });
      setOptions(null);
      onOpenChange(false);
      await onDone();
    } catch (error) {
      reportClientFailure(error, 'choose_active_dialog.save');
      toast.error(t('saveError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Read afresh on the next open: a choice elsewhere may have moved them.
        if (!next) setOptions(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('body', { limit: limit ?? 0 })}</DialogDescription>
        </DialogHeader>
        {options === null ? (
          <p className="font-sans text-[13px] text-ink-muted">{t('loading')}</p>
        ) : options.length === 0 ? (
          <p className="font-sans text-[13px] text-ink-muted">{t('empty')}</p>
        ) : (
          <div className="border-[1.5px] border-ink divide-y-[1.5px] divide-ink max-h-[360px] overflow-y-auto">
            {options.map((a) => {
              const brand = PLATFORM_BRAND[a.platform as keyof typeof PLATFORM_BRAND];
              const checked = keep.has(a.id);
              const disabled = !checked && full;
              const ws = multiWorkspace ? workspaceName(a.workspaceId) : undefined;
              return (
                <button
                  key={a.id}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  disabled={disabled || saving}
                  onClick={() => toggle(a.id)}
                  className={`w-full flex items-center gap-[11px] px-3 py-2.5 text-left ${checked ? 'bg-flame-tint' : 'bg-paper hover:bg-band'} disabled:opacity-50 disabled:hover:bg-paper`}
                >
                  <span
                    aria-hidden
                    className={`w-4 h-4 shrink-0 border-[1.5px] border-ink flex items-center justify-center font-sans text-[11px] leading-none ${checked ? 'bg-ink text-paper' : 'bg-paper'}`}
                  >
                    {checked ? '✓' : ''}
                  </span>
                  <span className="w-[26px] h-[26px] shrink-0 flex items-center justify-center bg-band border border-[#D8D3C9] rounded-[4px]">
                    {brand ? (
                      <Image src={brand.logo} alt="" width={14} height={14} className="object-contain w-[14px] h-[14px]" unoptimized />
                    ) : null}
                  </span>
                  <span className="flex flex-col min-w-0 flex-1">
                    <span className="font-sans text-[14px] font-semibold text-ink truncate">
                      {a.accountName || a.accountHandle || getPlatformDisplayName(a.platform)}
                    </span>
                    <span className="font-mono text-[11px] text-ink-muted truncate">
                      {getPlatformDisplayName(a.platform)}
                      {ws ? ` · ${ws}` : ''}
                    </span>
                  </span>
                  <span className="font-mono text-[11px] text-ink-muted shrink-0">
                    <SwappedText>{checked ? t('active') : t('paused')}</SwappedText>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <p className="font-sans text-[12px] text-ink-muted">
          <SwappedText>{t('hint', { chosen: keep.size, limit: limit ?? 0 })}</SwappedText>
        </p>
        <DialogFooter className="gap-2">
          <button
            type="button"
            className="font-sans text-[13px] text-ink-soft underline underline-offset-2 hover:text-ink"
            disabled={saving}
            onClick={() => {
              setOptions(null);
              onOpenChange(false);
            }}
          >
            {t('cancel')}
          </button>
          <RaisedButton
            variant="primary"
            className="px-4 py-2.5 text-[14px] font-semibold"
            disabled={!changed || keep.size === 0 || saving}
            onClick={save}
          >
            {saving ? t('saving') : t('save')}
          </RaisedButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
