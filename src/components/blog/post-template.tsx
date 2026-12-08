import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { ArrowDown, Check, ChevronRight, FlaskConical, Languages, Minus, Plus } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { Anty } from '@/components/brand/anty';
import { raisedButtonClass } from '@/components/ui/raised-button';
import { BlogTableOfContents } from '@/components/blog/blog-table-of-contents';
import { AuthorAvatar, AuthorCard, BYLINE_AUTHOR } from '@/components/blog/article-chrome';
import { GuideRail } from '@/components/blog/guide-rail';
import { FaqHashOpener } from '@/components/blog/faq-hash-opener';
import { BlogCover, TypeBadge, blogEyebrow } from '@/components/blog/post-type';
import { faqAnchor, readingMinutes, slugifyHeading } from '@/lib/article-content';
import type { BlogPost, PostFinding } from '@/lib/blog-shared';
import type { BlogCtaContext } from '@/lib/analytics';
import { BlogStartLink, ProductLinks } from '@/components/blog/post-conversion';
import { SchedulingDemo } from '@/components/blog/scheduling-demo';

/**
 * The blog post page: ONE template with three layouts, picked by the post's
 * `type` (Pencil "Blog post: one template by type"):
 *
 * - `article` (essays, opinion, news, building in public, comparisons): the
 *   classic long-read, key takeaways and a sticky table of contents.
 * - `data` (studies on Antwork's own numbers): the finding first, its stat
 *   blocks and chart under the header, how it was measured, sources last.
 * - `guide` (how-tos, setup, MCP and connector guides): the `##` sections as
 *   numbered steps with a progress rail, a sticky try button, a bottom bar on
 *   phones.
 *
 * The header, cover, author and dates, FAQ, author card, related posts and
 * the end CTA are the same in all three, so the blog reads as one. The body
 * renders through the site's MDX components; only the frame around it moves.
 * One end CTA per post, the button alone: the guide's rail repeats it.
 *
 * Every post also leads to the product (#154): the page puts a "Do this with
 * your AI" box after the intro, this template the short scheduling demo
 * before the FAQ (when the post is about posting and has no demo of its own)
 * and the product links above the related posts. Every one of them sends
 * `blog_cta_clicked`. A post on hold (`CONVERSION_HOLDS`) gets none of them.
 */

export interface PostTemplateProps {
  post: BlogPost;
  locale: string;
  /** The MDX body. */
  body: ReactNode;
  related: BlogPost[];
  /** `##` sections: a guide's steps. */
  steps: { id: string; text: string }[];
  /** External pages the post links to, for a data study's sources. */
  sources: { label: string; href: string }[];
  /** The cover's width / height, when it could be read. */
  coverAspect?: number;
  /** The same post in the other locale, when one was written. */
  translationHref?: string;
  /** Where the post's CTA goes when signed out, and what it says (a topic's `/automate` hub, or /login). */
  cta: { label: string; href?: string };
  /** The post, as the CTAs' click events name it. */
  ctaContext: BlogCtaContext;
  /** The product pages above the related posts; empty for a post on hold. */
  productLinks: { label: string; sub: string; href: string }[];
  /** The short scheduling demo the layout adds, when the post gets one. */
  demo?: { platform: string; line: string };
  publishedLabel: string;
  updatedLabel?: string;
}

const wrap = 'mx-auto w-full max-w-[1200px] px-5 md:px-8 xl:px-0';

