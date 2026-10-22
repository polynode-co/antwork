import React from 'react';
import { Metadata } from 'next';
import Image from 'next/image';
import { ArrowUpRight, Hash } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { generatePageMetadata, faqStructuredData } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { StructuredData } from '@/components/seo/structured-data';
import ToolLayout from '@/components/tools/tool-layout';
import { ToolFooterAction } from '@/components/tools/tool-cta';
import { FaqAccordion } from '@/components/marketing/faq-section';
import PlatformPages from '@/components/tools/platform-pages';
import ToolBreadcrumb from '@/components/tools/tool-breadcrumb';
import RelatedTools from '@/components/tools/related-tools';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import CharacterCounter from './counter';
import { COUNTER_LEAVES, counterLeafPath, counterParams, type CounterLeaf } from './leaves';

/**
 * One per-platform character counter page, rendered by each thin route under
 * `/tools/character-counter/<slug>`: the same counter as the hub, opened on
 * that platform, with copy aimed at the query people type ("twitter character
 * counter") and the platform's counting rules stated from the rules file.
 *
 * Every number in the copy is a `{placeholder}` filled by `counterParams`.
 */

const messageKey = (leaf: CounterLeaf) => `tools.characterCounterLeaf.${leaf.slug}`;

const isDev = () =>
  process.env.NEXT_PUBLIC_ENV === 'dev' ||
  process.env.NEXT_PUBLIC_ENV === 'stg' ||
  process.env.NODE_ENV === 'development';

export async function counterLeafMetadata(locale: string, leaf: CounterLeaf): Promise<Metadata> {
  const t = createTranslator(getMessages(locale), `${messageKey(leaf)}.meta`);
  const params = counterParams(leaf.platform, locale);
  return generatePageMetadata({
    locale,
    title: t('title', params),
    description: t('description', params),
    type: 'tool',
    path: counterLeafPath(leaf),
    noIndex: isDev(),
  });
}

