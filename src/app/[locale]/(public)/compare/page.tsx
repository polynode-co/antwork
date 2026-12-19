import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import Image from 'next/image';
import { ArrowRight } from 'lucide-react';
import { getAllComparePosts, COMPETITOR_BILLING, type ComparePost } from '@/lib/compare';
import { PLANS } from '@/lib/billing/entitlements';
import { generatePageMetadata } from '@/lib/seo';
import { Link } from '@/i18n/routing';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { raisedCardClass } from '@/components/ui/raised-button';

export const revalidate = 3600;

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
   * title names the tools they are leaving. That is also what the page
   * honestly contains: four alternatives, each with its billing model.
   */
  const titles = {
    en: 'Hootsuite, Buffer & Sprout Social Alternatives (2026) | Antwork',
    es: 'Alternativas a Hootsuite, Buffer y Sprout Social (2026) | Antwork',
  };

  const descriptions = {
    en: 'Free and paid alternatives to Hootsuite and Buffer, compared by how each one bills for multiple accounts. Every price links to the vendor’s own pricing page.',
    es: 'Alternativas gratis y de pago a Hootsuite y Buffer, comparadas por cómo cobra cada una por varias cuentas. Cada precio enlaza a la página de precios del proveedor.',
  };

  return generatePageMetadata({
    locale,
    title: titles[locale as keyof typeof titles] || titles.en,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/compare',
  });
}

type Locale = 'en' | 'es';
type L10n = Record<Locale, string>;

/*
 * The tools someone might be leaving, in the order the billing table lists
 * them, plus Postiz, which has an alternatives page but no head-to-head. Each
 * tile links only to pages that exist in the current locale, so a missing
 * translation hides a link rather than 404ing it.
 */
const TOOLS: {
  name: string;
  logo: string;
  billingSlug?: string;
  alternatives?: string;
  vs?: string;
  /** For a tool with no sourced price: what it is, not what it costs. */
  kind?: L10n;
}[] = [
  { name: 'Hootsuite', logo: '/compare/logos/hootsuite.png', billingSlug: 'antwork-vs-hootsuite', alternatives: 'hootsuite-alternatives', vs: 'antwork-vs-hootsuite' },
  { name: 'Sprout Social', logo: '/compare/logos/sprout-social.png', billingSlug: 'antwork-vs-sprout-social', alternatives: 'sprout-social-alternatives', vs: 'antwork-vs-sprout-social' },
  { name: 'Buffer', logo: '/compare/logos/buffer.png', billingSlug: 'antwork-vs-buffer', alternatives: 'buffer-alternatives', vs: 'antwork-vs-buffer' },
  { name: 'Metricool', logo: '/compare/logos/metricool.jpg', billingSlug: 'antwork-vs-metricool', alternatives: 'metricool-alternatives', vs: 'antwork-vs-metricool' },
  { name: 'Postiz', logo: '/compare/logos/postiz.png', alternatives: 'postiz-alternatives', kind: { en: 'Open source', es: 'Código abierto' } },
];

const MCP_SLUGS = ['linkedin-mcp-servers', 'instagram-mcp-servers', 'facebook-mcp-servers', 'meta-mcp-servers', 'social-media-mcp-servers', 'claude-connectors-social-media', 'chatgpt-plugins-social-media', 'youtube-mcp-servers', 'pinterest-mcp-servers', 'x-mcp-servers', 'tiktok-mcp-servers'] as const;

