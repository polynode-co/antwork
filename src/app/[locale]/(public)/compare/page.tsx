import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import Image from 'next/image';
import { ArrowRight, ArrowUpRight, Check } from 'lucide-react';
import { getAllComparePosts, COMPETITOR_BILLING, type ComparePost } from '@/lib/compare';
import { PLANS } from '@/lib/billing/entitlements';
import { REPOSITORY_URL } from '@/lib/repository';
import { generatePageMetadata, collectionPageStructuredData, localizedPath, siteConfig } from '@/lib/seo';
import { Link } from '@/i18n/routing';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { StartLink } from '@/components/marketing/start-link';
import { TrackedRepoLink } from '@/components/open-source/tracked-repo-link';
import { StructuredData } from '@/components/seo/structured-data';
import { raisedButtonClass, raisedCardClass } from '@/components/ui/raised-button';

export const revalidate = 3600;

const TITLES = {
  en: 'Hootsuite, Buffer & Sprout Social Alternatives (2026) | Antwork',
  es: 'Alternativas a Hootsuite, Buffer y Sprout Social (2026) | Antwork',
};

const DESCRIPTIONS = {
  en: 'Free and paid alternatives to Hootsuite and Buffer, compared by how each one bills for multiple accounts. Every price links to the vendor’s own pricing page.',
  es: 'Alternativas gratis y de pago a Hootsuite y Buffer, comparadas por cómo cobra cada una por varias cuentas. Cada precio enlaza a la página de precios del proveedor.',
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;

  /*
   * Titled for the query, not for the page's own filing system.
   *
   * "Antwork vs Competitors | Comparison Articles" targeted nothing: nobody
   * types "comparison articles", and the brand half only matches searches for
   * the brand itself. The volume in this category sits on "<tool> alternative" —
   * people leaving a tool they already pay for, who are shopping — so the
   * title names the tools they are leaving.
   */
  return generatePageMetadata({
    locale,
    title: TITLES[locale as keyof typeof TITLES] || TITLES.en,
    description: DESCRIPTIONS[locale as keyof typeof DESCRIPTIONS] || DESCRIPTIONS.en,
    path: '/compare',
  });
}

type Locale = 'en' | 'es';
type L10n = Record<Locale, string>;

/*
 * The hub (antwork.pen, page 06, "Hub - Compare v3"): two card grids and one
 * billing table. Every card is a page in `content/compare/<locale>/`, and its
 * count is that page's own `itemCount` (or the number its title states), so
 * the hub cannot disagree with the article. A card whose page is missing in
 * the current locale is dropped rather than linked to a 404.
 */
const ALTERNATIVES: { slug: string; name: string; mark: string }[] = [
  { slug: 'hootsuite-alternatives', name: 'Hootsuite', mark: 'hootsuite.svg' },
  { slug: 'buffer-alternatives', name: 'Buffer', mark: 'buffer.svg' },
  { slug: 'sprout-social-alternatives', name: 'Sprout Social', mark: 'sprout-social.svg' },
  { slug: 'metricool-alternatives', name: 'Metricool', mark: 'metricool.png' },
  { slug: 'later-alternatives', name: 'Later', mark: 'later.png' },
  { slug: 'agorapulse-alternatives', name: 'Agorapulse', mark: 'agorapulse.svg' },
  { slug: 'postiz-alternatives', name: 'Postiz', mark: 'postiz.svg' },
];

/** The head-to-heads, in the design's order, then Postiz (added after the design). */
const VERSUS: { slug: string; name: string }[] = [
  { slug: 'antwork-vs-hootsuite', name: 'Hootsuite' },
  { slug: 'antwork-vs-sprout-social', name: 'Sprout Social' },
  { slug: 'antwork-vs-buffer', name: 'Buffer' },
  { slug: 'antwork-vs-metricool', name: 'Metricool' },
  { slug: 'antwork-vs-postiz', name: 'Postiz' },
];