export default function CounterLeafPage({ locale, leaf }: { locale: string; leaf: CounterLeaf }) {
  const messages = getMessages(locale);
  const t = createTranslator(messages, messageKey(leaf));
  const tCommon = createTranslator(messages, 'tools.characterCounterLeaf.common');
  const tHub = createTranslator(messages, 'tools.characterCounter');
  const tCrumb = createTranslator(messages, 'tools.breadcrumb');

  const params = counterParams(leaf.platform, locale);
  const name = t('name');
  const faqs = (t.raw('faq.items') as unknown[]).map((_, i) => ({
    question: t(`faq.items.${i}.question`, params),
    answer: t(`faq.items.${i}.answer`, params),
  }));
  const rules = (t.raw('rules.items') as unknown[]).map((_, i) => t(`rules.items.${i}`, params));
  const others = COUNTER_LEAVES.filter((l) => l.slug !== leaf.slug);

  return (
    <ToolLayout
      cta={{
        title: tHub('cta.bottom.title'),
        description: tHub('cta.bottom.description'),
        action: <ToolFooterAction label={tHub('cta.bottom.ctaText')} />,
      }}
    >
      <StructuredData data={faqStructuredData(faqs)} />

      <section className="pt-32 md:pt-36 pb-10 px-4">
        <div className="container mx-auto">
          <ToolBreadcrumb
            locale={locale}
            className="mb-6"
            items={[
              { name: tCrumb('root'), href: '/tools' },
              { name: tCrumb('characterCounter'), href: '/tools/character-counter' },
              { name, href: counterLeafPath(leaf) },
            ]}
          />

          <div className="flex flex-col lg:flex-row gap-10 lg:gap-16 lg:items-end">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-5">
                <Image
                  src={PLATFORM_BRAND[leaf.platform].logo}
                  alt=""
                  width={16}
                  height={16}
                  unoptimized
                  className="w-4 h-4 object-contain"
                />
                <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#FF6D1F] uppercase">
                  {name}
                </span>
                <span className="w-[3px] h-[3px] rounded-full bg-[#D8D3C9]" aria-hidden />
                <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
                  {tCommon('badge')}
                </span>
              </div>
              <h1 className="font-ibm-plex text-4xl sm:text-5xl xl:text-[52px] font-semibold text-[#1A1A1A] tracking-[-1.4px] leading-[1.06] max-w-3xl mb-4">
                {t('hero.title', params)}
              </h1>
              <p className="text-base leading-[26px] text-[#555555] max-w-2xl">
                {t('hero.description', params)}
              </p>
            </div>

            <dl className="w-full lg:w-[320px] shrink-0 bg-[#FAF7F1] border border-[#D8D3C9] rounded">
              {(t.raw('hero.stats') as unknown[]).map((_, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-4 px-[18px] py-[13px] border-b border-[#E5E2DC] last:border-b-0"
                >
                  <dt className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
                    {t(`hero.stats.${i}.key`, params)}
                  </dt>
                  <dd className="font-ibm-plex text-[15px] font-semibold text-[#1A1A1A]">
                    {t(`hero.stats.${i}.value`, params)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <CharacterCounter focus={leaf.platform} />

      {/* ------------------------------------------------- how it counts */}
      <section className="py-16 px-4 bg-[#FDFCF9]">
        <div className="container mx-auto flex flex-col lg:flex-row gap-12 lg:gap-20">
          <div className="flex-1 min-w-0">
            <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-3">
              {tCommon('rulesEyebrow')}
            </p>
            <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-4">
              {t('rules.title', params)}
            </h2>
            <p className="text-[15px] leading-[25px] text-[#555555]">{t('rules.intro', params)}</p>
          </div>
          <ol className="w-full lg:w-[540px] shrink-0 bg-[#FAF7F1] border border-[#D8D3C9] rounded overflow-hidden self-start">
            {rules.map((rule, idx) => (
              <li key={idx} className="flex gap-3.5 px-6 py-3.5 border-b border-[#E5E2DC] last:border-b-0">
                <span className="font-mono text-[10.5px] font-semibold tracking-[0.6px] text-[#FF6D1F] pt-0.5">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <p className="flex-1 text-[13.5px] leading-[21px] text-[#1A1A1A]">{rule}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ------------------------------------------------- other counters */}
      <section className="py-14 px-4 bg-[#FAF7F1] border-t border-[#E5E2DC]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {tCommon('others.eyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[26px] font-semibold tracking-[-0.5px] text-[#1A1A1A] mb-6">
            {tCommon('others.title')}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {others.map((other) => (
              <Link
                key={other.slug}
                href={counterLeafPath(other)}
                className="group flex items-center gap-3 bg-[#FDFCF9] border border-[#D8D3C9] rounded px-4 py-3 hover:border-[#FF6D1F] transition-colors"
              >
                <Image
                  src={PLATFORM_BRAND[other.platform].logo}
                  alt=""
                  width={20}
                  height={20}
                  unoptimized
                  className="w-5 h-5 object-contain shrink-0"
                />
                <span className="flex-1 min-w-0 font-ibm-plex text-[14.5px] font-semibold tracking-[-0.15px] text-[#1A1A1A]">
                  {createTranslator(messages, messageKey(other))('linkLabel')}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#8C857D] group-hover:text-[#FF6D1F] transition-colors shrink-0" aria-hidden />
              </Link>
            ))}
            <Link
              href="/tools/character-counter"
              className="group flex items-center gap-3 bg-[#FDFCF9] border border-[#D8D3C9] rounded px-4 py-3 hover:border-[#FF6D1F] transition-colors"
            >
              <Hash className="w-5 h-5 text-[#FF6D1F] shrink-0" aria-hidden />
              <span className="flex-1 min-w-0 font-ibm-plex text-[14.5px] font-semibold tracking-[-0.15px] text-[#1A1A1A]">
                {tCommon('others.hub')}
              </span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#8C857D] group-hover:text-[#FF6D1F] transition-colors shrink-0" aria-hidden />
            </Link>
          </div>
        </div>
      </section>

      <section className="py-16 px-4 bg-[#FDFCF9] border-t border-[#E5E2DC]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {tCommon('faqEyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-7">
            {t('faq.title')}
          </h2>
          <FaqAccordion items={faqs} />
        </div>
      </section>

      <PlatformPages locale={locale} platforms={[leaf.platform]} />

      <RelatedTools currentTool="character-counter" />
    </ToolLayout>
  );
}
