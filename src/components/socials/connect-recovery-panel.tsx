'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { ArrowUpRight, X } from 'lucide-react';
import { Link } from '@/i18n/routing';

/**
 * The frame of a connect-recovery panel on Connections: a connect came back
 * with an outcome whose fix is a step outside Antwork (make a Facebook Page,
 * make a YouTube channel), so a toast that disappears cannot hold it. It stays
 * until dismissed, and brings itself into view once.
 *
 * Used by `FacebookPageRecovery` and `YouTubeChannelRecovery`; the steps and
 * the controls are theirs.
 *
 * `guideHref`, on the Instagram and Facebook outcomes, ends the panel with
 * "Having trouble connecting? Read the guide", opening the guide's section for
 * this outcome (`connect-guides.ts`) in a new tab, so the panel's own buttons
 * are still there when the reader comes back.
 */
export function ConnectRecoveryPanel({
  id,
  logo,
  title,
  body,
  dismissLabel,
  onDismiss,
  guideHref,
  children,
}: {
  /** Prefix for the heading's id, unique per panel. */
  id: string;
  logo: string;
  title: string;
  body: string;
  dismissLabel: string;
  onDismiss: () => void;
  /** The troubleshooting guide's section for this outcome. */
  guideHref?: string;
  children: ReactNode;
}) {
  const tGuide = useTranslations('socials.connectGuide');
  const ref = useRef<HTMLDivElement | null>(null);
  const titleId = `${id}-title`;

  // The callback lands on Connections, where the panel sits below the AI step
  // and can be off screen. The toast it replaces was always visible, so bring
  // the panel into view once. An instant `scrollTop` on the nearest scrolling
  // ancestor, not `scrollIntoView`: the Connections scrollport sits under an
  // `overflow-hidden` shell that stops `scrollIntoView` (see `goToPicker`).
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let scroller: HTMLElement | null = node.parentElement;
    while (scroller) {
      const overflowY = getComputedStyle(scroller).overflowY;
      if ((overflowY === 'auto' || overflowY === 'scroll') && scroller.scrollHeight > scroller.clientHeight) break;
      scroller = scroller.parentElement;
    }
    if (scroller) {
      const offset =
        node.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
      scroller.scrollTop = Math.max(0, offset - 24);
    }
    node.focus({ preventScroll: true });
  }, []);

  return (
    <div
      ref={ref}
      role="alert"
      tabIndex={-1}
      aria-labelledby={titleId}
      className="relative mb-4 flex flex-col gap-3 py-3.5 pl-3 pr-10 bg-flame-tint border-l-[3px] border-l-flame border-y border-r border-y-rule border-r-rule rounded-r-[4px] outline-none"
    >
      <button
        type="button"
        onClick={onDismiss}
        aria-label={dismissLabel}
        className="absolute top-2.5 right-2.5 p-1 text-ink-muted hover:text-ink"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>

      <div className="flex items-start gap-[11px]">
        <Image
          src={logo}
          alt=""
          width={18}
          height={18}
          className="object-contain w-[18px] h-[18px] shrink-0 mt-[1px]"
          unoptimized
        />
        <div className="flex-1 min-w-0 flex flex-col gap-[3px]">
          <p id={titleId} className="font-sans text-[13.5px] font-semibold text-ink">
            {title}
          </p>
          <p className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">{body}</p>
        </div>
      </div>

      {children}

      {guideHref && (
        <p className="pl-[29px] font-sans text-[12px] leading-[1.5] text-ink-muted">
          {tGuide('trouble')}{' '}
          <Link href={guideHref} target="_blank" rel="noopener" className={recoveryLinkClass}>
            {tGuide('readGuide')}
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </p>
      )}
    </div>
  );
}

/** A step in a recovery panel's list. */
export function RecoveryStep({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <li className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">
      {title && <span className="font-semibold text-ink">{title}</span>} {children}
    </li>
  );
}

export const recoveryListClass = 'flex flex-col gap-2 pl-[29px]';
export const recoveryActionsClass = 'flex flex-wrap items-center gap-2.5 pl-[29px]';
export const recoveryLinkClass =
  'inline-flex items-center gap-0.5 font-semibold text-ink underline underline-offset-2 decoration-flame hover:text-flame';
/** The quiet second control: a retry that only helps after the step outside Antwork. */
export const recoverySecondaryClass =
  'font-sans text-[12.5px] font-semibold text-ink-soft underline underline-offset-2 decoration-rule hover:text-ink';