const MCP_GUIDES: { slug: string; mark: string; label: L10n }[] = [
  { slug: 'linkedin-mcp-servers', mark: 'linkedin.svg', label: { en: 'LinkedIn MCP servers', es: 'Servidores MCP de LinkedIn' } },
  { slug: 'instagram-mcp-servers', mark: 'instagram.svg', label: { en: 'Instagram MCP servers', es: 'Servidores MCP de Instagram' } },
  { slug: 'facebook-mcp-servers', mark: 'facebook.svg', label: { en: 'Facebook MCP servers', es: 'Servidores MCP de Facebook' } },
  { slug: 'meta-mcp-servers', mark: 'meta.svg', label: { en: 'Meta and Threads MCP servers', es: 'Servidores MCP de Meta y Threads' } },
  { slug: 'youtube-mcp-servers', mark: 'youtube.svg', label: { en: 'YouTube MCP servers', es: 'Servidores MCP de YouTube' } },
  { slug: 'pinterest-mcp-servers', mark: 'pinterest.svg', label: { en: 'Pinterest MCP servers', es: 'Servidores MCP de Pinterest' } },
  { slug: 'x-mcp-servers', mark: 'x.svg', label: { en: 'X (Twitter) MCP servers', es: 'Servidores MCP de X (Twitter)' } },
  { slug: 'tiktok-mcp-servers', mark: 'tiktok.svg', label: { en: 'TikTok MCP servers', es: 'Servidores MCP de TikTok' } },
  { slug: 'social-media-mcp-servers', mark: 'mcp.svg', label: { en: 'Social media MCP servers', es: 'Servidores MCP de redes sociales' } },
  { slug: 'claude-connectors-social-media', mark: 'claude.svg', label: { en: 'Claude connectors', es: 'Conectores de Claude' } },
  { slug: 'chatgpt-plugins-social-media', mark: 'chatgpt.svg', label: { en: 'ChatGPT plugins', es: 'Plugins de ChatGPT' } },
];

const MARKS = '/compare/marks/';

/** The raised card's border and shadow, without the hover lift: for a box that is not itself a link. */
const STATIC_CARD = 'rounded-[4px] border-[1.5px] border-ink shadow-[0_3px_0_0_theme(colors.lift)]';

/** How many tools a page compares: its `itemCount`, else the number its title states. */
function countOf(post: ComparePost | undefined): number | null {
  if (!post) return null;
  if (typeof post.itemCount === 'number') return post.itemCount;
  const m = post.title.match(/\b(\d{1,2})\b/);
  return m ? Number(m[1]) : null;
}

const sum = (ns: (number | null)[]) => ns.reduce<number>((a, n) => a + (n ?? 0), 0);

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-flame">{children}</span>
  );
}

function SectionHead({ eyebrow, title, note }: { eyebrow: string; title: string; note?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between md:gap-6">
      <div className="flex flex-col gap-2">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h2 className="font-ibm-plex font-semibold text-[26px] md:text-[32px] leading-[1.15] tracking-[-0.02em]">{title}</h2>
      </div>
      {note && <span className="font-mono text-[11px] text-ink-muted md:pb-1.5">{note}</span>}
    </div>
  );
}

function Mark({ src, size = 34 }: { src: string; size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-[6px] border border-rule-strong bg-white"
      style={{ width: size, height: size }}
    >
      <Image src={src} alt="" width={Math.round(size * 0.55)} height={Math.round(size * 0.55)} className="object-contain" />
    </span>
  );
}

/** One page in a grid: mark and arrow on top, name and count at the foot. */
function GuideCard({ href, slug, mark, name, count, ariaLabel }: {
  href: string;
  slug: string;
  mark: string;
  name: string;
  count: string | null;
  ariaLabel: string;
}) {
  return (
    <li className="flex">
      <Link
        href={href as never}
        aria-label={ariaLabel}
        data-ph-capture-attribute-compare-card={slug}
        className={raisedCardClass('group flex w-full flex-col justify-between gap-6 md:gap-8 rounded-[4px] p-3.5 md:p-[18px] min-h-[132px] md:min-h-[150px]')}
      >
        <span className="flex items-start justify-between">
          <Mark src={`${MARKS}${mark}`} />
          <ArrowRight className="h-4 w-4 text-ink" aria-hidden />
        </span>
        <span className="flex flex-col gap-1">
          <span className="font-ibm-plex font-semibold text-[15px] md:text-[17px] leading-[1.25]">{name}</span>
          {count && <span className="font-mono text-[10.5px] md:text-[11px] text-ink-muted">{count}</span>}
        </span>
      </Link>
    </li>
  );
}

