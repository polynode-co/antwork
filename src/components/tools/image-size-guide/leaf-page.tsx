import React from 'react';
import { Metadata } from 'next';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { generatePageMetadata, faqStructuredData } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { StructuredData } from '@/components/seo/structured-data';
import ToolLayout from '@/components/tools/tool-layout';
import { ToolFooterAction } from '@/components/tools/tool-cta';
import { FaqAccordion } from '@/components/marketing/faq-section';
import PlatformPages from '@/components/tools/platform-pages';
import RelatedTools from '@/components/tools/related-tools';
import ToolBreadcrumb from '@/components/tools/tool-breadcrumb';
import { LeafSizes } from './size-cards';
import LeafLinks from './leaf-links';
import {
  COMPARE_ROWS, PLATFORM_LOGO, type Platform, formatDims, platformSizesData, sizeByKey, sizeGuideHref, sizeParams,
} from './size-data';

/**
 * `/tools/image-size-guide/<slug>`: one platform's sizes, aimed at the query
 * people actually type ("instagram post size", "youtube thumbnail size")
 * rather than the generic "social media image sizes" the hub targets.
 *
 * Each route file is a two-line wrapper around this, the way the best-time
 * leaves are: a static folder per platform is what the sitemap walks and what
 * `cross-links.test.ts` resolves, and it makes every leaf static by
 * construction, with no params to enumerate.
 *
 * Every dimension in the copy is a placeholder filled from `size-data.tsx`
 * (`sizeParams`), so the prose cannot drift from the cards above it.
 */

const isDev = () =>
  process.env.NEXT_PUBLIC_ENV === 'dev' ||
  process.env.NEXT_PUBLIC_ENV === 'stg' ||
  process.env.NODE_ENV === 'development';

export async function imageSizeLeafMetadata(locale: string, platform: Platform): Promise<Metadata> {
  const messages = getMessages(locale);
  const t = createTranslator(messages, `tools.imageSizeGuide.leaves.${platform}.meta`);
  const params = sizeParams(platform);

  return generatePageMetadata({
    locale,
    title: t('title', params),
    description: t('description', params),
    type: 'tool',
    path: sizeGuideHref(platform),
    noIndex: isDev(),
  });
}

