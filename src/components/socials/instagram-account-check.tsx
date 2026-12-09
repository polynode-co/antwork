'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { RaisedButton } from '@/components/ui/raised-button';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { trackEvent } from '@/lib/analytics';
import { EVENTS } from '@/lib/events';
import { surfaceColors } from '@/lib/colors';
import { connectGuideHref } from '@/lib/socials/connect-guides';

/**
 * "Is your Instagram a Professional account?", asked before we send anyone to
 * Instagram.
 *
 * Instagram refuses personal accounts on its own login screen, so the user
 * never comes back to see the toast that explains it. An Instagram connect that fails this
 * way never reaches our callback at all. The requirement was already
 * on the page, but as a one-line hint, and the free switch path was not where
 * they clicked.
 *
 * Asked once per browser: a "continue" is remembered, and a workspace that
 * already has an Instagram account skips it, so a returning user is not asked
 * again on every connect.
 *
 * "Yes" was not enough: someone who answers "continue" can still come back
 * from Instagram without an account, because they may not know which kind of
 * account they have. So the question now says how to tell, and coming back empty-handed
 * (`returned`) reopens it as "Instagram sent you back" with the switch first.
 *
 * A workspace that already has an Instagram account gets the `another` version
 * instead, on every add. Instagram hands back whichever account the browser is
 * logged into, so a second one comes back as the first, or not at all: on
 * one occasion a user tried four times to add a second Instagram and none
 * of the attempts reached our callback. This version says to log in with the
 * other account, and the connect behind it forces the login screen.
 */

const STORAGE_KEY = 'antwork:instagram-professional-confirmed';

/** The step-by-step switch, for whoever answers "not yet". */
export const INSTAGRAM_PROFESSIONAL_GUIDE = '/docs/instagram-professional';

export function instagramCheckNeeded(hasInstagramAccount: boolean): boolean {
  if (hasInstagramAccount) return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== '1';
  } catch {
    // error-reporting: log-only — storage blocked (private window) means we
    // ask again next time, which is the safe direction.
    return true;
  }
}

/**
 * Forget a "continue": someone who came back from Instagram without an account
 * answered it wrong, so the next connect asks again.
 */
export function forgetInstagramConfirmed() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // error-reporting: log-only — see `instagramCheckNeeded`.
  }
}

/**
 * "Use Instagram's own login on the next Instagram connect" (`loginVia=instagram`),
 * for this tab. Set by the "Connect with Instagram's own login" choice and, as
 * the automatic fallback, whenever someone comes back from an Instagram connect
 * without an account: cancelled Facebook's screen, or never came back at all.
 * Facebook's screen asks for a Meta Business portfolio, a step a connect can
 * stall at; Instagram's own login needs only
 * a Professional account. Read once by the next connect (`takeInstagramLoginNext`).
 * Session storage, because the return is a full page load.
 */
const INSTAGRAM_LOGIN_NEXT_KEY = 'antwork:instagram-login-next';

export function preferInstagramLoginNext() {
  try {
    window.sessionStorage.setItem(INSTAGRAM_LOGIN_NEXT_KEY, '1');
  } catch {
    // error-reporting: log-only — storage blocked: the next try is Facebook's screen again.
  }
}

export function takeInstagramLoginNext(): boolean {
  try {
    const set = window.sessionStorage.getItem(INSTAGRAM_LOGIN_NEXT_KEY) === '1';
    window.sessionStorage.removeItem(INSTAGRAM_LOGIN_NEXT_KEY);
    return set;
  } catch {
    // error-reporting: log-only — see `preferInstagramLoginNext`.
    return false;
  }
}

/**
 * An iPhone, where "Connect Instagram" can open the Instagram app instead of
 * instagram.com, and the app can send the person straight back here without
 * the connect reaching our callback. Logging in at instagram.com in Safari
 * first keeps the sign-in in the browser. iPadOS reports itself as a Mac, so
 * this is iPhone and iPod only.
 */
export function isIPhone(userAgent?: string): boolean {
  const ua = userAgent ?? (typeof navigator === 'undefined' ? '' : navigator.userAgent || '');
  return /iPhone|iPod/i.test(ua);
}

function rememberConfirmed() {
  try {
    window.localStorage.setItem(STORAGE_KEY, '1');
  } catch {
    // error-reporting: log-only — see `instagramCheckNeeded`.
  }
}

/**
 * Brings the check fully on screen and focuses it. It opens below the whole
 * picker, which on a phone is a screen away from the Connect button that was
 * just pressed. Same scroll as `FacebookPageRecovery`: `scrollTop` on the
 * nearest scrolling ancestor, because the Connections scrollport sits under an
 * `overflow-hidden` shell that stops `scrollIntoView`. Only when it is not
 * already fully visible.
 */
export function revealInstagramCheck(node: HTMLElement) {
  let scroller: HTMLElement | null = node.parentElement;
  while (scroller) {
    const overflowY = window.getComputedStyle(scroller).overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && scroller.scrollHeight > scroller.clientHeight) break;
    scroller = scroller.parentElement;
  }
  const container = scroller ?? document.scrollingElement;
  if (container) {
    const box = node.getBoundingClientRect();
    const top = scroller ? scroller.getBoundingClientRect().top : 0;
    const bottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight;
    if (box.top < top || box.bottom > bottom) {
      // 96, not a hairline: the mobile tab bar covers the bottom ~80px.
      container.scrollTop += box.bottom - bottom + 96;
    }
  }
  node.focus({ preventScroll: true });
}

/**
 * A brief flame ring, like the Connect button's flash in `AddNetworkPanel`
 * (#3380). Web Animations, so no state and no re-render.
 */
