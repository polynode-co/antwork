'use client';

import { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { ArrowRight, MessageCircleQuestion, Search, X } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { Anty } from '@/components/brand/anty';
import { POST_TYPES, type PostType } from '@/lib/blog-shared';
import { TypeBadge, TypeIcon, blogEyebrow } from '@/components/blog/post-type';

/**
 * /blog, search-first (Pencil "Blog index: F · Search-first"): for someone
 * who arrives with a question. A big search field and assistant / network
 * chips are the hero; every published post is listed below, newest first,
 * and narrows as you type. "Questions people ask" are the posts' own FAQ
 * questions, each linking to its answer.
 *
 * The search is client-side over each post's title, summary, tags and
 * headings: the server renders the full list (it is the page's content for
 * crawlers and the Markdown twin), and `?q=` opens it pre-searched.
 */

export interface BlogSearchRow {
  slug: string;
  title: string;
  description: string;
  tags: string[];
  /** `##` and `###` heading text. */
  headings: string[];
  type: PostType;
  dateLabel: string;
  minutes: number;
}

export interface BlogSearchQuestion {
  question: string;
  slug: string;
  anchor: string;
}

/** Assistants and networks. A chip filters to posts naming it in the title, tags or headings. */
const CHIPS: { key: string; label: string; logo?: string; terms: RegExp }[] = [
  { key: 'claude', label: 'Claude', logo: '/claude-logo.png', terms: /\bclaude\b/i },
  { key: 'chatgpt', label: 'ChatGPT', logo: '/mcp-clients/chatgpt-logo.png', terms: /\bchatgpt\b/i },
  { key: 'youtube', label: 'YouTube', logo: '/youtube-logo.svg', terms: /\byoutube\b/i },
  { key: 'linkedin', label: 'LinkedIn', logo: '/linkedin-logo.svg', terms: /\blinkedin\b/i },
  { key: 'instagram', label: 'Instagram', logo: '/instagram-logo.png', terms: /\binstagram\b/i },
  { key: 'x', label: 'X', logo: '/x-logo.svg', terms: /\b(x|twitter)\b(?![-'’])/i },
  { key: 'tiktok', label: 'TikTok', logo: '/tiktok-logo.svg', terms: /\btiktok\b/i },
  { key: 'facebook', label: 'Facebook', logo: '/facebook-logo.svg', terms: /\bfacebook\b/i },
  { key: 'threads', label: 'Threads', logo: '/threads-logo.webp', terms: /\bthreads\b/i },
  { key: 'pinterest', label: 'Pinterest', logo: '/pinterest-logo.svg', terms: /\bpinterest\b/i },
  { key: 'mcp', label: 'MCP', terms: /\b(mcp|model context protocol)\b/i },
];

const STOPWORDS = new Set(
  'the and for from with how what when why can does your you this that into are was are los las del una uno con para por que como cual sus tus mas más qué cómo cuál desde sobre entre'.split(' ')
);

/** Lowercased, accent-free words of three letters or more that carry meaning. */
function tokens(q: string): string[] {
  return fold(q)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function haystack(row: BlogSearchRow) {
  return { title: fold(row.title), tags: fold(row.tags.join(' ')), heads: fold(row.headings.join(' ')), desc: fold(row.description) };
}

/**
 * Title hits weigh most, then tags and headings, then the summary, and a
 * word few posts use counts for more than one most of them use: in "post to
 * LinkedIn from Claude", LinkedIn and Claude decide, not "post".
 */
function score(h: ReturnType<typeof haystack>, words: string[], weight: Record<string, number>): { all: boolean; points: number } {
  let points = 0;
  let hits = 0;
  for (const w of words) {
    const p = (h.title.includes(w) ? 4 : 0) + (h.tags.includes(w) ? 2 : 0) + (h.heads.includes(w) ? 2 : 0) + (h.desc.includes(w) ? 1 : 0);
    if (p > 0) hits++;
    points += p * (weight[w] ?? 1);
  }
  return { all: hits === words.length, points };
}

function chipMatches(row: BlogSearchRow, re: RegExp): boolean {
  return re.test(row.title) || row.tags.some((t) => re.test(t)) || row.headings.some((h) => re.test(h));
}

function Highlight({ text, words }: { text: string; words: string[] }) {
  const folded = fold(text);
  for (const w of words) {
    const i = folded.indexOf(w);
    if (i >= 0) {
      return (
        <>
          {text.slice(0, i)}
          <mark className="rounded-[2px] bg-flame-tint px-0.5 text-ink">{text.slice(i, i + w.length)}</mark>
          {text.slice(i + w.length)}
        </>
      );
    }
  }
  return <>{text}</>;
}

export function BlogSearch({ rows, questions }: { rows: BlogSearchRow[]; questions: BlogSearchQuestion[] }) {
  const t = useTranslations('blogListing');
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<string | null>(null);
  const [type, setType] = useState<PostType | null>(null);

  // `?q=` opens the page pre-searched (and keeps a search shareable).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('q');
    if (q) setQuery(q);
  }, []);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (query.trim()) url.searchParams.set('q', query.trim());
    else url.searchParams.delete('q');
    window.history.replaceState(window.history.state, '', url);
  }, [query]);

  const chips = useMemo(
    () => CHIPS.map((c) => ({ ...c, count: rows.filter((r) => chipMatches(r, c.terms)).length })).filter((c) => c.count > 0),
    [rows]
  );
  const typeCounts = useMemo(() => Object.fromEntries(POST_TYPES.map((p) => [p, rows.filter((r) => r.type === p).length])), [rows]);

  const words = tokens(query);
  const active = chips.find((c) => c.key === chip);
  const filtered = rows.filter((r) => (!type || r.type === type) && (!active || chipMatches(r, active.terms)));
  let shown = filtered;
  if (words.length > 0) {
    const hay = filtered.map((r) => ({ r, h: haystack(r) }));
    const weight = Object.fromEntries(
      words.map((w) => {
        const df = hay.filter(({ h }) => h.title.includes(w) || h.tags.includes(w) || h.heads.includes(w) || h.desc.includes(w)).length;
        return [w, Math.log(1 + (hay.length + 1) / (df + 1))];
      })
    );
    const scored = hay.map(({ r, h }) => ({ r, s: score(h, words, weight) })).filter((x) => x.s.points > 0);
    // Every word when any post has them all; otherwise the closest matches.
    const strict = scored.filter((x) => x.s.all);
    shown = (strict.length > 0 ? strict : scored).sort((a, b) => b.s.points - a.s.points).map((x) => x.r);
  }
  const shownQuestions = (words.length > 0 ? questions.filter((x) => words.some((w) => fold(x.question).includes(w))) : questions).slice(0, 6);
  const narrowed = words.length > 0 || chip !== null || type !== null;

  return (
    <main>
      <section className="relative border-b-[1.5px] border-ink bg-band" style={{ backgroundImage: 'radial-gradient(#E2DCD1 1.3px, transparent 1.4px)', backgroundSize: '20px 20px' }}>
        <div className="relative mx-auto flex w-full max-w-[920px] flex-col items-center gap-5 px-5 pt-12 pb-10 text-center md:gap-6 md:pt-20 md:pb-14">
          <Anty pose="hello" height={110} className="absolute -right-40 top-28 hidden xl:block" />
          <span className={cn(blogEyebrow, 'flex items-center gap-3 text-[12px] text-ink')}>
            <span className="h-[3px] w-7 bg-flame" aria-hidden /> {t('label')}
            {/* The changelog's way in: the footer's Blog entry promises it. */}
            <span aria-hidden className="text-ink-soft">·</span>
            <Link href="/changelog" className="underline decoration-ink/30 underline-offset-4 hover:decoration-flame">
              {t('changelog')}
            </Link>
          </span>
          <h1 className="font-ibm-plex text-[34px] font-bold leading-[1.05] tracking-[-1px] text-ink md:text-[58px] md:tracking-[-1.6px]">{t('searchTitle')}</h1>
          <div role="search" data-md-skip className="w-full">
            <label className="flex h-[58px] w-full items-center gap-3 rounded-[4px] border-2 border-ink bg-paper px-4 shadow-[0_4px_0_0_theme(colors.lift)] md:h-[72px] md:gap-4 md:px-6">
              <Search className="h-5 w-5 shrink-0 md:h-6 md:w-6" aria-hidden />
              <span className="sr-only">{t('searchLabel')}</span>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="w-full bg-transparent text-[16px] text-ink outline-none placeholder:text-ink-warm md:text-[20px] [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button type="button" onClick={() => setQuery('')} aria-label={t('clearSearch')} className="shrink-0">
                  <X className="h-5 w-5" aria-hidden />
                </button>
              )}
            </label>
          </div>
          <div
            role="group"
            data-md-skip
            aria-label={t('chipsLabel')}
            className="-mx-5 flex gap-2 self-stretch overflow-x-auto px-5 pb-1 md:mx-0 md:flex-wrap md:justify-center md:px-0"
          >
            {chips.map((c) => (
              <button
                key={c.key}
                type="button"
                aria-pressed={chip === c.key}
                onClick={() => setChip(chip === c.key ? null : c.key)}
                className={cn(
                  'flex shrink-0 items-center gap-2 rounded-full border-[1.5px] border-ink px-3 py-1.5 text-[13.5px] font-semibold',
                  chip === c.key ? 'bg-ink text-white' : 'bg-paper text-ink hover:bg-flame-tint'
                )}
              >
                {c.logo && <Image src={c.logo} alt="" width={16} height={16} unoptimized className="h-4 w-4 object-contain" />}
                {c.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto flex w-full max-w-[1200px] flex-col gap-10 px-5 pt-8 pb-20 md:px-8 md:pt-12 lg:flex-row lg:gap-16 xl:px-0">
        <div className="min-w-0 flex-1">
          <div className="flex flex-col gap-3 border-b-[1.5px] border-ink pb-3 md:flex-row md:items-center md:justify-between">
            <p className={cn(blogEyebrow, 'text-ink')} aria-live="polite">
              {words.length > 0
                ? t('resultsFor', { count: shown.length, query: query.trim() })
                : narrowed
                  ? t('resultsFiltered', { count: shown.length })
                  : t('allPostsNewest', { count: rows.length })}
            </p>
            <div role="group" data-md-skip aria-label={t('typesLabel')} className="flex flex-wrap gap-1.5">
              {POST_TYPES.filter((p) => typeCounts[p] > 0).map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={type === p}
                  onClick={() => setType(type === p ? null : p)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-full border-[1.5px] border-ink px-2.5 py-1 text-[12.5px] font-semibold',
                    type === p ? 'bg-ink text-white' : 'bg-paper text-ink'
                  )}
                >
                  <TypeIcon type={p} className="h-3 w-3" />
                  {t(`typesPlural.${p}`)}
                  <span className={cn('font-mono text-[10px]', type === p ? 'text-flame' : 'text-ink-warm')}>{typeCounts[p]}</span>
                </button>
              ))}
            </div>
          </div>

          {shown.length === 0 ? (
            <div className="flex flex-col items-start gap-4 py-14">
              <p className="text-[16px] text-ink-soft">{t('noResults')}</p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setChip(null);
                  setType(null);
                }}
                className="border-b-[1.5px] border-ink pb-0.5 text-[15px] font-semibold"
              >
                {t('showAll')}
              </button>
            </div>
          ) : (
            <ol>
              {shown.map((r) => (
                <li key={r.slug} className="border-b border-rule">
                  <Link href={`/blog/${r.slug}`} className="group flex flex-col gap-1.5 py-5">
                    <span data-md-skip className="break-all font-mono text-[11px] text-ink-warm">antwork.io › blog › {r.slug}</span>
                    <h2 data-md-text={`${r.title} —`} className="font-ibm-plex text-[19px] font-semibold leading-[1.25] text-ink group-hover:text-flame md:text-[22px]">
                      <Highlight text={r.title} words={words} />
                    </h2>
                    <p className="line-clamp-2 text-[14.5px] leading-[1.55] text-ink-soft md:text-[15.5px]">
                      <Highlight text={r.description} words={words} />
                    </p>
                    <span data-md-skip className="mt-1 flex items-center gap-3">
                      <TypeBadge type={r.type} label={t(`types.${r.type}`)} />
                      <span className="font-mono text-[10px] uppercase tracking-[1.4px] text-ink-warm">
                        {r.dateLabel} · {t('minRead', { count: r.minutes })}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </div>

        {shownQuestions.length > 0 && (
          <aside className="w-full shrink-0 lg:w-[320px]">
            <div className="flex flex-col lg:sticky lg:top-28">
              <h2 className={cn(blogEyebrow, 'flex items-center gap-2 border-b-[1.5px] border-ink pb-3 text-ink')}>
                <MessageCircleQuestion className="h-4 w-4 text-flame" aria-hidden /> {t('questionsTitle')}
              </h2>
              <ul>
                {shownQuestions.map((x) => (
                  <li key={`${x.slug}#${x.anchor}`}>
                    <Link
                      href={`/blog/${x.slug}#${x.anchor}`}
                      className="flex items-start justify-between gap-3 border-b border-rule py-3 text-[15px] font-semibold leading-[1.35] text-ink hover:text-flame"
                    >
                      {x.question}
                      <ArrowRight className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        )}
      </section>
    </main>
  );
}