export default function ImageSizeLeafPage({ locale, platform }: { locale: string; platform: Platform }) {
  const messages = getMessages(locale);
  const t = createTranslator(messages, `tools.imageSizeGuide.leaves.${platform}`);
  const tLeaf = createTranslator(messages, 'tools.imageSizeGuide.leaf');
  const tHub = createTranslator(messages, 'tools.imageSizeGuide');
  const tc = createTranslator(messages, 'tools.imageSizeGuide.component');
  const tCrumb = createTranslator(messages, 'tools.breadcrumb');

  const params = sizeParams(platform);
  const name = tc(`platforms.${platform}`);
  const compareRows = (COMPARE_ROWS[platform] ?? []).flatMap((key) => {
    const size = sizeByKey(platform, key);
    return size ? [size] : [];
  });
  const Logo = PLATFORM_LOGO[platform];

  const faqs = (t.raw('faq') as unknown[]).map((_, i) => ({
    question: t(`faq.${i}.question`, params),
    answer: t(`faq.${i}.answer`, params),
  }));
  const tips = (t.raw('tips') as unknown[]).map((_, i) => t(`tips.${i}`, params));

  const stats = [
    { k: tLeaf('stats.sizesKey'), v: String(platformSizesData[platform].length) },
    // YouTube and TikTok carry no image ceiling in the rules file; no row then.
    ...(params.maxImage ? [{ k: tLeaf('stats.maxImageKey'), v: String(params.maxImage) }] : []),
    { k: tLeaf('stats.signupKey'), v: tLeaf('stats.signupValue') },
    { k: tLeaf('stats.runsKey'), v: tLeaf('stats.runsValue') },
  ];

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
              { name: tCrumb('imageSize'), href: '/tools/image-size-guide' },
              { name, href: sizeGuideHref(platform) },
            ]}
          />

          <div className="flex flex-col lg:flex-row gap-10 lg:gap-16 lg:items-end">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-5">
                <Logo className="w-4 h-4 shrink-0" size={16} />
                <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#FF6D1F] uppercase">
                  {name}
                </span>
                <span className="w-[3px] h-[3px] rounded-full bg-[#D8D3C9]" aria-hidden />
                <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
                  {tLeaf('badge')}
                </span>
              </div>
              <h1 className="font-ibm-plex text-4xl sm:text-5xl xl:text-[52px] font-semibold text-[#1A1A1A] tracking-[-1.4px] leading-[1.06] max-w-3xl mb-4">
                {t('hero.title', params)}
              </h1>
              <p className="text-base leading-[26px] text-[#555555] max-w-2xl">
                {t('hero.description', params)}
              </p>
            </div>

            <dl className="w-full lg:w-[340px] shrink-0 bg-[#FAF7F1] border border-[#D8D3C9] rounded">
              {stats.map((stat) => (
                <div
                  key={stat.k}
                  className="flex items-center justify-between gap-4 px-[18px] py-[13px] border-b border-[#E5E2DC] last:border-b-0"
                >
                  <dt className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
                    {stat.k}
                  </dt>
                  <dd className="font-ibm-plex text-[15px] font-semibold text-[#1A1A1A]">{stat.v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {compareRows.length > 0 && (
        <section className="px-4 pb-14">
          <div className="container mx-auto">
            <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
              {tLeaf('compare.eyebrow')}
            </p>
            <h2 className="font-ibm-plex text-[26px] md:text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-3">
              {t('compare.title')}
            </h2>
            <p className="text-[15px] leading-[24px] text-[#555555] max-w-2xl mb-6">{t('compare.intro', params)}</p>
            <div className="overflow-x-auto border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] bg-[#FDFCF9]">
              <table className="w-full min-w-[560px] text-left">
                <thead>
                  <tr className="border-b border-[#D8D3C9] bg-[#FAF7F1]">
                    {(['format', 'pixels', 'ratio', 'use'] as const).map((col) => (
                      <th
                        key={col}
                        scope="col"
                        className="font-mono text-[10px] font-semibold tracking-[1.2px] text-[#8C857D] uppercase px-5 py-3"
                      >
                        {tLeaf(`compare.columns.${col}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {compareRows.map((row) => (
                    <tr key={row.nameKey} className="border-b border-[#E5E2DC] last:border-b-0">
                      <th scope="row" className="px-5 py-3.5 text-[14px] font-semibold text-[#1A1A1A]">
                        {tc(`imageTypes.${row.nameKey}`)}
                      </th>
                      <td className="px-5 py-3.5 font-mono text-[13px] text-[#1A1A1A] whitespace-nowrap">{formatDims(row)}</td>
                      <td className="px-5 py-3.5 font-mono text-[13px] text-[#555555] whitespace-nowrap">{row.aspectRatio}</td>
                      <td className="px-5 py-3.5 text-[13.5px] leading-[20px] text-[#555555]">
                        {t(`compare.use.${row.nameKey}`, params)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      <section className="px-4 pb-16">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {tLeaf('sizesEyebrow', { platform: name })}
          </p>
          <h2 className="font-ibm-plex text-[26px] md:text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-6">
            {tLeaf('sizesTitle', { count: platformSizesData[platform].length })}
          </h2>
          <LeafSizes
            platform={platform}
            cta={{
              title: t('cta.title'),
              prompt: t('cta.prompt'),
              button: tLeaf('ctaButton'),
            }}
          />
        </div>
      </section>

      {/* Which size for what, beside what to check before exporting. */}
      <section className="py-16 px-4 bg-[#FDFCF9]">
        <div className="container mx-auto flex flex-col lg:flex-row gap-12 lg:gap-20">
          <div className="flex-1 min-w-0">
            <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-3">
              {tLeaf('whichEyebrow')}
            </p>
            <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-4">
              {t('which.title')}
            </h2>
            <div className="space-y-4 text-[15px] leading-[25px] text-[#555555]">
              <p>{t('which.paragraph1', params)}</p>
              <p>{t('which.paragraph2', params)}</p>
            </div>
          </div>

          <div className="w-full lg:w-[520px] shrink-0 bg-[#FAF7F1] border border-[#D8D3C9] rounded overflow-hidden self-start">
            <p className="font-mono text-[9.5px] font-semibold tracking-[1.2px] text-[#8C857D] uppercase px-6 pt-4 pb-3.5 border-b border-[#D8D3C9]">
              {tLeaf('tipsLabel')}
            </p>
            {tips.map((tip, idx) => (
              <div
                key={idx}
                className="flex gap-3.5 px-6 py-3.5 border-b border-[#E5E2DC] last:border-b-0"
              >
                <span className="font-mono text-[10.5px] font-semibold tracking-[0.6px] text-[#FF6D1F] pt-0.5">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <p className="flex-1 text-[13.5px] leading-[21px] text-[#1A1A1A]">{tip}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <LeafLinks locale={locale} current={platform} />

      <section className="py-16 px-4 bg-[#FDFCF9]">
        <div className="container mx-auto">
          <div className="flex flex-wrap gap-6 items-end justify-between mb-7">
            <div>
              <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
                {tLeaf('faqEyebrow')}
              </p>
              <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A]">
                {t('faqTitle')}
              </h2>
            </div>
            <Link
              href="/tools/image-size-guide"
              className="inline-flex items-center gap-2 text-[#FF6D1F] font-semibold text-sm hover:gap-3 transition-all"
            >
              {tLeaf('allLink')}
              <ArrowRight className="w-4 h-4" aria-hidden />
            </Link>
          </div>
          <FaqAccordion items={faqs} />
        </div>
      </section>

      <PlatformPages locale={locale} platforms={[platform]} />

      <RelatedTools currentTool="image-size-guide" />
    </ToolLayout>
  );
}