function flashInstagramCheck(node: HTMLElement) {
  if (typeof node.animate !== 'function') return;
  node.animate(
    [{ boxShadow: `0 0 0 3px ${surfaceColors.flame}` }, { boxShadow: `0 0 0 3px ${surfaceColors.flame}`, offset: 0.6 }, { boxShadow: '0 0 0 0 transparent' }],
    { duration: 900, easing: 'ease-out' }
  );
}

export function InstagramAccountCheck({
  surface,
  returned = false,
  another = false,
  nudge = 0,
  onContinue,
  onCancel,
}: {
  /** Where the question was asked, for `social_connect_prereq_answered`. */
  surface: 'connections' | 'first_account' | 'connect_link';
  /** Opened because the user came back from Instagram without an account. */
  returned?: boolean;
  /** The workspace already has an Instagram account: this adds a second one. */
  another?: boolean;
  /**
   * Bumped by a Connect press while the check is already open (#3451). Every
   * other state the press sets already held, so without this it changed
   * nothing on screen, and on a phone the check sits below the button, out of
   * view: one person pressed Connect ten times and gave up on the page.
   */
  nudge?: number;
  onContinue: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('socials.instagramCheck');
  const tGuide = useTranslations('socials.connectGuide');
  const ref = useRef<HTMLDivElement | null>(null);
  const openedAt = useRef(nudge);
  // Read after mount, so the server render and the first client render agree.
  const [iPhone, setIPhone] = useState(false);
  useEffect(() => setIPhone(isIPhone()), []);

  // On open, and again on every `nudge`: brought on screen and focused, and a
  // nudge also flashes it, since a check already in view would otherwise not
  // change at all.
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    revealInstagramCheck(node);
    if (nudge !== openedAt.current) flashInstagramCheck(node);
  }, [nudge]);

  const answer = (value: 'continue' | 'not_yet') => {
    trackEvent(EVENTS.SOCIAL_CONNECT_PREREQ_ANSWERED, { platform: 'instagram', answer: value, surface, returned, another });
    if (value === 'continue') {
      // Not after a return: a second "yes" there is a retry, not an answer
      // that should stop the question for good. Not for a second account
      // either: that version is asked on every add.
      if (!returned && !another) rememberConfirmed();
      onContinue();
    } else {
      onCancel();
    }
  };

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-labelledby="instagram-check-title"
      className="flex flex-col gap-3 py-3.5 pl-3 pr-3.5 bg-flame-tint border-l-[3px] border-l-flame border-y border-r border-y-rule border-r-rule rounded-r-[4px] text-left outline-none"
    >
      <div className="flex items-start gap-[11px]">
        <Image
          src={PLATFORM_BRAND.instagram.logo}
          alt=""
          width={18}
          height={18}
          className="object-contain w-[18px] h-[18px] shrink-0 mt-[1px]"
          unoptimized
        />
        <div className="flex-1 min-w-0 flex flex-col gap-[3px]">
          <p id="instagram-check-title" className="font-sans text-[13.5px] font-semibold text-ink">
            {t(returned ? 'returnedTitle' : another ? 'anotherTitle' : 'title')}
          </p>
          {another && (
            <p className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">
              {t(returned ? 'anotherReturnedBody' : 'anotherBody')}
            </p>
          )}
          {returned && !another && (
            <p className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">{t('returnedBody')}</p>
          )}
          {returned && (
            <p className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">{t('fallbackNext')}</p>
          )}
          {/* Instagram's "Is this you?" login check can stall in the browser
              and never hand back to our callback: one user tried for four
              days (#3205) and no attempt reached us. Logging in on
              instagram.com first clears the check for the next connect. */}
          {returned && (
            <p className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">{t('checkpoint')}</p>
          )}
          {!returned && !another && (
            <p className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">{t('howToCheck')}</p>
          )}
          <p className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">
            {t(another ? 'anotherProfessional' : 'howToSwitch')}{' '}
            <Link
              href={INSTAGRAM_PROFESSIONAL_GUIDE}
              target="_blank"
              rel="noopener"
              className="font-semibold text-ink underline underline-offset-2 hover:text-flame"
            >
              {t('guide')}
            </Link>
          </p>
          {/* Last before the button, and shown again when this reopens as
              `returned`: the Instagram app bouncing them back is a return. */}
          {iPhone && (
            <p className="font-sans text-[12.5px] font-semibold leading-[1.5] text-ink">{t('appBounce')}</p>
          )}
          {/* A connect that already came back, or a second account: the
              guide's section for it (#188). */}
          {(returned || another) && (
            <p className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">
              {tGuide('trouble')}{' '}
              <Link
                href={connectGuideHref(
                  'instagram',
                  another ? 'already-connected' : iPhone ? 'iphone-app-bounce' : 'personal-account'
                )}
                target="_blank"
                rel="noopener"
                className="font-semibold text-ink underline underline-offset-2 hover:text-flame"
              >
                {tGuide('readGuide')}
              </Link>
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pl-[29px]">
        <RaisedButton
          variant="primary"
          onClick={() => answer('continue')}
          className="px-4 py-2 rounded-[4px] font-sans text-[13px] font-semibold"
        >
          {t(another ? (returned ? 'anotherRetry' : 'anotherContinue') : returned ? 'retry' : 'continue')}
        </RaisedButton>
        <button
          type="button"
          onClick={() => answer('not_yet')}
          className="font-sans text-[13px] font-semibold text-ink-soft underline underline-offset-2 hover:text-ink"
        >
          {t(returned || another ? 'notNow' : 'notYet')}
        </button>
      </div>
    </div>
  );
}