const JUMP: { slug: string; label: L10n; unit: L10n }[] = [
  { slug: 'hootsuite-alternatives', label: { en: 'Hootsuite alternatives', es: 'Alternativas a Hootsuite' }, unit: { en: 'picks', es: 'opciones' } },
  { slug: 'buffer-alternatives', label: { en: 'Buffer alternatives', es: 'Alternativas a Buffer' }, unit: { en: 'picks', es: 'opciones' } },
  { slug: 'postiz-alternatives', label: { en: 'Postiz alternatives', es: 'Alternativas a Postiz' }, unit: { en: 'picks', es: 'opciones' } },
  { slug: 'sprout-social-alternatives', label: { en: 'Sprout Social alternatives', es: 'Alternativas a Sprout Social' }, unit: { en: 'picks', es: 'opciones' } },
  { slug: 'metricool-alternatives', label: { en: 'Metricool alternatives', es: 'Alternativas a Metricool' }, unit: { en: 'picks', es: 'opciones' } },
  { slug: 'later-alternatives', label: { en: 'Later alternatives', es: 'Alternativas a Later' }, unit: { en: 'picks', es: 'opciones' } },
  { slug: 'agorapulse-alternatives', label: { en: 'Agorapulse alternatives', es: 'Alternativas a Agorapulse' }, unit: { en: 'picks', es: 'opciones' } },
  { slug: 'linkedin-mcp-servers', label: { en: 'LinkedIn MCP servers', es: 'Servidores MCP de LinkedIn' }, unit: { en: 'checked', es: 'revisados' } },
  { slug: 'instagram-mcp-servers', label: { en: 'Instagram MCP servers', es: 'Servidores MCP de Instagram' }, unit: { en: 'checked', es: 'revisados' } },
  { slug: 'facebook-mcp-servers', label: { en: 'Facebook MCP servers', es: 'Servidores MCP de Facebook' }, unit: { en: 'checked', es: 'revisados' } },
  { slug: 'meta-mcp-servers', label: { en: 'Meta and Threads MCP servers', es: 'Servidores MCP de Meta y Threads' }, unit: { en: 'checked', es: 'revisados' } },
  { slug: 'youtube-mcp-servers', label: { en: 'YouTube MCP servers', es: 'Servidores MCP de YouTube' }, unit: { en: 'checked', es: 'revisados' } },
  { slug: 'pinterest-mcp-servers', label: { en: 'Pinterest MCP servers', es: 'Servidores MCP de Pinterest' }, unit: { en: 'checked', es: 'revisados' } },
  { slug: 'x-mcp-servers', label: { en: 'X (Twitter) MCP servers', es: 'Servidores MCP de X (Twitter)' }, unit: { en: 'checked', es: 'revisados' } },
  { slug: 'tiktok-mcp-servers', label: { en: 'TikTok MCP servers', es: 'Servidores MCP de TikTok' }, unit: { en: 'checked', es: 'revisados' } },
  { slug: 'social-media-mcp-servers', label: { en: 'Social media MCP servers', es: 'Servidores MCP de redes sociales' }, unit: { en: 'checked', es: 'revisados' } },
  { slug: 'claude-connectors-social-media', label: { en: 'Claude connectors for social media', es: 'Conectores de Claude para redes sociales' }, unit: { en: 'checked', es: 'revisados' } },
  { slug: 'chatgpt-plugins-social-media', label: { en: 'ChatGPT plugins for social media', es: 'Plugins de ChatGPT para redes sociales' }, unit: { en: 'checked', es: 'revisados' } },
];

/** The count a roundup's own title states ("9 Best…", "…12 Compared"). Read
 *  from the title so the hub can never disagree with the article. */
function countInTitle(post: ComparePost | undefined): number | null {
  const m = post?.title.match(/\b(\d{1,2})\b/);
  return m ? Number(m[1]) : null;
}

/** "Per seat, $99–399/user/mo" → ["Per seat", "$99–399/user/mo"]. */
function splitBilling(text: string): [string, string] {
  const i = text.indexOf(',');
  return i === -1 ? [text, ''] : [text.slice(0, i), text.slice(i + 1).trim()];
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-flame">
      {children}
    </span>
  );
}

