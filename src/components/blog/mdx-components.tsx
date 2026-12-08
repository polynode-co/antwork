import Image from 'next/image';
import Link from 'next/link';
import React from 'react';
import { CodeBlock } from '@/components/blog/code-block';
import { TryPrompt } from '@/components/blog/try-prompt';
import { SchedulingDemo, type DemoRow } from '@/components/blog/scheduling-demo';
import { slugifyHeading } from '@/lib/article-content';
import { cn } from '@/lib/utils';

type ComponentProps = React.HTMLAttributes<HTMLElement>;
type ImageProps = React.ImgHTMLAttributes<HTMLImageElement>;

/**
 * MDX components for the blog post body, in the site's marketing language
 * (see `marketing/page-sections.tsx`).
 *
 * The rewrite is mostly subtractive: every surface here used to be rounded
 * (`rounded-[10px]` on images and tables, `rounded-r-lg` on quotes and
 * callouts) on a site whose every other edge is square, and every colour was a
 * raw hex duplicating a token. Squared and tokenised.
 *
 * Callouts kept their three tones but drop the invented `#FFF6E5` / `#F1F8F4`
 * grounds: the palette is ink, flame, ok and danger, so a warning is the flame
 * accent on the band ground and a success is the `ok` accent, not a new tint.
 *
 * The 2026-10 templates (Pencil `p2Cn0` blog, `R0CZK` compare) set the body
 * one size apart: 18px prose and 30px H2s on a blog post, 17px and 28px on a
 * comparison, where the reading column also carries vendor blocks. Hence a
 * factory rather than one map.
 *
 * Content components, usable from any MDX file:
 * - `<Callout type>` – unchanged.
 * - `<Vendor name docs ours>` – one vendor in a roundup: name, OURS chip, a
 *   "Vendor docs" link, then its paragraphs.
 * - `<Limits>` – the band box that closes a vendor block.
 * - `<TryPrompt prompt label? hint?>` – a prompt to paste into an AI, with Copy.
 * - `<SchedulingDemo platform prompt title?>` with `<DemoRow day time post />`
 *   children – the post's best times being scheduled, and a signup button;
 *   `<SchedulingDemo platform short />` – the button and one line
 *   (`short bare`: the button alone, the end CTA).
 * - `<AutomateBox platform line guide guideLabel />` – an early line linking
 *   the platform's automate page, with the same signup button.
 */
export interface MdxLabels {
  ours: string;
  vendorDocs: string;
  limits: string;
}

const TERMINAL_LANGS = ['bash', 'sh', 'shell', 'zsh', 'console', 'terminal'];

/** The label bar of a fenced block: TERMINAL for shells, else the language. */
function codeLabel(children: React.ReactNode): string {
  const child = React.Children.toArray(children)[0];
  const className = React.isValidElement<{ className?: string }>(child) ? child.props.className ?? '' : '';
  const lang = className.match(/language-(\S+)/)?.[1]?.toLowerCase();
  if (!lang || TERMINAL_LANGS.includes(lang)) return 'Terminal';
  return lang;
}

