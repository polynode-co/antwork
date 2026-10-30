'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { PostingSettings, PostingSlot } from '@/lib/posts/posting-settings';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  accountId: string;
  accountName: string;
}

const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const FIELD = 'w-full rounded-[3px] border border-rule bg-paper px-2.5 py-1.5 font-sans text-[13px] text-ink focus:outline-none focus:ring-1 focus:ring-ink-soft';

/**
 * An account's own posting rules, from the Connections list: a daily maximum
 * under the platform's, a minimum gap, and the weekly slots "Add to queue"
 * fills (`posting-settings.ts`). Read and written through
 * /api/socials/[accountId]/posting, the same `updateAccountPosting` MCP and
 * the API use.
 */
export function PostingScheduleDialog({ open, onOpenChange, workspaceId, accountId, accountName }: Props) {
  const t = useTranslations('socials.postingSchedule');
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [maxPerDay, setMaxPerDay] = useState('');
  const [minGap, setMinGap] = useState('');
  const [timezone, setTimezone] = useState('');
  const [workspaceTimezone, setWorkspaceTimezone] = useState<string | null>(null);
  const [slots, setSlots] = useState<PostingSlot[]>([]);

  useEffect(() => {
    if (!open || !user) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch(`/api/socials/${accountId}/posting?workspaceId=${encodeURIComponent(workspaceId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const body = (await res.json()) as { posting?: PostingSettings | null; workspaceTimezone?: string | null };
        if (cancelled) return;
        const p = body.posting ?? {};
        setMaxPerDay(p.maxPostsPerDay ? String(p.maxPostsPerDay) : '');
        setMinGap(p.minGapMinutes ? String(p.minGapMinutes) : '');
        setTimezone(p.timezone ?? '');
        setWorkspaceTimezone(body.workspaceTimezone ?? null);
        setSlots(p.slots ?? []);
      } catch {
        // error-reporting: log-only — the dialog opens empty and says so; saving still works.
        if (!cancelled) toast.error(t('loadError'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, user, accountId, workspaceId, t]);

  const save = async () => {
    if (!user) return;
    setSaving(true);
    try {
      const token = await user.getIdToken();
      const posting = {
        maxPostsPerDay: maxPerDay.trim() ? Number(maxPerDay) : null,
        minGapMinutes: minGap.trim() ? Number(minGap) : null,
        timezone: timezone.trim() || null,
        slots: slots.length ? slots : null,
      };
      const res = await fetch(`/api/socials/${accountId}/posting`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, posting }),
      });
      const body = (await res
        .json()
        // error-reporting: log-only — a non-JSON answer falls back to the generic save error below.
        .catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        toast.error(body.message || t('saveError'));
        return;
      }
      toast.success(t('saved'));
      onOpenChange(false);
    } catch {
      // error-reporting: log-only — a network failure on save, told to the user who can retry.
      toast.error(t('saveError'));
    } finally {
      setSaving(false);
    }
  };

  const setSlot = (i: number, patch: Partial<PostingSlot>) =>
    setSlots((prev) => prev.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-w-md">
        <DialogTitle className="font-ibm-plex text-[19px] font-bold leading-tight text-ink">
          {t('title', { account: accountName })}
        </DialogTitle>
        <DialogDescription className="font-sans text-[13px] text-ink-soft">{t('description')}</DialogDescription>

        {loading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-ink-soft" />
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 font-sans text-[12px] text-ink-soft">
                {t('maxPerDay')}
                <input
                  className={FIELD}
                  type="number"
                  min={1}
                  inputMode="numeric"
                  placeholder={t('noLimit')}
                  value={maxPerDay}
                  onChange={(e) => setMaxPerDay(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 font-sans text-[12px] text-ink-soft">
                {t('minGap')}
                <input
                  className={FIELD}
                  type="number"
                  min={1}
                  max={1440}
                  inputMode="numeric"
                  placeholder={t('noLimit')}
                  value={minGap}
                  onChange={(e) => setMinGap(e.target.value)}
                />
              </label>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-sans text-[12px] font-medium text-ink">{t('slots')}</span>
                <button
                  type="button"
                  className="flex items-center gap-1 font-sans text-[12px] text-ink-soft hover:text-ink"
                  onClick={() => setSlots((prev) => [...prev, { day: 1, time: '09:00' }])}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t('addSlot')}
                </button>
              </div>
              {slots.length === 0 && <p className="font-sans text-[12px] text-ink-soft">{t('noSlots')}</p>}
              {slots.map((slot, i) => (
                <div key={i} className="flex items-center gap-2">
                  <select
                    className={FIELD}
                    aria-label={t('day')}
                    value={slot.day}
                    onChange={(e) => setSlot(i, { day: Number(e.target.value) })}
                  >
                    {DAYS.map((d) => (
                      <option key={d} value={d}>
                        {t(`days.${d}`)}
                      </option>
                    ))}
                  </select>
                  <input
                    className={FIELD}
                    type="time"
                    aria-label={t('time')}
                    value={slot.time}
                    onChange={(e) => setSlot(i, { time: e.target.value })}
                  />
                  <button
                    type="button"
                    aria-label={t('removeSlot')}
                    className="shrink-0 rounded-[3px] p-1 text-ink-soft hover:bg-band"
                    onClick={() => setSlots((prev) => prev.filter((_, j) => j !== i))}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
              <label className="flex flex-col gap-1 font-sans text-[12px] text-ink-soft">
                {t('timezone')}
                <input
                  className={FIELD}
                  placeholder={workspaceTimezone ?? 'UTC'}
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                className="rounded-[3px] px-3 py-1.5 font-sans text-[13px] text-ink-soft hover:bg-band"
                onClick={() => onOpenChange(false)}
                disabled={saving}
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                className="flex items-center gap-1.5 rounded-[3px] bg-ink px-3 py-1.5 font-sans text-[13px] text-paper disabled:opacity-60"
                onClick={save}
                disabled={saving}
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {t('save')}
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
