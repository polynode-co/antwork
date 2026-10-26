'use client';

import { useState, type FormEvent } from 'react';
import Image from 'next/image';
import { useParams, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ExternalLink } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RaisedButton } from '@/components/ui/raised-button';
import { reportClientFailure } from '@/lib/client-failure';
import { TelegramChannelForm } from '@/components/socials/telegram-channel-form';

/** Bluesky's own settings page for app passwords. */
const APP_PASSWORDS_URL = 'https://bsky.app/settings/app-passwords';

const KNOWN_ERRORS = new Set([
  'invalid_request',
  'state_expired',
  'not_app_password',
  'invalid_credentials',
  'account_unavailable',
  'pds_not_allowed',
  'rate_limited',
  'connection_failed',
]);

/** Discord's guide to making a channel webhook. */
const DISCORD_WEBHOOK_HELP_URL = 'https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks';

const DISCORD_KNOWN_ERRORS = new Set([
  'invalid_request',
  'state_expired',
  'not_webhook_url',
  'webhook_not_found',
  'unsupported_webhook',
  'rate_limited',
  'connection_failed',
]);

/**
 * The Bluesky sign-in form: handle (or email) and an app password.
 *
 * Reached from `/api/socials/bluesky/connect`, which authenticated the user
 * and put the signed connect `state` in this URL. The form only carries that
 * state back with the credentials; `/api/socials/bluesky/callback` verifies it
 * and does the sign-in. Discord's webhook form (`DiscordWebhookForm`) and
 * Telegram's channel form (`TelegramChannelForm`) are the others here; every
 * other platform's login is the platform's own page.
 */
export default function PlatformSignInPage() {
  const { platform } = useParams<{ platform: string }>();
  return platform === 'telegram' ? <TelegramChannelForm /> : <BlueskySignInForm />;
}

function BlueskySignInForm() {
  const t = useTranslations('connectHandoff.bluesky');
  const tHandoff = useTranslations('connectHandoff');
  const { platform } = useParams<{ platform: string }>();
  const search = useSearchParams();
  const state = search.get('state');
  const [identifier, setIdentifier] = useState('');
  const [appPassword, setAppPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (platform === 'discord' && state) return <DiscordWebhookForm state={state} />;

  if (platform !== 'bluesky' || !state) {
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
      const res = await fetch('/api/socials/bluesky/callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state, identifier, appPassword }),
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
      reportClientFailure(err, 'connect.bluesky.sign_in');
      setError('connection_failed');
    }
    setSubmitting(false);
  };

  return (
    <main className="min-h-[80vh] flex items-center justify-center px-4 py-10">
      <form onSubmit={submit} className="w-full max-w-md flex flex-col gap-5" noValidate>
        <div className="flex items-center gap-3">
          <Image src="/bluesky-logo.svg" alt="" width={32} height={28} />
          <h1 className="font-sans text-[22px] font-semibold leading-tight text-ink">{t('title')}</h1>
        </div>
        <p className="font-sans text-[15px] leading-[1.5] text-ink-soft">{t('intro')}</p>

        <ol className="flex flex-col gap-2.5 list-decimal pl-5 font-sans text-[15px] leading-[1.5] text-ink">
          <li>{t('step1')}</li>
          <li>{t('step2')}</li>
          <li>{t('step3')}</li>
        </ol>
        <a
          href={APP_PASSWORDS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 font-sans text-[14px] text-ink underline underline-offset-2"
        >
          <ExternalLink className="h-4 w-4" aria-hidden />
          {t('openSettings')}
        </a>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="bluesky-identifier" className="font-sans text-[13px] font-medium text-ink-soft">
            {t('identifierLabel')}
          </Label>
          <Input
            id="bluesky-identifier"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={t('identifierPlaceholder')}
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            required
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="bluesky-app-password" className="font-sans text-[13px] font-medium text-ink-soft">
            {t('passwordLabel')}
          </Label>
          <Input
            id="bluesky-app-password"
            name="app-password"
            type="password"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="xxxx-xxxx-xxxx-xxxx"
            value={appPassword}
            onChange={(e) => setAppPassword(e.target.value)}
            required
          />
        </div>

        {error && (
          <p role="alert" className="font-sans text-[14px] leading-[1.5] text-red-700">
            {t(`errors.${error}`)}
          </p>
        )}

        <RaisedButton
          type="submit"
          variant="primary"
          disabled={submitting || !identifier.trim() || !appPassword.trim()}
          className="w-full justify-center px-4 py-3 text-[15px] font-semibold"
        >
          {submitting ? t('submitting') : t('submit')}
        </RaisedButton>
        <p className="font-sans text-[12px] leading-[1.5] text-ink-muted">{t('storedNote')}</p>
      </form>
    </main>
  );
}

/**
 * Discord: the channel's webhook URL, pasted from Server Settings >
 * Integrations > Webhooks. `/api/socials/discord/callback` checks its shape,
 * reads the webhook from Discord and stores it.
 */
function DiscordWebhookForm({ state }: { state: string }) {
  const t = useTranslations('connectHandoff.discord');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/socials/discord/callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state, webhookUrl }),
      });
      const data = (await res
        .json()
        // error-reporting: log-only — a non-JSON answer reads as a failed connect below
        .catch(() => ({}))) as { ok?: boolean; code?: string; redirectTo?: string };
      if (data.ok && data.redirectTo) {
        window.location.assign(data.redirectTo);
        return;
      }
      setError(data.code && DISCORD_KNOWN_ERRORS.has(data.code) ? data.code : 'connection_failed');
    } catch (err) {
      reportClientFailure(err, 'connect.discord.webhook');
      setError('connection_failed');
    }
    setSubmitting(false);
  };

  return (
    <main className="min-h-[80vh] flex items-center justify-center px-4 py-10">
      <form onSubmit={submit} className="w-full max-w-md flex flex-col gap-5" noValidate>
        <div className="flex items-center gap-3">
          <Image src="/discord-logo.svg" alt="" width={32} height={32} />
          <h1 className="font-sans text-[22px] font-semibold leading-tight text-ink">{t('title')}</h1>
        </div>
        <p className="font-sans text-[15px] leading-[1.5] text-ink-soft">{t('intro')}</p>

        <ol className="flex flex-col gap-2.5 list-decimal pl-5 font-sans text-[15px] leading-[1.5] text-ink">
          <li>{t('step1')}</li>
          <li>{t('step2')}</li>
          <li>{t('step3')}</li>
        </ol>
        <a
          href={DISCORD_WEBHOOK_HELP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 font-sans text-[14px] text-ink underline underline-offset-2"
        >
          <ExternalLink className="h-4 w-4" aria-hidden />
          {t('openHelp')}
        </a>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="discord-webhook-url" className="font-sans text-[13px] font-medium text-ink-soft">
            {t('urlLabel')}
          </Label>
          <Input
            id="discord-webhook-url"
            name="webhook-url"
            type="password"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="https://discord.com/api/webhooks/…"
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            required
          />
        </div>

        {error && (
          <p role="alert" className="font-sans text-[14px] leading-[1.5] text-red-700">
            {t(`errors.${error}`)}
          </p>
        )}

        <RaisedButton
          type="submit"
          variant="primary"
          disabled={submitting || !webhookUrl.trim()}
          className="w-full justify-center px-4 py-3 text-[15px] font-semibold"
        >
          {submitting ? t('submitting') : t('submit')}
        </RaisedButton>
        <p className="font-sans text-[12px] leading-[1.5] text-ink-muted">{t('storedNote')}</p>
      </form>
    </main>
  );
}