export function createMdxComponents(variant: 'blog' | 'compare', labels: MdxLabels) {
  const blog = variant === 'blog';
  const bodySize = blog ? 'text-[17px] md:text-[18px]' : 'text-[16px] md:text-[17px]';

  return {
    h1: (props: ComponentProps) => (
      <h1
        className="font-ibm-plex font-bold text-ink text-[30px] md:text-[34px] leading-[1.15] tracking-[-0.3px] mt-12 mb-5"
        {...props}
      />
    ),
    h2: (props: ComponentProps) => (
      <h2
        className={cn(
          'font-ibm-plex font-bold text-ink text-[24px] leading-[1.2] tracking-[-0.3px] mt-12 mb-5 scroll-mt-28',
          blog ? 'md:text-[30px]' : 'md:text-[28px]'
        )}
        {...props}
      />
    ),
    h3: (props: ComponentProps) => (
      <h3
        className="font-ibm-plex font-bold text-ink text-[19px] md:text-[20px] leading-[1.3] mt-9 mb-3 scroll-mt-28"
        {...props}
      />
    ),

    p: (props: ComponentProps) => (
      <p className={cn('font-sans text-ink leading-[1.7] mb-5', bodySize)} {...props} />
    ),

    // Flame dots, not the browser disc (Pencil `Job List`).
    ul: (props: ComponentProps) => (
      <ul
        className={cn(
          'font-sans text-ink leading-[1.6] mb-6 flex flex-col gap-3 list-none pl-0',
          "[&>li]:relative [&>li]:pl-[18px] [&>li]:before:content-[''] [&>li]:before:absolute [&>li]:before:left-0 [&>li]:before:top-[0.62em] [&>li]:before:w-1.5 [&>li]:before:h-1.5 [&>li]:before:rounded-full [&>li]:before:bg-flame",
          bodySize
        )}
        {...props}
      />
    ),
    ol: (props: ComponentProps) => (
      <ol
        className={cn(
          'font-sans text-ink leading-[1.6] mb-6 ml-5 list-decimal marker:text-flame marker:font-semibold flex flex-col gap-3',
          bodySize
        )}
        {...props}
      />
    ),

    // Links — competitor mentions get nofollow; everything else opens in new tab
    // for external URLs, in-app for internal ones.
    a: ({ href: rawHref, children, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => {
      const href = rawHref || '#';
      const isExternal = href.startsWith('http://') || href.startsWith('https://');

      if (isExternal) {
        const NOFOLLOW_DOMAINS = [
          'hootsuite.com', 'buffer.com', 'sproutsocial.com', 'later.com',
          'socialbee.com', 'sendible.com', 'agorapulse.com', 'iconosquare.com',
          'metricool.com', 'publer.com', 'socialpilot.co', 'postiz.com', 'blotato.com',
        ];
        const isCompetitor = NOFOLLOW_DOMAINS.some((d) => href.includes(d));
        const rel = isCompetitor ? 'nofollow noopener' : 'noopener';

        return (
          <a
            className="text-flame underline decoration-flame/40 underline-offset-[3px] hover:decoration-flame font-medium transition-colors"
            href={href}
            target="_blank"
            rel={rel}
            {...rest}
          >
            {children}
          </a>
        );
      }

      return (
        <Link
          className="text-flame underline decoration-flame/40 underline-offset-[3px] hover:decoration-flame font-medium transition-colors"
          href={href}
          {...rest}
        >
          {children}
        </Link>
      );
    },

    // Inline code + fenced code
    code: (props: React.HTMLAttributes<HTMLElement>) => {
      const { children, className } = props;
      if (!className) {
        return (
          <code className="bg-band border border-rule rounded-[3px] text-ink px-1.5 py-0.5 text-[0.88em] font-mono">
            {children}
          </code>
        );
      }
      return <code className="font-mono" {...props} />;
    },

    pre: ({ children }: ComponentProps) => <CodeBlock label={codeLabel(children)}>{children}</CodeBlock>,

    // Pull quote (Pencil `Pull Quote`): flame rule, heading face, no box.
    blockquote: (props: ComponentProps) => (
      <blockquote
        className="my-8 border-l-[3px] border-flame pl-[22px] py-1 font-ibm-plex text-[20px] md:text-[22px] font-medium leading-[1.4] text-ink [&_p]:font-ibm-plex [&_p]:text-[inherit] [&_p]:leading-[inherit] [&_p]:font-medium [&_p:last-child]:mb-0"
        {...props}
      />
    ),

    img: (props: ImageProps) => {
      return (
        <Image
          className="my-8 border-[1.5px] border-ink"
          width={800}
          height={400}
          alt={props.alt || 'Blog image'}
          // React 19's types widened an <img> `src` to `string | Blob`, which
          // next/image does not accept. MDX only ever produces a string path
          // here, so narrow rather than cast — a Blob arriving would be a real
          // bug, and rendering nothing is the honest response to it.
          src={typeof props.src === 'string' ? props.src : ''}
        />
      );
    },

    // NOTE: responsive video embeds are handled by the `remarkResponsiveIframes`
    // plugin (src/lib/remark-responsive-iframes.ts), NOT here — MDX compiles
    // literal `<iframe>` to the intrinsic element and bypasses this components map.

    hr: () => <hr className="my-12 border-rule" />,

    // Classes the rehype plugin keys on: `cmp-table-wrap` drops the frame on
    // phones, where each row becomes its own card.
    // The rehype plugin gives every table `className="cmp-table"`, so the
    // classes are merged: spread after a literal className, it replaced the
    // width and the table shrank to its content inside the full-width frame.
    table: ({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) => (
      <div className="cmp-table-wrap overflow-x-auto my-8 border-[1.5px] border-ink rounded-[4px] bg-white">
        <table className={cn('w-full min-w-full border-collapse', className)} {...props} />
      </div>
    ),
    th: (props: React.ThHTMLAttributes<HTMLTableCellElement>) => (
      <th
        className="px-3.5 py-3.5 bg-band border-b-[1.5px] border-ink text-ink-soft font-mono text-[10.5px] font-semibold tracking-[1px] uppercase text-left align-top"
        {...props}
      />
    ),
    td: (props: React.TdHTMLAttributes<HTMLTableCellElement>) => (
      <td
        className="px-3.5 py-3.5 border-t border-rule text-ink font-sans text-[13.5px] leading-[1.4] align-top"
        {...props}
      />
    ),

    Vendor: ({
      name,
      docs,
      ours = false,
      children,
    }: {
      name: string;
      docs?: string;
      ours?: boolean;
      children: React.ReactNode;
    }) => (
      <section className="border-t border-rule py-5 [&>p:last-child]:mb-0 [&_p]:text-[16px] [&_p]:leading-[1.7]">
        <div className="flex flex-wrap items-center gap-2.5 mb-2.5">
          <h3 id={slugifyHeading(name)} className="font-ibm-plex font-bold text-ink text-[20px] leading-[1.3] scroll-mt-28">
            {name}
          </h3>
          {ours && (
            <span className="rounded-[3px] bg-ink px-[7px] py-[3px] font-mono text-[10.5px] tracking-[0.6px] uppercase text-white">
              {labels.ours}
            </span>
          )}
          {docs && (
            <a
              href={docs}
              target={docs.startsWith('http') ? '_blank' : undefined}
              rel={docs.startsWith('http') ? 'nofollow noopener' : undefined}
              className="ml-auto font-mono text-[12px] text-flame hover:text-ink transition-colors"
            >
              {labels.vendorDocs} ↗
            </a>
          )}
        </div>
        {children}
      </section>
    ),

    Limits: ({ children }: { children: React.ReactNode }) => (
      <div className="mt-1 flex flex-col sm:flex-row gap-1.5 sm:gap-2.5 rounded-[3px] bg-band px-3.5 py-2.5">
        <span className="shrink-0 pt-[3px] font-mono text-[11px] font-semibold tracking-[1.2px] uppercase text-ink-warm">
          {labels.limits}
        </span>
        <div className="font-sans text-[14.5px] leading-[1.5] text-ink-soft [&_p]:m-0 [&_p]:text-[14.5px] [&_p]:text-ink-soft [&_p]:leading-[1.5]">
          {children}
        </div>
      </div>
    ),

    TryPrompt: (props: { prompt: string; label?: string; hint?: string }) => (
      <TryPrompt {...props} surface={variant} />
    ),

    // MDX here takes no JS expressions (next-mdx-remote's `blockJS`), so the
    // rows arrive as `<DemoRow>` children and are read off them here, on the
    // server, before the client component gets them as data.
    SchedulingDemo: ({
      platform,
      prompt,
      title,
      line,
      short,
      bare,
      children,
    }: {
      platform: string;
      prompt?: string;
      title?: string;
      line?: string;
      short?: boolean;
      bare?: boolean;
      children?: React.ReactNode;
    }) => (
      <SchedulingDemo
        platform={platform}
        prompt={prompt}
        title={title}
        line={line}
        bare={bare}
        variant={short ? 'short' : 'full'}
        rows={React.Children.toArray(children).flatMap((c) =>
          React.isValidElement<Partial<DemoRow>>(c) && c.props.day && c.props.time && c.props.post
            ? [{ day: c.props.day, time: c.props.time, post: c.props.post }]
            : []
        )}
      />
    ),
    DemoRow: () => null,
    AutomateBox: (props: { platform: string; line: string; guide: string; guideLabel: string }) => (
      <SchedulingDemo variant="box" {...props} />
    ),

    // Custom callout
    Callout: ({ type = 'info', children }: { type?: 'info' | 'warning' | 'success'; children: React.ReactNode }) => {
      const styles: Record<string, string> = {
        info: 'bg-band border-ink',
        warning: 'bg-flame-tint border-flame',
        success: 'bg-band border-ok',
      };

      return (
        <div
          className={`border-l-[3px] px-5 py-4 my-6 font-sans text-[15px] leading-[1.65] text-ink ${styles[type]}`}
        >
          {children}
        </div>
      );
    },
  };
}