export async function PostTemplate(props: PostTemplateProps) {
  const { post, body, related, steps, sources, cta, ctaContext, productLinks, demo } = props;
  const t = await getTranslations('blogPost');
  const tl = await getTranslations('blogListing');
  const tc = await getTranslations('articleCta');
  const type = post.type;

  return (
    <>
      <article className={cn(type === 'guide' && 'pb-20 lg:pb-0')}>
        <PostHeader {...props} />

        {type === 'data' && post.finding && (
          <DataOpener
            finding={post.finding}
            t={t}
            methodAnchor={steps.find((s) => s.id === slugifyHeading(t('howWeMeasured')))?.id}
          />
        )}

        {type === 'article' && (
          <div className={cn(wrap, 'flex pt-10 pb-6 md:pt-16 xl:gap-[72px]')}>
            <aside className="hidden w-[250px] shrink-0 xl:block">
              <div className="sticky top-28">
                <BlogTableOfContents label={t('tableOfContents')} progress />
              </div>
            </aside>
            <div className="min-w-0 max-w-[720px] flex-1" data-article-body>
              {post.tldr && post.tldr.length > 0 && <KeyPoints items={post.tldr} label={t('keyTakeaways')} />}
              <div className="mb-6 xl:hidden">
                <BlogTableOfContents label={t('tableOfContents')} variant="dropdown" />
              </div>
              <div className="[&>*:first-child]:mt-0">{body}</div>
              <PostEnd post={post} t={t} demo={demo} />
            </div>
          </div>
        )}

        {type === 'data' && (
          <div className="mx-auto w-full max-w-[760px] px-5 pt-10 pb-6 md:px-0 md:pt-16" data-article-body>
            {!post.finding && post.tldr && post.tldr.length > 0 && <KeyPoints items={post.tldr} label={t('keyTakeaways')} />}
            <div className="[&>*:first-child]:mt-0">{body}</div>
            {sources.length > 0 && (
              <section className="mt-12 border-t-[1.5px] border-ink pt-5">
                <h2 className={cn(blogEyebrow, 'text-ink')}>{t('sources')}</h2>
                <ol className="mt-3 flex flex-col gap-2.5">
                  {sources.map((s, i) => (
                    <li key={s.href} className="flex gap-3 text-[15px] leading-[1.5] text-ink-soft">
                      <span className="font-mono text-[11px] text-flame">[{i + 1}]</span>
                      <a href={s.href} className="underline decoration-rule-strong underline-offset-2 hover:text-ink" rel="noopener noreferrer" target="_blank">
                        {s.label}
                      </a>
                    </li>
                  ))}
                </ol>
              </section>
            )}
            <PostEnd post={post} t={t} demo={demo} />
          </div>
        )}

        {type === 'guide' && (
          <>
            <style>{GUIDE_STEPS_CSS}</style>
            {post.tldr && post.tldr.length > 0 && (
              <div className={cn(wrap, 'pt-8 md:pt-10')}>
                <div className="flex flex-col gap-4 rounded-[4px] border-[1.5px] border-ink bg-paper p-5 shadow-[0_3px_0_0_theme(colors.lift)] md:flex-row md:gap-8 md:px-7 md:py-6">
                  <h2 className={cn(blogEyebrow, 'w-[160px] shrink-0 text-flame')}>{t('shortAnswer')}</h2>
                  {post.tldr.slice(0, 3).map((item) => (
                    <p key={item} className="flex-1 text-[14.5px] leading-[1.5] text-ink-soft md:border-l md:border-rule-strong md:pl-5">
                      {item}
                    </p>
                  ))}
                </div>
              </div>
            )}
            <div className={cn(wrap, 'flex pt-10 pb-6 md:pt-14 lg:gap-[72px]')}>
              <aside className="w-0 shrink-0 lg:w-[260px]">
                <div className="lg:sticky lg:top-28">
                  <GuideRail steps={steps} cta={cta} ctaContext={ctaContext} />
                </div>
              </aside>
              <div className="min-w-0 flex-1" data-article-body>
                <div className="guide-steps [&>*:first-child]:mt-0">{body}</div>
                <PostEnd post={post} t={t} demo={demo} />
              </div>
            </div>
          </>
        )}
      </article>

      <ProductLinks context={ctaContext} title={t('productLinks.title')} links={productLinks} className={cn(wrap, 'pt-14 md:pt-20')} />

      <Related posts={related} label={t('relatedPosts')} typeLabel={(p) => tl(`types.${p.type}`)} minRead={(m) => tl('minRead', { count: m })} />

      <section className={cn(wrap, 'flex flex-col items-center gap-4 py-16 text-center md:gap-5 md:py-24')}>
        <Anty pose="hello" height={110} />
        <h2 className="max-w-[760px] font-ibm-plex text-[26px] font-bold leading-[1.12] tracking-[-0.6px] text-ink md:text-[40px] md:tracking-[-1px]">{tc('endTitle')}</h2>
        <BlogStartLink
          context={ctaContext}
          placement="end"
          startPlacement="blog_end"
          label={cta.label}
          href={cta.href}
          className={raisedButtonClass('primary', 'lg', 'text-ink justify-center w-full md:w-auto')}
        />
      </section>
    </>
  );
}

type T = Awaited<ReturnType<typeof getTranslations>>;