export default async function ComparePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const lc: Locale = locale === 'es' ? 'es' : 'en';
  const isEs = lc === 'es';

  const posts = await getAllComparePosts(locale);
  const bySlug = new Map(posts.map((p) => [p.slug, p]));
  const has = (slug?: string) => Boolean(slug && bySlug.has(slug));

  const copy = isEs
    ? {
        eyebrow: 'Comparativas',
        title: 'Alternativas a Hootsuite y Buffer: empieza por la factura.',
        lead: (n: number) => `${n} comparativas. Cada precio verificado en la página de precios del propio proveedor.`,
        startFree: 'Empieza gratis',
        altEyebrow: 'Si vienes de',
        altTitle: 'Alternativas a',
        altNote: (tools: number, picks: number) => `${tools} herramientas · ${picks} opciones clasificadas`,
        picks: (n: number) => `${n} opciones`,
        altLabel: (tool: string, n: number | null) => `Alternativas a ${tool}${n ? `: ${n} opciones` : ''}`,
        vsTitle: 'Antwork vs',
        vsLabel: (tool: string) => `Antwork vs ${tool}`,
        mcpEyebrow: 'Conecta tu IA',
        mcpTitle: 'Servidores MCP y conectores de IA',
        mcpNote: (guides: number, servers: number) => `${guides} guías · ${servers} servidores contrastados con su documentación`,
        checked: (n: number) => `${n} revisados`,
        ossTitle: 'Antwork es código abierto',
        ossLink: 'Lee el código en GitHub',
        ossShort: 'Código abierto',
        glance: 'De un vistazo',
        glanceTitle: 'Cómo cobra cada una',
        glanceNote: '↗ = página de precios del proveedor',
        pricesChecked: 'Precios comprobados el {date} en la página de cada proveedor.',
        tool: 'Herramienta',
        billsPer: 'Cobra por',
        perPrefix: 'Por',
        price: 'Precio',
        openSource: 'Código abierto',
        alternatives: 'Alternativas',
        alternativesTo: (tool: string) => `Alternativas a ${tool}`,
        vsAntwork: 'vs Antwork',
        pricing: 'Precios',
        no: 'No',
        us: 'Nosotros',
        postizPer: 'Autoalojado o plan',
        postizPrice: 'Gratis',
        postizUnit: 'si lo alojas tú',
        oursPer: 'Plan',
        oursPrice: 'Gratis',
        oursUnit: `${PLANS.free.accounts} cuentas · Pro ${PLANS.builder.monthlyUsd} $ (${PLANS.builder.accounts}) · Business ${PLANS.business.monthlyUsd} $ (${PLANS.business.accounts})`,
        ctaBody: `Conecta tus cuentas, cuéntale a tu IA lo que viene y aprueba la semana. ${PLANS.free.accounts} cuentas gratis, sin tarjeta.`,
      }
    : {
        eyebrow: 'Compare',
        title: 'Hootsuite and Buffer alternatives: start with the bill.',
        lead: (n: number) => `${n} comparisons. Every price checked against the vendor’s own pricing page.`,
        startFree: 'Start free',
        altEyebrow: 'Switching from',
        altTitle: 'Alternatives to',
        altNote: (tools: number, picks: number) => `${tools} tools · ${picks} picks ranked`,
        picks: (n: number) => `${n} picks`,
        altLabel: (tool: string, n: number | null) => `${tool} alternatives${n ? `: ${n} picks` : ''}`,
        vsTitle: 'Antwork vs',
        vsLabel: (tool: string) => `Antwork vs ${tool}`,
        mcpEyebrow: 'Connecting your AI',
        mcpTitle: 'MCP servers and AI connectors',
        mcpNote: (guides: number, servers: number) => `${guides} guides · ${servers} servers checked against their own docs`,
        checked: (n: number) => `${n} checked`,
        ossTitle: 'Antwork is open source',
        ossLink: 'Read the code on GitHub',
        ossShort: 'Open source',
        glance: 'At a glance',
        glanceTitle: 'How each one bills',
        glanceNote: '↗ = vendor’s own pricing page',
        pricesChecked: 'Prices checked on {date} against each vendor’s own page.',
        tool: 'Tool',
        billsPer: 'Bills per',
        perPrefix: 'Per',
        price: 'Price',
        openSource: 'Open source',
        alternatives: 'Alternatives',
        alternativesTo: (tool: string) => `${tool} alternatives`,
        vsAntwork: 'vs Antwork',
        pricing: 'Pricing',
        no: 'No',
        us: 'Us',
        postizPer: 'Self-host or plan',
        postizPrice: 'Free',
        postizUnit: 'to self-host',
        oursPer: 'Plan',
        oursPrice: 'Free',
        oursUnit: `${PLANS.free.accounts} accounts · $${PLANS.builder.monthlyUsd} Pro (${PLANS.builder.accounts}) · $${PLANS.business.monthlyUsd} Business (${PLANS.business.accounts})`,
        ctaBody: `Connect your accounts, tell your AI what is coming up, approve the week. ${PLANS.free.accounts} accounts free, no card.`,
      };

  const alternatives = ALTERNATIVES.filter((a) => has(a.slug)).map((a) => ({ ...a, count: countOf(bySlug.get(a.slug)) }));
  const versus = VERSUS.filter((v) => has(v.slug));
  const guides = MCP_GUIDES.filter((g) => has(g.slug)).map((g) => ({ ...g, count: countOf(bySlug.get(g.slug)) }));

  /* Our own row is sourced too, from `PLANS` rather than a number typed here:
     a page whose whole point is that pricing claims are sourced cannot write
     its own pricing out by hand. */
  const rows: TableRow[] = [
    ...COMPETITOR_BILLING.map((row) => ({
      name: row.name,
      mark: ALTERNATIVES.find((a) => a.name === row.name)?.mark ?? '',
      per: row.per[lc],
      price: row.price[lc],
      unit: row.unit[lc],
      source: row.source,
      links: [
        ...(has(row.alternatives) ? [{ href: `/compare/${row.alternatives}`, label: copy.alternatives, ariaLabel: copy.alternativesTo(row.name) }] : []),
        ...(has(row.slug) ? [{ href: `/compare/${row.slug}`, label: copy.vsAntwork, ariaLabel: copy.vsLabel(row.name), accent: true }] : []),
      ],
    })),
    {
      name: 'Postiz',
      mark: 'postiz.svg',
      per: copy.postizPer,
      price: copy.postizPrice,
      unit: copy.postizUnit,
      license: 'AGPL-3.0',
      links: [
        ...(has('postiz-alternatives') ? [{ href: '/compare/postiz-alternatives', label: copy.alternatives, ariaLabel: copy.alternativesTo('Postiz') }] : []),
        ...(has('antwork-vs-postiz') ? [{ href: '/compare/antwork-vs-postiz', label: copy.vsAntwork, ariaLabel: copy.vsLabel('Postiz'), accent: true }] : []),
      ],
    },
    {
      name: 'Antwork',
      mark: '',
      per: copy.oursPer,
      price: copy.oursPrice,
      unit: copy.oursUnit,
      license: 'AGPL-3.0',
      links: [{ href: '/pricing', label: copy.pricing, ariaLabel: copy.pricing }],
      ours: true,
    },
  ];

  // The oldest check is the honest one to show: the table is only as fresh as its stalest row.
  const checkedOn = COMPETITOR_BILLING.map((row) => row.checked).sort()[0];
  const checkedLabel = copy.pricesChecked.replace(
    '{date}',
    new Date(`${checkedOn}T12:00:00Z`).toLocaleDateString(isEs ? 'es-ES' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
  );

  const url = `${siteConfig.url}${localizedPath(locale, '/compare')}`;
  const gutter = 'mx-auto w-full max-w-[calc(1200px+2.25rem)] md:max-w-[calc(1200px+5rem)] px-[18px] md:px-10';
  const grid = 'grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4';

  return (
    <div className="bg-paper text-ink min-h-screen">
      <StructuredData
        data={collectionPageStructuredData({
          name: TITLES[lc],
          description: DESCRIPTIONS[lc],
          url,
          locale,
          items: [...alternatives, ...versus, ...guides].map((p) => ({
            name: bySlug.get(p.slug)?.title ?? p.slug,
            url: `${siteConfig.url}${localizedPath(locale, `/compare/${p.slug}`)}`,
          })),
        })}
      />
      <LandingHeader />

      <main>
        <section className={`${gutter} pt-10 md:pt-24 pb-12 md:pb-20 flex flex-col gap-4 md:gap-5`}>
          <Eyebrow>{copy.eyebrow}</Eyebrow>
          <h1 className="font-ibm-plex font-semibold text-[34px] sm:text-[46px] lg:text-[58px] leading-[1.05] tracking-[-0.025em] max-w-[820px]">
            {copy.title}
          </h1>
          <p className="font-sans text-ink-soft text-[15px] md:text-[17px] leading-[1.55] max-w-[620px]">
            {copy.lead(alternatives.length + guides.length)}
          </p>
          <div className="pt-3 md:pt-6">
            <StartLink
              label={copy.startFree}
              placement="compare_hub_hero"
              className={raisedButtonClass('primary', 'lg', 'w-full justify-center sm:w-auto')}
            />
          </div>
        </section>

        {alternatives.length > 0 && (
          <section className={`${gutter} pb-12 md:pb-20 flex flex-col gap-5 md:gap-6`}>
            <SectionHead
              eyebrow={copy.altEyebrow}
              title={copy.altTitle}
              note={copy.altNote(alternatives.length, sum(alternatives.map((a) => a.count)))}
            />
            <ul className={grid}>
              {alternatives.map((a) => (
                <GuideCard
                  key={a.slug}
                  href={`/compare/${a.slug}`}
                  slug={a.slug}
                  mark={a.mark}
                  name={a.name}
                  count={a.count ? copy.picks(a.count) : null}
                  ariaLabel={copy.altLabel(a.name, a.count)}
                />
              ))}
              {versus.length > 0 && (
                <li className={`${STATIC_CARD} flex flex-col gap-2 bg-flame-tint p-3.5 md:p-[18px]`}>
                  <span className="font-ibm-plex font-semibold text-[15px] md:text-[17px]">{copy.vsTitle}</span>
                  <ul className="flex flex-col">
                    {versus.map((v) => (
                      <li key={v.slug} className="border-b border-ink/15 last:border-b-0">
                        <Link
                          href={`/compare/${v.slug}` as never}
                          aria-label={copy.vsLabel(v.name)}
                          data-ph-capture-attribute-compare-card={v.slug}
                          className="flex items-center justify-between gap-2 py-1.5 font-sans text-[12.5px] md:text-[13px] font-medium hover:underline underline-offset-2"
                        >
                          {v.name}
                          <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              )}
            </ul>
          </section>
        )}

        {guides.length > 0 && (
          <section className="bg-band border-y border-rule-strong">
            <div className={`${gutter} py-12 md:py-20 flex flex-col gap-5 md:gap-6`}>
              <SectionHead
                eyebrow={copy.mcpEyebrow}
                title={copy.mcpTitle}
                note={copy.mcpNote(guides.length, sum(guides.map((g) => g.count)))}
              />
              <ul className={grid}>
                {guides.map((g) => (
                  <GuideCard
                    key={g.slug}
                    href={`/compare/${g.slug}`}
                    slug={g.slug}
                    mark={g.mark}
                    name={g.label[lc]}
                    count={g.count ? copy.checked(g.count) : null}
                    ariaLabel={`${g.label[lc]}${g.count ? `: ${copy.checked(g.count)}` : ''}`}
                  />
                ))}
                <li className="flex">
                  <TrackedRepoLink
                    href={REPOSITORY_URL}
                    location="compare_hub_card"
                    ariaLabel={`${copy.ossTitle} (AGPL-3.0): ${copy.ossLink}`}
                    className="group flex w-full flex-col justify-between gap-6 md:gap-8 rounded-[4px] border-[1.5px] border-ink bg-ink p-3.5 md:p-[18px] min-h-[132px] md:min-h-[150px] text-paper shadow-[0_3px_0_0_theme(colors.lift)] transition-[transform,box-shadow] duration-100 hover:-translate-y-[1px] hover:shadow-[0_4px_0_0_theme(colors.lift)]"
                  >
                    <span className="flex items-start justify-between">
                      <span className="flex h-[34px] w-[34px] items-center justify-center rounded-[6px] bg-white/10">
                        <Image src="/logo.svg" alt="" width={22} height={22} />
                      </span>
                      <span className="rounded-[3px] border border-flame px-1.5 py-0.5 font-mono text-[10px] font-semibold text-flame">AGPL-3.0</span>
                    </span>
                    <span className="flex flex-col gap-1">
                      <span className="font-ibm-plex font-semibold text-[15px] md:text-[17px] leading-[1.25]">
                        <span className="sm:hidden">{copy.ossShort}</span>
                        <span className="hidden sm:inline">{copy.ossTitle}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] md:text-[11px] text-paper/70 group-hover:text-paper">
                        <Image src={`${MARKS}github.svg`} alt="" width={12} height={12} className="invert" />
                        <span className="sm:hidden">GitHub</span>
                        <span className="hidden sm:inline">{copy.ossLink}</span>
                        <ArrowUpRight className="h-3 w-3" aria-hidden />
                      </span>
                    </span>
                  </TrackedRepoLink>
                </li>
              </ul>
            </div>
          </section>
        )}

        <section className={`${gutter} py-12 md:py-20 flex flex-col gap-5 md:gap-6`}>
          <SectionHead eyebrow={copy.glance} title={copy.glanceTitle} note={copy.glanceNote} />

          {/* Phones: one card per tool. A five-column table at 390px is a
              sideways scroll nobody finishes. */}
          <ul className={`${STATIC_CARD} bg-paper md:hidden flex flex-col overflow-hidden`}>
            {rows.map((row) => (
              <li
                key={row.name}
                className={`flex flex-col gap-2 px-4 py-3.5 ${row.ours ? 'bg-flame-tint' : 'border-b border-rule'}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <RowName row={row} us={copy.us} />
                  {row.license ? <License text={row.license} /> : (
                    <span className="font-mono text-[10.5px] text-ink-muted">{copy.perPrefix} {row.per.toLowerCase()}</span>
                  )}
                </div>
                <Price row={row} />
                <RowLinks row={row} />
              </li>
            ))}
          </ul>

          <div className={`${STATIC_CARD} bg-paper hidden md:block overflow-hidden`}>
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-rule-strong">
                  {[copy.tool, copy.billsPer, copy.price, copy.openSource].map((h) => (
                    <th key={h} scope="col" className="px-5 py-3 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                      {h}
                    </th>
                  ))}
                  <th scope="col" className="px-5 py-3"><span className="sr-only">{copy.alternatives}</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.name} className={row.ours ? 'bg-flame-tint border-t-[1.5px] border-ink' : 'border-b border-rule last:border-b-0'}>
                    <th scope="row" className="px-5 py-4 align-middle font-normal">
                      <RowName row={row} us={copy.us} />
                    </th>
                    <td className="px-5 py-4 align-middle font-sans text-[13.5px] text-ink-soft">{row.per}</td>
                    <td className="px-5 py-4 align-middle"><Price row={row} /></td>
                    <td className="px-5 py-4 align-middle">
                      {row.license ? <License text={row.license} /> : (
                        <><span className="text-ink-muted" aria-hidden>–</span><span className="sr-only">{copy.no}</span></>
                      )}
                    </td>
                    <td className="px-5 py-4 align-middle">
                      <div className="flex justify-end"><RowLinks row={row} /></div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="font-sans text-[12px] text-ink-muted">{checkedLabel}</p>
        </section>
      </main>

      <LandingFooter cta={{ description: copy.ctaBody, placement: 'compare_hub_end' }} />
    </div>
  );
}

type TableRow = {
  name: string;
  mark: string;
  per: string;
  price: string;
  unit: string;
  source?: string;
  license?: string;
  links: { href: string; label: string; ariaLabel: string; accent?: boolean }[];
  ours?: boolean;
};

function RowName({ row, us }: { row: TableRow; us: string }) {
  return (
    <span className="inline-flex items-center gap-2.5 font-sans text-[14px] font-semibold text-ink">
      {row.ours ? (
        <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[5px] bg-ink">
          <Image src="/logo.svg" alt="" width={18} height={18} />
        </span>
      ) : (
        <Mark src={`${MARKS}${row.mark}`} size={26} />
      )}
      {row.name}
      {row.ours && (
        <span className="rounded-[3px] bg-flame px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-ink">{us}</span>
      )}
    </span>
  );
}

function Price({ row }: { row: TableRow }) {
  const body = (
    <>
      <span className="font-ibm-plex text-[18px] font-semibold text-ink">{row.price}</span>{' '}
      <span className="font-sans text-[12px] text-ink-muted">{row.unit}</span>
    </>
  );
  if (!row.source) return <span>{body}</span>;
  return (
    <a
      href={row.source}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="group inline-flex flex-wrap items-baseline gap-x-1 hover:underline underline-offset-2"
    >
      {body}
      <ArrowUpRight className="h-3 w-3 self-center text-ink-muted group-hover:text-ink" aria-hidden />
    </a>
  );
}

function License({ text }: { text: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold text-ink">
      <Check className="h-3.5 w-3.5 text-ok" aria-hidden />
      {text}
    </span>
  );
}

function RowLinks({ row }: { row: TableRow }) {
  if (row.links.length === 0) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-5 gap-y-1">
      {row.links.map((l) => (
        <Link
          key={l.href}
          href={l.href as never}
          aria-label={l.ariaLabel}
          data-ph-capture-attribute-compare-card={l.href.replace(/^\/compare\//, '').replace(/^\//, '')}
          className={`inline-flex items-center gap-1 font-sans text-[13px] font-semibold hover:underline underline-offset-2 ${l.accent ? 'text-flame' : 'text-ink'}`}
        >
          {l.label}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      ))}
    </span>
  );
}