function ArrowLink({ href, children, accent = false }: { href: string; children: React.ReactNode; accent?: boolean }) {
  return (
    <Link
      href={href as never}
      className={`inline-flex items-center gap-1.5 font-sans text-[13.5px] font-semibold hover:underline underline-offset-2 ${accent ? 'text-flame' : 'text-ink'}`}
    >
      {children}
      <ArrowRight className="w-3.5 h-3.5" aria-hidden />
    </Link>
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
        lead: 'Cómo cobra cada herramienta de gestión de redes sociales, en qué destaca y dónde encaja Antwork. Cada precio enlaza a la página de precios del propio proveedor.',
        jump: 'Ir a',
        switching: 'Si vienes de',
        switchingTitle: 'Elige la herramienta que usas hoy',
        sourced: 'Precios de la página de precios de cada proveedor',
        bills: 'Cobra',
        alternatives: 'Alternativas a {tool}',
        vs: '{tool} vs Antwork',
        leaving: '¿Dejas Hootsuite o Buffer? Lee',
        or: 'o',
        leavingTail: ', con cada precio verificado en la web del proveedor.',
        best: (n: number | null, tool: string) => (n ? `las ${n} mejores alternativas a ${tool}` : `las mejores alternativas a ${tool}`),
        mcpEyebrow: 'Conecta tu IA',
        mcpTitle: 'Servidores MCP, comparados',
        mcpLead: 'Qué servidores existen para publicar desde Claude, ChatGPT o Cursor, contrastados con la documentación de cada uno.',
        compared: 'comparados',
        read: 'Leer la comparativa',
        glance: 'De un vistazo',
        glanceTitle: 'Cómo cobra cada una',
        checked: 'Precios comprobados el {date} en la página de cada proveedor.',
        tool: 'Herramienta',
        billing: 'Cómo factura',
        source: 'Fuente',
        readShort: 'Ver',
        us: 'Nosotros',
      }
    : {
        eyebrow: 'Compare',
        title: 'Hootsuite and Buffer alternatives: start with the bill.',
        lead: 'How the main social media tools charge, what each one is good at, and where Antwork fits. Every price links to the vendor’s own pricing page.',
        jump: 'Jump to',
        switching: 'Switching from',
        switchingTitle: 'Pick the tool you use today',
        sourced: 'Prices from each vendor’s own pricing page',
        bills: 'Bills',
        alternatives: '{tool} alternatives',
        vs: '{tool} vs Antwork',
        leaving: 'Leaving Hootsuite or Buffer? Read',
        or: 'or',
        leavingTail: ', each price checked against the vendor’s own page.',
        best: (n: number | null, tool: string) => (n ? `the ${n} best ${tool} alternatives` : `the best ${tool} alternatives`),
        mcpEyebrow: 'Connecting your AI',
        mcpTitle: 'MCP servers, compared',
        mcpLead: 'Which servers exist for posting from Claude, ChatGPT or Cursor, checked against each one’s own docs.',
        compared: 'compared',
        read: 'Read the comparison',
        glance: 'At a glance',
        glanceTitle: 'How each one bills',
        checked: 'Prices checked on {date} against each vendor’s own page.',
        tool: 'Tool',
        billing: 'How it bills',
        source: 'Source',
        readShort: 'Read',
        us: 'Us',
      };

  /* Our own row is sourced too, from `PLANS` rather than a number typed here:
     it said "per workspace" for as long as the old constant said 2, which is
     the failure mode of writing your own pricing out by hand on a page whose
     whole point is that pricing claims are sourced. */
  const oursBilling = isEs
    ? `Por plan. Free: ${PLANS.free.accounts} cuentas y ${PLANS.free.postsPerMonth} posts al mes. Pro: ${PLANS.builder.monthlyUsd} $/mes, ${PLANS.builder.accounts} cuentas. Business: ${PLANS.business.monthlyUsd} $/mes, ${PLANS.business.accounts} cuentas`
    : `Per plan. Free: ${PLANS.free.accounts} accounts, ${PLANS.free.postsPerMonth} posts/mo. Pro: $${PLANS.builder.monthlyUsd}/mo, ${PLANS.builder.accounts} accounts. Business: $${PLANS.business.monthlyUsd}/mo, ${PLANS.business.accounts} accounts`;

  const billingRows = [
    ...COMPETITOR_BILLING.map((row) => ({
      name: row.name,
      billing: row.billing[lc],
      source: row.source,
      sourceLabel: new URL(row.source).hostname.replace(/^www\./, ''),
      href: has(row.slug) ? `/compare/${row.slug}` : null,
      ours: false,
    })),
    { name: 'Antwork', billing: oursBilling, source: '/pricing', sourceLabel: 'antwork.io', href: null, ours: true },
  ];

  // The oldest check is the honest one to show: the table is only as fresh as its stalest row.
  const checkedOn = COMPETITOR_BILLING.map((row) => row.checked).sort()[0];
  const checkedLabel = copy.checked.replace(
    '{date}',
    new Date(`${checkedOn}T12:00:00Z`).toLocaleDateString(isEs ? 'es-ES' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
  );

  const jump = JUMP.filter((j) => has(j.slug));
  const leavingLinks = (['Hootsuite', 'Buffer'] as const)
    .map((tool) => ({ slug: `${tool.toLowerCase()}-alternatives`, tool }))
    .filter((l) => has(l.slug))
    .map((l) => ({ slug: l.slug, label: copy.best(countInTitle(bySlug.get(l.slug)), l.tool) }));
  const mcpPosts = MCP_SLUGS.map((s) => bySlug.get(s)).filter((p): p is ComparePost => Boolean(p));
  const gutter = 'mx-auto w-full max-w-[calc(1200px+2.25rem)] md:max-w-[calc(1200px+5rem)] px-[18px] md:px-10';

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <main>
        {/* Hero: the claim on the left, the five routes people actually search for on the right. */}
        <section className={`${gutter} pt-12 md:pt-20 pb-10 md:pb-14 grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-end`}>
          <div className="flex flex-col gap-4 md:gap-5">
            <Eyebrow>{copy.eyebrow}</Eyebrow>
            <h1 className="font-ibm-plex font-semibold text-[34px] sm:text-[46px] lg:text-[58px] leading-[1.05] tracking-[-0.025em] max-w-[820px]">
              {copy.title}
            </h1>
            <p className="font-sans text-ink-soft text-[15px] md:text-[17px] leading-[1.55] max-w-[620px]">{copy.lead}</p>
            {/* A search for "alternatives to Hootsuite or Buffer" can land on
                this hub rather than on the two roundups that answer it. A
                sentence with the query's own words as anchors, visible at every
                width, tells Google which URL answers it; the jump list alone is desktop-only and says
                "Buffer alternatives" without the context around it. */}
            {leavingLinks.length > 0 && (
              <p className="font-sans text-ink text-[15px] md:text-[17px] leading-[1.55] max-w-[620px]">
                {copy.leaving}{' '}
                {leavingLinks.map((l, i) => (
                  <React.Fragment key={l.slug}>
                    {i > 0 && ` ${copy.or} `}
                    <Link href={`/compare/${l.slug}` as never} className="font-semibold underline decoration-flame underline-offset-4 hover:text-flame">
                      {l.label}
                    </Link>
                  </React.Fragment>
                ))}
                {copy.leavingTail}
              </p>
            )}
          </div>
          {jump.length > 0 && (
            <nav aria-label={copy.jump} className={raisedCardClass('hidden lg:flex flex-col overflow-hidden')}>
              <span className="px-[18px] py-3 bg-band border-b-[1.5px] border-ink font-mono text-[10px] font-semibold uppercase tracking-[0.13em]">
                {copy.jump}
              </span>
              {jump.map((j) => {
                const n = countInTitle(bySlug.get(j.slug));
                return (
                  <Link
                    key={j.slug}
                    href={`/compare/${j.slug}` as never}
                    className="group flex items-center gap-2.5 px-[18px] py-3 border-b border-rule last:border-b-0 hover:bg-band transition-colors"
                  >
                    <span className="flex-1 font-sans text-[14px] font-semibold">{j.label[lc]}</span>
                    {n && <span className="font-mono text-[11px] text-ink-muted">{n} {j.unit[lc]}</span>}
                    <ArrowRight className="w-3.5 h-3.5 text-ink-soft group-hover:text-ink" aria-hidden />
                  </Link>
                );
              })}
            </nav>
          )}
          {/* Phones get the same routes as chips, so they sit above the fold. */}
          {jump.length > 0 && (
            <div className="flex flex-wrap gap-2 lg:hidden">
              {jump.map((j) => (
                <Link
                  key={j.slug}
                  href={`/compare/${j.slug}` as never}
                  className="px-3 py-1.5 rounded-full border border-rule-strong bg-paper font-sans text-[12.5px] font-semibold text-ink-soft"
                >
                  {j.label[lc]}
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Switching from */}
        <section className={`${gutter} pb-12 md:pb-16 flex flex-col gap-5 md:gap-6`}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-2">
              <Eyebrow>{copy.switching}</Eyebrow>
              <h2 className="font-ibm-plex font-semibold text-[24px] md:text-[32px] tracking-[-0.02em]">{copy.switchingTitle}</h2>
            </div>
            <span className="font-mono text-[11.5px] text-ink-muted">{copy.sourced}</span>
          </div>
          <ul className={raisedCardClass('md:hidden flex flex-col overflow-hidden')}>
            {TOOLS.map((tool) => (
              <ToolRow key={tool.name} tool={tool} lc={lc} has={has} copy={copy} />
            ))}
          </ul>
          <ul className="hidden md:grid grid-cols-3 lg:grid-cols-5 gap-4">
            {TOOLS.map((tool) => (
              <ToolTile key={tool.name} tool={tool} lc={lc} has={has} copy={copy} />
            ))}
          </ul>
        </section>

        {/* MCP servers: the highest-intent comparisons, given their own band. */}
        {mcpPosts.length > 0 && (
          <section className="bg-band border-y border-rule-strong">
            <div className={`${gutter} py-10 md:py-16 flex flex-col gap-5 md:gap-6`}>
              <div className="flex flex-col gap-2">
                <Eyebrow>{copy.mcpEyebrow}</Eyebrow>
                <h2 className="font-ibm-plex font-semibold text-[24px] md:text-[32px] tracking-[-0.02em]">{copy.mcpTitle}</h2>
                <p className="font-sans text-ink-soft text-[14px] md:text-[15px] leading-[1.5] max-w-[640px]">{copy.mcpLead}</p>
              </div>
              <div className="grid gap-4 md:gap-5 md:grid-cols-2">
                {mcpPosts.map((post) => {
                  const n = countInTitle(post);
                  return (
                    <article key={post.slug} className={raisedCardClass('flex flex-col overflow-hidden')}>
                      <div className="flex flex-col gap-2 px-5 md:px-6 pt-5 pb-4">
                        {n && (
                          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-flame">
                            {n} {copy.compared}
                          </span>
                        )}
                        <h3 className="font-ibm-plex font-semibold text-[18px] md:text-[21px] leading-[1.25]">
                          <Link href={`/compare/${post.slug}` as never} className="hover:underline underline-offset-2">
                            {post.title}
                          </Link>
                        </h3>
                      </div>
                      {post.tldr?.[0] && (
                        <p className="px-5 md:px-6 py-4 border-t border-rule-strong font-sans text-[13.5px] leading-[1.55] text-ink-soft">
                          {post.tldr[0]}
                        </p>
                      )}
                      <div className="mt-auto px-5 md:px-6 py-4 border-t border-rule">
                        <ArrowLink href={`/compare/${post.slug}`}>{copy.read}</ArrowLink>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* At a glance */}
        <section className={`${gutter} py-12 md:py-16 flex flex-col gap-5 md:gap-6`}>
          <div className="flex flex-col gap-2">
            <Eyebrow>{copy.glance}</Eyebrow>
            <h2 className="font-ibm-plex font-semibold text-[24px] md:text-[32px] tracking-[-0.02em]">{copy.glanceTitle}</h2>
          </div>

          {/* Phones: one card per tool. A four-column table of prose at 390px
              is a sideways scroll nobody finishes. */}
          <ul className={raisedCardClass('md:hidden flex flex-col overflow-hidden')}>
            {billingRows.map((row) => (
              <li
                key={row.name}
                className={`flex flex-col gap-1 px-4 py-3 ${row.ours ? 'bg-flame-tint border-l-[3px] border-flame' : 'border-b border-rule'}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="font-sans text-[14px] font-semibold">{row.name}</span>
                  <a href={row.source} className="font-mono text-[11px] text-ink-muted underline underline-offset-2" {...(row.ours ? {} : { target: '_blank', rel: 'noopener noreferrer nofollow' })}>
                    {row.sourceLabel}
                  </a>
                </div>
                <span className="font-sans text-[13px] leading-[1.45] text-ink-soft">{row.billing}</span>
              </li>
            ))}
          </ul>

          <div className={raisedCardClass('hidden md:block overflow-hidden')}>
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-band border-b-[1.5px] border-ink">
                  {[copy.tool, copy.billing, copy.source, ''].map((h, i) => (
                    <th key={i} scope="col" className="px-5 py-3 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {billingRows.map((row) => (
                  <tr key={row.name} className={row.ours ? 'bg-flame-tint' : 'border-b border-rule'}>
                    <th scope="row" className={`px-5 py-3.5 align-top font-sans text-[14.5px] font-semibold ${row.ours ? 'border-l-[3px] border-flame' : ''}`}>
                      <span className="inline-flex items-center gap-2">
                        {row.name}
                        {row.ours && (
                          <span className="px-1.5 py-0.5 rounded-[3px] bg-flame font-mono text-[9px] font-bold uppercase text-ink">{copy.us}</span>
                        )}
                      </span>
                    </th>
                    <td className="px-5 py-3.5 align-top font-sans text-[14px] leading-[1.5] text-ink-soft">{row.billing}</td>
                    <td className="px-5 py-3.5 align-top font-sans text-[13px]">
                      {row.ours ? (
                        <Link href="/pricing" className="text-ink-muted underline underline-offset-2 hover:text-ink">{row.sourceLabel}</Link>
                      ) : (
                        <a href={row.source} target="_blank" rel="noopener noreferrer nofollow" className="text-ink-muted underline underline-offset-2 hover:text-ink">
                          {row.sourceLabel}
                        </a>
                      )}
                    </td>
                    <td className="px-5 py-3.5 align-top text-right">
                      {row.href && <ArrowLink href={row.href}>{copy.readShort}</ArrowLink>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="font-sans text-[12px] text-ink-muted">{checkedLabel}</p>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}

type Copy = { bills: string; alternatives: string; vs: string };

/** Anchor text that names the tool ("Buffer alternatives"), not a bare "Alternatives". */
const withTool = (template: string, tool: Tool) => template.replace('{tool}', tool.name);
type Tool = (typeof TOOLS)[number];

function billingFor(tool: Tool, lc: Locale): [string, string] {
  const row = COMPETITOR_BILLING.find((r) => r.slug === tool.billingSlug);
  if (row) return splitBilling(row.billing[lc]);
  return [tool.kind?.[lc] ?? '', ''];
}

function ToolLinks({ tool, has, copy }: { tool: Tool; has: (s?: string) => boolean; copy: Copy }) {
  return (
    <>
      {has(tool.alternatives) && <ArrowLink href={`/compare/${tool.alternatives}`}>{withTool(copy.alternatives, tool)}</ArrowLink>}
      {has(tool.vs) && <ArrowLink href={`/compare/${tool.vs}`} accent>{withTool(copy.vs, tool)}</ArrowLink>}
    </>
  );
}

function Logo({ tool, size }: { tool: Tool; size: number }) {
  return (
    <span className="flex shrink-0 items-center justify-center rounded-[6px] bg-white border border-rule-strong" style={{ width: size + 10, height: size + 10 }}>
      <Image src={tool.logo} alt="" width={size} height={size} className="object-contain rounded-[3px]" />
    </span>
  );
}

function ToolTile({ tool, lc, has, copy }: { tool: Tool; lc: Locale; has: (s?: string) => boolean; copy: Copy }) {
  const [model, price] = billingFor(tool, lc);
  return (
    <li className={raisedCardClass('flex flex-col overflow-hidden')}>
      <div className="flex flex-1 flex-col gap-2.5 px-[18px] pt-[18px] pb-3.5">
        <Logo tool={tool} size={30} />
        <h3 className="font-ibm-plex font-semibold text-[18px]">{tool.name}</h3>
        <div className="flex flex-col gap-0.5">
          {price && (
            <span className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
              {copy.bills} {model.replace(/^(Per|Por)\s/i, (m) => m.toLowerCase())}
            </span>
          )}
          <span className="font-sans text-[13px] text-ink-soft">{price || model}</span>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 px-[18px] py-3 bg-band border-t border-rule-strong">
        <ToolLinks tool={tool} has={has} copy={copy} />
      </div>
    </li>
  );
}

function ToolRow({ tool, lc, has, copy }: { tool: Tool; lc: Locale; has: (s?: string) => boolean; copy: Copy }) {
  const [model, price] = billingFor(tool, lc);
  return (
    <li className="flex gap-3 px-3.5 py-3 border-b border-rule last:border-b-0">
      <Logo tool={tool} size={24} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="font-ibm-plex font-semibold text-[15px]">{tool.name}</span>
        <span className="font-sans text-[12px] text-ink-muted">{price ? `${model} · ${price}` : model}</span>
        <div className="flex flex-wrap gap-x-3.5 pt-1">
          <ToolLinks tool={tool} has={has} copy={copy} />
        </div>
      </div>
    </li>
  );
}