/**
 * A guide's `##` sections are its steps: each heading gets its number in an
 * orange hexagon. Scoped to the body, so the FAQ heading stays a heading.
 */
const GUIDE_STEPS_CSS = `
.guide-steps { counter-reset: step; }
.guide-steps h2 { counter-increment: step; display: flex; align-items: center; gap: 14px; }
.guide-steps h2::before {
  content: counter(step);
  flex: none; width: 46px; height: 46px; display: inline-flex; align-items: center; justify-content: center;
  font-size: 20px; font-weight: 700; color: #1A1A1A; background: #FF6D1F;
  clip-path: polygon(50% 2%, 93% 27%, 93% 73%, 50% 98%, 7% 73%, 7% 27%);
}
`;

async function PostHeader({ post, locale, steps, coverAspect, translationHref, publishedLabel, updatedLabel }: PostTemplateProps) {
  const t = await getTranslations('blogPost');
  const tl = await getTranslations('blogListing');
  return (
    <header className="border-b-[1.5px] border-ink bg-band">
      <div className={cn(wrap, 'flex flex-col gap-7 pt-6 pb-8 md:pt-12 md:pb-12 lg:flex-row lg:items-center lg:gap-16')}>
        <div className="flex min-w-0 flex-1 flex-col gap-4 md:gap-5">
          <nav aria-label="Breadcrumb" className={cn(blogEyebrow, 'flex flex-wrap items-center gap-2 text-[10.5px] text-ink')}>
            <Link href="/blog" className="hover:text-flame">
              {t('crumbBlog')}
            </Link>
            <ChevronRight className="h-3 w-3 text-ink-warm" aria-hidden />
            <TypeBadge type={post.type} label={tl(`types.${post.type}`)} />
            {post.type === 'guide' && steps.length > 0 && <span>{t('steps', { count: steps.length })}</span>}
            {post.tags[0] && <span className="text-ink-warm">{post.tags[0]}</span>}
          </nav>
          <h1 className="font-ibm-plex text-[30px] font-bold leading-[1.07] tracking-[-0.8px] text-ink text-balance md:text-[50px] md:tracking-[-1.4px]">{post.title}</h1>
          {post.description && <p className="max-w-[760px] text-[16px] leading-[1.5] text-ink-soft md:text-[19px] md:leading-[1.55]">{post.description}</p>}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-rule-strong pt-4 md:justify-start md:gap-8">
            <span className="flex items-center gap-3">
              <AuthorAvatar name={BYLINE_AUTHOR} size={36} className="h-9 w-9 border-[1.5px] border-ink bg-flame-tint" />
              <span className="flex flex-col gap-0.5">
                <span className="text-[14px] font-semibold text-ink">{BYLINE_AUTHOR}</span>
                <span className="font-mono text-[9.5px] uppercase tracking-[1.4px] text-ink-warm">
                  {/* Visible, not only in JSON-LD: a reader (or an answer engine quoting the page) should see how current it is. */}
                  {updatedLabel ? (
                    <time dateTime={post.updated}>{t('updatedFirstPublished', { updated: updatedLabel, published: publishedLabel })}</time>
                  ) : (
                    <time dateTime={post.date}>{publishedLabel}</time>
                  )}{' '}
                  · {t('readTime', { minutes: readingMinutes(post.readingTime) })}
                </span>
              </span>
            </span>
            {translationHref ? (
              <a href={translationHref} hrefLang={locale === 'en' ? 'es' : 'en'} className="inline-flex items-center gap-1.5 border-b-[1.5px] border-ink pb-0.5 text-[14px] font-semibold text-ink">
                <Languages className="h-3.5 w-3.5" aria-hidden />
                {t('readInOther')}
              </a>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[1.4px] text-ink-warm">
                <Languages className="h-3.5 w-3.5" aria-hidden /> {t('onlyThisLanguage')}
              </span>
            )}
          </div>
        </div>
        {post.image && (
          <div className="relative w-full shrink-0 lg:w-[340px]">
            <div aria-hidden className="absolute inset-0 translate-x-2 translate-y-2 rounded-[4px] border-[1.5px] border-ink bg-flame lg:translate-x-3 lg:translate-y-3" />
            <BlogCover
              image={post.image}
              alt={post.title}
              priority
              aspect={coverAspect ?? 1.6}
              className="relative rounded-[4px] border-[1.5px] border-ink"
              sizes="(min-width: 1024px) 340px, 100vw"
            />
          </div>
        )}
      </div>
    </header>
  );
}

