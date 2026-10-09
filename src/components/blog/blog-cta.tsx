'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { ArrowRight, Check } from 'lucide-react';
import { raisedClass } from '@/components/ui/raised-button';
import { Anty } from '@/components/brand/anty';

const PROOF_KEYS = ['proofNoCard', 'proofUnlimited', 'proofCancel'] as const;

/**
 * The blog's closing CTA — one component for the listing and every article,
 * because two different final CTAs on the same section of the site is the
 * drift the rest of this kit exists to prevent.
 *
 * The card is static. It carries the ink border and hard shadow from
 * `raised-button.tsx` but not the hover lift, because nothing about a
 * full-width panel is clickable; the two buttons inside it are, and they keep
 * the motion.
 *
 * `#8C857D` and `#D8D3C9` are the eyebrow grey and the hairline the marketing
 * kit already uses in `ProblemPromise`. Neither is a named token yet, so they
 * stay literals rather than inventing a name here.
 */
export function BlogCta() {
  const t = useTranslations('blogCta');

  return (
    <section className="mt-28 md:mt-32">
      {/* Anty stands on the card's top edge, carrying a post: perched on a
          border that already exists, so the card's own layout is untouched.
          The bigger top margin is the room it stands in. */}
      <div className="relative">
        <Anty
          pose="carrying"
          height={104}
          className="absolute left-1/2 -translate-x-1/2 bottom-full translate-y-[5px] z-10"
        />
        <div className="flex flex-col items-center gap-[26px] bg-flame-tint border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)] px-6 py-10 sm:px-10 md:px-12 md:pt-14 md:pb-[52px] lg:px-[72px]">
          <span className="font-mono text-[11px] font-semibold tracking-[1.4px] text-[#8C857D]">
            {t('eyebrow')}
          </span>

          <div className="flex flex-col items-center gap-4">
            <h2 className="font-ibm-plex font-bold text-ink text-center text-[27px] sm:text-[36px] md:text-[44px] leading-[1.115] whitespace-pre-line">
              {t('headline')}
            </h2>
            <p className="font-sans text-ink-soft text-center text-[16px] leading-[26px] max-w-[620px]">
              {t('subhead')}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5">
            <Link
              href="/#install"
              className={raisedClass(
                'primary',
                'justify-center gap-2.5 px-[26px] py-3.5 rounded-[4px] font-sans text-[15px] font-semibold'
              )}
            >
              {t('primary')}
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/pricing"
              className={raisedClass(
                'neutral',
                'justify-center px-[26px] py-3.5 rounded-[4px] font-sans text-[15px] font-semibold'
              )}
            >
              {t('secondary')}
            </Link>
          </div>

          <div className="w-full max-w-[560px] h-px bg-[#D8D3C9]" aria-hidden />

          <ul className="flex flex-wrap justify-center gap-x-[26px] gap-y-2.5">
            {PROOF_KEYS.map((key) => (
              <li key={key} className="flex items-center gap-[7px]">
                <Check className="w-3.5 h-3.5 text-flame shrink-0" strokeWidth={2.5} aria-hidden />
                <span className="font-sans text-[13px] text-ink-soft">{t(key)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
