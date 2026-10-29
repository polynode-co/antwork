'use client';

import { useState, type FormEvent } from 'react';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RaisedButton } from '@/components/ui/raised-button';
import { reportClientFailure } from '@/lib/client-failure';

const KNOWN_ERRORS = new Set([
  'invalid_request',
  'state_expired',
  'invalid_channel',
  'invite_link',
  'channel_title',
  'not_found',
  'not_channel',
  'bot_not_admin',
  'missing_post_right',
  'rate_limited',
  'connection_failed',
]);

/**
 * The Telegram channel form, at `/connect/telegram/sign-in`.
 *
 * Reached from `/api/socials/telegram/connect`, which authenticated the user
 * and put the signed connect `state` (and the bot's @username, `bot`) in this
 * URL. The user adds Antwork's bot to their channel as an administrator, then
 * names the channel here; `/api/socials/telegram/callback` verifies the state
 * and asks Telegram whether the bot can post there.
 */
export function TelegramChannelForm() {
  const t = useTranslations('connectHandoff.telegram');
  const tHandoff = useTranslations('connectHandoff');
  const search = useSearchParams();
  const state = search.get('state');
  const botParam = search.get('bot');
  const bot = botParam && /^[a-z0-9_]{5,32}$/i.test(botParam) ? `@${botParam}` : null;
  const [channel, setChannel] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!state) {
    return (
      <main className="min-h-[70vh] flex items-center justify-center px-4">
        <p className="font-sans text-[15px] text-ink">{tHandoff('unknown')}</p>
      </main>
    );
  }

  const botName = bot ?? t('botFallback');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/socials/telegram/callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state, channel }),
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
      reportClientFailure(err, 'connect.telegram.channel');
      setError('connection_failed');
    }
    setSubmitting(false);
  };

  return (
    <main className="min-h-[80vh] flex items-center justify-center px-4 py-10">
      <form onSubmit={submit} className="w-full max-w-md flex flex-col gap-5" noValidate>
        <div className="flex items-center gap-3">
          <Image src="/telegram-logo.svg" alt="" width={32} height={32} />
          <h1 className="font-sans text-[22px] font-semibold leading-tight text-ink">{t('title')}</h1>
        </div>
        <p className="font-sans text-[15px] leading-[1.5] text-ink-soft">{t('intro', { bot: botName })}</p>

        <ol className="flex flex-col gap-2.5 list-decimal pl-5 font-sans text-[15px] leading-[1.5] text-ink">
          <li>{t('step1')}</li>
          <li>{t('step2', { bot: botName })}</li>
          <li>{t('step3')}</li>
        </ol>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="telegram-channel" className="font-sans text-[13px] font-medium text-ink-soft">
            {t('channelLabel')}
          </Label>
          <Input
            id="telegram-channel"
            name="channel"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={t('channelPlaceholder')}
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            required
          />
          <p className="font-sans text-[12px] leading-[1.5] text-ink-muted">{t('channelHint')}</p>
        </div>

        {error && (
          <p role="alert" className="font-sans text-[14px] leading-[1.5] text-red-700">
            {t(`errors.${error}`, { bot: botName })}
          </p>
        )}

        <RaisedButton
          type="submit"
          variant="primary"
          disabled={submitting || !channel.trim()}
          className="w-full justify-center px-4 py-3 text-[15px] font-semibold"
        >
          {submitting ? t('submitting') : t('submit')}
        </RaisedButton>
        <p className="font-sans text-[12px] leading-[1.5] text-ink-muted">{t('storedNote', { bot: botName })}</p>
      </form>
    </main>
  );
}