function DataOpener({ finding, t, methodAnchor }: { finding: PostFinding; t: T; methodAnchor?: string }) {
  const max = Math.max(1, ...(finding.chart?.bars.map((b) => b.value) ?? [1]));
  return (
    <div className={cn(wrap, 'flex flex-col gap-6 pt-8 md:gap-8 md:pt-12')}>
      <div className="grid overflow-hidden rounded-[4px] border-[1.5px] border-ink bg-paper shadow-[0_5px_0_0_theme(colors.lift)] md:grid-flow-col md:auto-cols-fr">
        <div className="flex flex-col gap-2.5 bg-flame-tint p-5 md:p-8">
          <span className="font-ibm-plex text-[64px] font-bold leading-[0.95] tracking-[-2.5px] text-flame md:text-[84px] md:tracking-[-3px]">{finding.big}</span>
          <span className="text-[14.5px] leading-[1.45] text-ink md:text-[16px]">{finding.line}</span>
        </div>
        {finding.stats?.map((s) => (
          <div key={s.label} className="flex flex-col gap-2.5 border-t-[1.5px] border-ink p-5 md:border-l-[1.5px] md:border-t-0 md:p-8">
            <span className="font-ibm-plex text-[40px] font-bold leading-[0.95] tracking-[-1.5px] text-ink md:text-[72px] md:tracking-[-3px]">{s.value}</span>
            <span className="text-[14.5px] leading-[1.45] text-ink md:text-[16px]">{s.label}</span>
          </div>
        ))}
      </div>
      {finding.chart && (
        <figure className="flex flex-col gap-5 rounded-[4px] border-[1.5px] border-ink bg-paper p-4 md:p-9">
          <figcaption className="flex flex-col gap-1.5">
            <span className="font-ibm-plex text-[17px] font-bold text-ink md:text-[24px]">{finding.chart.title}</span>
            {finding.chart.note && <span className={cn(blogEyebrow, 'text-[9.5px] text-ink-warm md:text-[10px]')}>{finding.chart.note}</span>}
          </figcaption>
          <div
            className="flex h-[200px] w-full items-end justify-between gap-1.5 md:h-[340px] md:gap-2.5"
            role="img"
            aria-label={`${finding.chart.title}: ${finding.chart.bars.map((b) => `${b.label} ${b.value}`).join(', ')}`}
            data-md-text={`${finding.chart.bars.map((b) => `${b.label} ${b.value}`).join(', ')}.`}
          >
            {finding.chart.bars.map((b) => (
              <div key={b.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
                <span className={cn('font-mono text-[11px] font-bold md:text-[13px]', b.highlight ? 'text-flame' : 'text-ink')}>{b.value}</span>
                <span
                  className={cn('w-full rounded-t-[3px] border-[1.5px] border-ink', b.highlight ? 'bg-flame' : 'bg-[#E9E4DA]')}
                  style={{ height: `${Math.round((b.value / max) * 78)}%` }}
                />
                <span className={cn('font-mono text-[9px] uppercase tracking-[1px] md:text-[10.5px]', b.highlight ? 'font-semibold text-ink' : 'text-ink-warm')}>{b.label}</span>
              </div>
            ))}
          </div>
        </figure>
      )}
      {finding.method && (
        <div className="flex flex-col gap-4 rounded-[4px] bg-[#1C1B19] p-5 md:flex-row md:items-center md:gap-5 md:px-[26px] md:py-[22px]">
          <span aria-hidden className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-full bg-flame md:flex">
            <FlaskConical className="h-5 w-5 text-ink" />
          </span>
          <span className="flex flex-1 flex-col gap-1.5">
            <span className={cn(blogEyebrow, 'text-flame')}>{t('howWeMeasured')}</span>
            <span className="text-[14.5px] leading-[1.55] text-[#EDEAE4] md:text-[16px]">{finding.method}</span>
          </span>
          {methodAnchor && (
            <a href={`#${methodAnchor}`} className="inline-flex shrink-0 items-center gap-1.5 self-start border-b-[1.5px] border-[#EDEAE4] pb-0.5 text-[15px] font-semibold text-[#EDEAE4] md:self-auto">
              {t('fullMethod')} <ArrowDown className="h-4 w-4" aria-hidden />
            </a>
          )}
        </div>
      )}
    </div>
  );
}

function KeyPoints({ items, label }: { items: string[]; label: string }) {
  return (
    <div className="mb-8 rounded-[4px] border-[1.5px] border-ink bg-band px-5 py-5 shadow-[0_3px_0_0_theme(colors.lift)] md:px-6">
      <h2 className={cn(blogEyebrow, 'text-ink')}>{label}</h2>
      <ul className="mt-3.5 flex flex-col gap-2.5">
        {items.map((item) => (
          <li key={item} className="flex gap-3 text-[15px] leading-[1.6] text-ink">
            <Check className="mt-1 h-4 w-4 shrink-0 text-flame" aria-hidden />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The layout's short scheduling demo, the FAQ (each answer anchored, so a question can link to it) and the author card. */
function PostEnd({ post, t, demo }: { post: BlogPost; t: T; demo?: { platform: string; line: string } }) {
  return (
    <>
      {demo && <SchedulingDemo variant="short" platform={demo.platform} line={demo.line} />}
      {post.faqs && post.faqs.length > 0 && (
        <section id="faq" data-toc-label={t('faqToc')} className="mt-12 scroll-mt-24">
          <FaqHashOpener />
          <h2 className="mb-5 font-ibm-plex text-[24px] font-bold tracking-[-0.5px] text-ink md:text-[30px]">{post.faqTitle ?? t('faqTitle')}</h2>
          <div className="border-t-[1.5px] border-ink">
            {post.faqs.map((f, i) => (
              <details key={f.question} id={faqAnchor(f.question)} open={i === 0} className="group scroll-mt-28 border-b border-rule-strong py-[18px]">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-ibm-plex text-[16.5px] font-semibold leading-[1.3] text-ink md:text-[18px] [&::-webkit-details-marker]:hidden">
                  <h3>{f.question}</h3>
                  <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-[1.5px] border-ink group-open:bg-flame">
                    <Plus className="h-3.5 w-3.5 group-open:hidden" />
                    <Minus className="hidden h-3.5 w-3.5 group-open:block" />
                  </span>
                </summary>
                <p className="mt-2.5 text-[15.5px] leading-[1.6] text-ink-soft md:text-[16px]">{f.answer}</p>
              </details>
            ))}
          </div>
        </section>
      )}
      <AuthorCard author={BYLINE_AUTHOR} title={t('writtenBy', { name: BYLINE_AUTHOR })} bio={t('authorBio')} />
    </>
  );
}

function Related({
  posts,
  label,
  typeLabel,
  minRead,
}: {
  posts: BlogPost[];
  label: string;
  typeLabel: (p: BlogPost) => string;
  minRead: (minutes: number) => string;
}) {
  if (posts.length === 0) return null;
  return (
    <section className={cn(wrap, 'flex flex-col gap-6 pt-14 md:pt-20')}>
      <h2 className="border-b-[1.5px] border-ink pb-3 font-ibm-plex text-[22px] font-bold text-ink md:text-[28px]">{label}</h2>
      <div className="grid gap-4 md:grid-cols-3 md:gap-6">
        {posts.map((p) => (
          <Link
            key={p.slug}
            href={`/blog/${p.slug}`}
            className="group flex gap-3 overflow-hidden border-b border-rule pb-3 md:flex-col md:gap-0 md:rounded-[4px] md:border-[1.5px] md:border-ink md:bg-paper md:pb-0 md:shadow-[0_3px_0_0_theme(colors.lift)]"
          >
            <BlogCover image={p.image} className="h-16 w-16 shrink-0 rounded-[4px] border-[1.5px] border-ink md:h-[170px] md:w-full md:rounded-none md:border-0 md:border-b-[1.5px]" sizes="(min-width: 768px) 400px, 64px" />
            <span className="flex flex-col gap-2 md:p-4">
              <span className="flex items-center gap-2">
                <TypeBadge type={p.type} label={typeLabel(p)} />
                <span className={cn(blogEyebrow, 'hidden text-[10px] text-ink-warm md:inline')}>{minRead(readingMinutes(p.readingTime))}</span>
              </span>
              <span className="font-ibm-plex text-[14.5px] font-semibold leading-[1.28] text-ink group-hover:text-flame md:text-[17px]">{p.title}</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
