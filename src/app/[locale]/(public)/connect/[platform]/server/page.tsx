'use client';

import { useState, type FormEvent } from 'react';
import Image from 'next/image';
import { useParams, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RaisedButton } from '@/components/ui/raised-button';
import { reportClientFailure } from '@/lib/client-failure';

const KNOWN_ERRORS = new Set([
  'invalid_request',
  'state_expired',
  'invalid_instance',
  'instance_not_allowed',
  'not_mastodon',
  'registration_refused',
  'rate_limited',
  'connection_failed',
]);

/**
 * The Mastodon server form: which server the account lives on.
 *
 * Reached from `/api/socials/mastodon/connect`, which authenticated the user
 * and put the signed connect `state` in this URL (and, on a reconnect, the
 * account's server as `instance`). The form carries the state back with the
 * server name to `/api/socials/mastodon/authorize`, which answers with that
 * server's own consent screen. The form itself grants nothing, and no
 * password is ever typed here: the login is the server's.
 */
export default function PlatformServerPage() {
  const t = useTranslations('connectHandoff.mastodon');
  const tHandoff = useTranslations('connectHandoff');
  const { platform } = useParams<{ platform: string }>();
  const search = useSearchParams();
  const state = search.get('state');
  const [instance, setInstance] = useState(search.get('instance') ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (platform !== 'mastodon' || !state) {
    return (
      <main className="min-h-[70vh] flex items-center justify-center px-4">
        <p className="font-sans text-[15px] text-ink">{tHandoff('unknown')}</p>
      </main>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/socials/mastodon/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state, instance }),
      });
      const data = (await res
        .json()
        // error-reporting: log-only — a non-JSON answer reads as a failed connect below
        .catch(() => ({}))) as { ok?: boolean; code?: string; redirectTo?: string };
      if (data.ok && data.redirectTo) {
        window.location.assign(data.redirectTo);
        return;
      }
      setError(data.code && KNOWN_ERRORS.has(data.code) ? data.code : 'connection_failed');
    } catch (err) {
      reportClientFailure(err, 'connect.mastodon.instance');
      setError('connection_failed');
    }
    setSubmitting(false);
  };

  return (
    <main className="min-h-[80vh] flex items-center justify-center px-4 py-10">
      <form onSubmit={submit} className="w-full max-w-md flex flex-col gap-5" noValidate>
        <div className="flex items-center gap-3">
          <Image src="/mastodon-logo.svg" alt="" width={30} height={32} />
          <h1 className="font-sans text-[22px] font-semibold leading-tight text-ink">{t('title')}</h1>
        </div>
        <p className="font-sans text-[15px] leading-[1.5] text-ink-soft">{t('intro')}</p>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="mastodon-instance" className="font-sans text-[13px] font-medium text-ink-soft">
            {t('instanceLabel')}
          </Label>
          <Input
            id="mastodon-instance"
            name="instance"
            inputMode="url"
            autoComplete="url"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={t('instancePlaceholder')}
            value={instance}
            onChange={(e) => setInstance(e.target.value)}
            required
          />
          <p className="font-sans text-[12px] leading-[1.5] text-ink-muted">{t('instanceHint')}</p>
        </div>

        {error && (
          <p role="alert" className="font-sans text-[14px] leading-[1.5] text-red-700">
            {t(`errors.${error}`)}
          </p>
        )}

        <RaisedButton
          type="submit"
          variant="primary"
          disabled={submitting || !instance.trim()}
          className="w-full justify-center px-4 py-3 text-[15px] font-semibold"
        >
          {submitting ? t('submitting') : t('submit')}
        </RaisedButton>
        <p className="font-sans text-[12px] leading-[1.5] text-ink-muted">{t('storedNote')}</p>
      </form>
    </main>
  );
}
