'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { Check, Copy } from 'lucide-react';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { ResultCta } from '@/components/tools/result-cta';
import { trackResultCopy, trackToolUsage, trackToolView } from '@/lib/tool-analytics';
import { cn } from '@/lib/utils';
import {
  IDEA_GOALS,
  IDEA_PLATFORMS,
  POST_IDEAS,
  type IdeaGoal,
  type IdeaPlatform,
  type PostIdea,
} from './ideas';

type Filter<T> = T | 'all';

/**
 * The list, its two filters and a copy-prompt button per idea.
 *
 * Every copy is tracked with the idea's id, platform and goal: which ideas
 * people take is the one thing this page can learn that a search volume
 * cannot tell us.
 */
export default function PostIdeas() {
  const t = useTranslations('tools.postIdeas.component');
  const tIdeas = useTranslations('tools.postIdeas.ideas');
  const [platform, setPlatform] = useState<Filter<IdeaPlatform>>('all');
  const [goal, setGoal] = useState<Filter<IdeaGoal>>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    trackToolView('post-ideas');
  }, []);

  const shown = useMemo(
    () =>
      POST_IDEAS.filter(
        (idea) => (platform === 'all' || idea.platform === platform) && (goal === 'all' || idea.goal === goal),
      ),
    [platform, goal],
  );

  const promptFor = (idea: PostIdea) =>
    t('prompt', { platform: PLATFORM_BRAND[idea.platform].name, idea: tIdeas(`${idea.id}.title`) });

  const pickPlatform = (next: Filter<IdeaPlatform>) => {
    setPlatform(next);
    trackToolUsage('post-ideas', { action: 'filter_platform', platform: next });
  };

  const pickGoal = (next: Filter<IdeaGoal>) => {
    setGoal(next);
    trackToolUsage('post-ideas', { action: 'filter_goal', goal: next });
  };

  const copy = async (idea: PostIdea) => {
    trackResultCopy('post-ideas', { idea_id: idea.id, platform: idea.platform, goal: idea.goal });
    try {
      await navigator.clipboard.writeText(promptFor(idea));
      setCopiedId(idea.id);
      setTimeout(() => setCopiedId((current) => (current === idea.id ? null : current)), 1600);
    } catch {
      // error-reporting: log-only — clipboard is permission-gated and the
      // example is on screen to adapt by hand.
    }
  };

  // The CTA's prompt follows the filter, so it is the next step for what the
  // reader is looking at rather than a generic one.
  const ctaIdea = shown[0] ?? POST_IDEAS[0];

  return (
    <section data-md-skip className="pb-16 md:pb-[72px] px-4">
      <div className="container mx-auto flex flex-col gap-5">
        <div className="flex flex-col gap-3.5 bg-[#FAF7F1] border border-[#D8D3C9] rounded px-4 py-4 md:px-[22px] md:py-5 min-w-0">
          <FilterRow label={t('platformLabel')}>
            <Chip active={platform === 'all'} onClick={() => pickPlatform('all')}>
              {t('all')}
            </Chip>
            {IDEA_PLATFORMS.map((p) => (
              <Chip key={p} active={platform === p} onClick={() => pickPlatform(p)}>
                <Image
                  src={PLATFORM_BRAND[p].logo}
                  alt=""
                  width={14}
                  height={14}
                  unoptimized
                  className={cn('w-3.5 h-3.5 object-contain', platform === p && (p === 'x' || p === 'tiktok' || p === 'threads') && 'invert')}
                />
                {PLATFORM_BRAND[p].name}
              </Chip>
            ))}
          </FilterRow>
          <FilterRow
            label={t('goalLabel')}
            trailing={
              <p className="hidden md:block ml-auto shrink-0 font-mono text-[11px] tracking-[0.6px] text-[#777777] uppercase" aria-live="polite">
                {t('count', { count: shown.length })}
              </p>
            }
          >
            <Chip active={goal === 'all'} onClick={() => pickGoal('all')}>
              {t('all')}
            </Chip>
            {IDEA_GOALS.map((g) => (
              <Chip key={g} active={goal === g} onClick={() => pickGoal(g)}>
                {t(`goals.${g}`)}
              </Chip>
            ))}
          </FilterRow>
          <p className="md:hidden font-mono text-[11px] tracking-[0.6px] text-[#777777] uppercase">
            {t('count', { count: shown.length })}
          </p>
        </div>

        {shown.length === 0 ? (
          <p className="text-[15px] text-[#555555] py-8">{t('empty')}</p>
        ) : (
          <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {shown.map((idea) => {
              const brand = PLATFORM_BRAND[idea.platform];
              const copied = copiedId === idea.id;
              return (
                <li
                  key={idea.id}
                  className="flex flex-col gap-3 bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] p-5"
                >
                  <div className="flex items-center gap-2">
                    <Image src={brand.logo} alt="" width={16} height={16} unoptimized className="w-4 h-4 object-contain" />
                    <span className="text-[13px] font-semibold text-[#1A1A1A]">{brand.name}</span>
                    <span className="ml-auto font-mono text-[9px] font-semibold tracking-[1px] uppercase text-[#FF6D1F] bg-[#FFF1E8] rounded-[3px] px-2 py-[3px]">
                      {t(`goals.${idea.goal}`)}
                    </span>
                  </div>
                  <h3 className="font-ibm-plex text-[17px] md:text-[18px] font-semibold leading-[1.3] text-[#1A1A1A]">
                    {tIdeas(`${idea.id}.title`)}
                  </h3>
                  <div className="flex flex-col gap-1.5 border-l-2 border-[#D8D3C9] pl-3">
                    <span className="font-mono text-[9px] font-semibold tracking-[1.2px] uppercase text-[#8C857D]">
                      {t('example')}
                    </span>
                    <p className="text-[14px] leading-[1.55] text-[#555555]">{tIdeas(`${idea.id}.example`)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => copy(idea)}
                    className="mt-auto self-start inline-flex items-center gap-1.5 bg-[#FDFCF9] border border-[#D8D3C9] rounded-[3px] px-2.5 py-1.5 font-mono text-[10px] font-semibold tracking-[1px] uppercase text-[#555555] hover:border-[#FF6D1F] hover:text-[#FF6D1F] transition-colors"
                  >
                    {copied ? <Check className="w-3 h-3 text-[#FF6D1F]" aria-hidden /> : <Copy className="w-3 h-3" aria-hidden />}
                    {copied ? t('copied') : t('copy')}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <ResultCta
          tool="post-ideas"
          title={t('resultCta.title')}
          prompt={promptFor(ctaIdea)}
          buttonLabel={t('resultCta.button')}
        />
      </div>
    </section>
  );
}

function FilterRow({ label, trailing, children }: { label: string; trailing?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-0 min-w-0">
      <span className="md:w-[90px] shrink-0 font-mono text-[10px] font-semibold tracking-[1.4px] uppercase text-[#8C857D]">
        {label}
      </span>
      {/* Scrolls sideways on a phone instead of wrapping into four rows. */}
      <div className="flex gap-2 overflow-x-auto md:flex-wrap md:overflow-visible -mx-4 px-4 md:mx-0 md:px-0 pb-1 md:pb-0 min-w-0 flex-1 items-center">
        {children}
        {trailing}
      </div>
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-[7px] text-[13px] font-semibold transition-colors',
        active
          ? 'bg-[#1A1A1A] border-[#1A1A1A] text-white'
          : 'bg-white border-[#D8D3C9] text-[#1A1A1A] hover:border-[#1A1A1A]',
      )}
    >
      {children}
    </button>
  );
}
