import Image from 'next/image';
import Link from 'next/link';
import React from 'react';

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
 */
export const mdxComponents = {
  h1: (props: ComponentProps) => (
    <h1
      className="font-sans font-bold text-ink text-[30px] md:text-[34px] leading-[1.15] tracking-[-0.025em] mt-12 mb-5"
      {...props}
    />
  ),
  h2: (props: ComponentProps) => (
    <h2
      className="font-sans font-bold text-ink text-[24px] md:text-[27px] leading-[1.2] tracking-[-0.02em] mt-11 mb-4 scroll-mt-24"
      {...props}
    />
  ),
  h3: (props: ComponentProps) => (
    <h3
      className="font-sans font-bold text-ink text-[19px] md:text-[21px] leading-[1.3] tracking-[-0.014em] mt-8 mb-3 scroll-mt-24"
      {...props}
    />
  ),

  p: (props: ComponentProps) => (
    <p
      className="font-sans text-[17px] text-ink leading-[1.75] mb-5"
      {...props}
    />
  ),

  ul: (props: ComponentProps) => (
    <ul
      className="font-sans text-[17px] text-ink leading-[1.7] mb-5 ml-5 list-disc marker:text-flame flex flex-col gap-2"
      {...props}
    />
  ),
  ol: (props: ComponentProps) => (
    <ol
      className="font-sans text-[17px] text-ink leading-[1.7] mb-5 ml-5 list-decimal marker:text-flame marker:font-semibold flex flex-col gap-2"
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
    const isInline = !className;

    if (isInline) {
      return (
        <code className="bg-band border border-rule text-ink px-1.5 py-0.5 text-[0.9em] font-mono">
          {children}
        </code>
      );
    }

    return <code className="text-[13.5px] font-mono text-paper" {...props} />;
  },

  pre: (props: ComponentProps) => (
    <pre
      className="bg-ink text-paper p-5 overflow-x-auto mb-7 border border-ink text-[13.5px] leading-[1.6]"
      {...props}
    />
  ),

  blockquote: (props: ComponentProps) => (
    <blockquote
      className="border-l-[3px] border-flame bg-band pl-6 pr-5 py-4 my-7 font-sans text-[16px] md:text-[17px] leading-[1.6] text-ink"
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

  table: (props: React.TableHTMLAttributes<HTMLTableElement>) => (
    <div className="overflow-x-auto my-8 border-[1.5px] border-ink">
      <table className="min-w-full" {...props} />
    </div>
  ),
  th: (props: React.ThHTMLAttributes<HTMLTableCellElement>) => (
    <th
      className="px-4 py-3 bg-band border-b-[1.5px] border-ink text-ink font-sans text-[12px] font-bold tracking-[0.16em] uppercase text-left"
      {...props}
    />
  ),
  td: (props: React.TdHTMLAttributes<HTMLTableCellElement>) => (
    <td
      className="px-4 py-3 border-b border-rule text-ink font-sans text-[14px] last:border-b-0"
      {...props}
    />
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
