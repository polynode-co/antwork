'use client';

import { useTranslations } from 'next-intl';
import { ArrowUpRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { StartLink } from '@/components/marketing/start-link';
import { raisedButtonClass } from '@/components/ui/raised-button';
import { blogAnalytics, type BlogCtaContext, type BlogCtaPlacement, type StartCtaPlacement } from '@/lib/analytics';
import { cn } from '@/lib/utils';

/**
 * The product steps the blog post layout adds to every post (#154): the
 * "Do this with your AI" box after the intro, the product links above the
 * related posts, and the tracked start buttons. Each click sends
 * `blog_cta_clicked` with the post's slug, locale and platform, its position
 * and its target, so the clicks can be counted per post.
 */

/** A start button (StartLink) that also sends `blog_cta_clicked`. */
export function BlogStartLink({
  context,
  placement,
  startPlacement,
  label,
  href = '/login',
  className,
}: {
  context: BlogCtaContext;
  placement: BlogCtaPlacement;
  startPlacement: StartCtaPlacement;
  label: string;
  href?: string;
  className: string;
}) {
  return (
    <StartLink
      label={label}
      href={href}
      placement={startPlacement}
      onClick={() => blogAnalytics.ctaClicked(context, placement, href)}
      className={className}
    />
  );
}

/**
 * "Do this with your AI": early in the post, one line on what the reader's AI
 * can do with Antwork for this post's platform, a link to each AI client's
 * page for it, and the start button. Left out of the page's Markdown twin.
 */
export function AiStartBox({
  context,
  platformName,
  clients,
}: {
  context: BlogCtaContext;
  platformName?: string;
  clients: { client: string; href: string; leaf: boolean }[];
}) {
  const t = useTranslations('blogPost.aiBox');
  const [first, second] = clients;
  return (
    <aside
      data-md-skip
      aria-label={t('label')}
      className="my-8 flex flex-col gap-3 rounded-[4px] border-[1.5px] border-ink bg-band px-5 py-5 shadow-[0_3px_0_0_theme(colors.lift)] md:px-6"
    >
      <span className="font-mono text-[11px] font-semibold uppercase tracking-[1.4px] text-flame">{t('label')}</span>
      <p className="m-0 font-ibm-plex text-[18px] font-bold leading-[1.3] text-ink md:text-[20px]">
        {platformName
          ? t('titlePlatform', { first: first.client, second: second.client, platform: platformName })
          : t('title', { first: first.client, second: second.client })}
      </p>
      <p className="m-0 text-[15px] leading-[1.55] text-ink-soft">{t('body')}</p>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5">
        <BlogStartLink
          context={context}
          placement="ai_box_start"
          startPlacement="blog_ai_box"
          label={t('button')}
          className={raisedButtonClass('primary', 'md', 'justify-center text-center')}
        />
        {clients.map((c) => (
          <Link
            key={c.href}
            href={c.href}
            onClick={() => blogAnalytics.ctaClicked(context, 'ai_box_link', c.href)}
            className="inline-flex items-center gap-1 self-start border-b-[1.5px] border-ink pb-0.5 text-[14.5px] font-semibold text-ink hover:text-flame"
          >
            {platformName && c.leaf ? t('linkPlatform', { client: c.client, platform: platformName }) : t('link', { client: c.client })}
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        ))}
      </div>
    </aside>
  );
}

/** The product pages a post leads to, as cards above its related posts. */
export function ProductLinks({
  context,
  title,
  links,
  className,
}: {
  context: BlogCtaContext;
  title: string;
  links: { label: string; sub: string; href: string }[];
  className?: string;
}) {
  if (links.length === 0) return null;
  return (
    <section data-md-skip aria-label={title} className={cn('flex flex-col gap-4', className)}>
      <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[1.4px] text-flame">{title}</h2>
      <div className="grid gap-3 md:grid-cols-3 md:gap-6">
        {links.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            onClick={() => blogAnalytics.ctaClicked(context, 'product_link', l.href)}
            className="group flex flex-col gap-1.5 rounded-[4px] border-[1.5px] border-ink bg-flame-tint px-4 py-4 shadow-[0_3px_0_0_theme(colors.lift)]"
          >
            <span className="flex items-center justify-between gap-2 font-ibm-plex text-[16px] font-semibold leading-[1.3] text-ink group-hover:text-flame">
              {l.label}
              <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden />
            </span>
            <span className="text-[13.5px] leading-[1.45] text-ink-soft">{l.sub}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
