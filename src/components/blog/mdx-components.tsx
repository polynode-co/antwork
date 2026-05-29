import Image from 'next/image';
import Link from 'next/link';
import React from 'react';

type ComponentProps = React.HTMLAttributes<HTMLElement>;
type ImageProps = React.ImgHTMLAttributes<HTMLImageElement>;

/**
 * MDX components for blog post body — editorial cream/Playfair style matching
 * the AI-native landing. Headings in Playfair Display, body in Inter, links
 * underline in orange, code in muted cream surfaces.
 */
export const mdxComponents = {
  h1: (props: ComponentProps) => (
    <h1
      className="font-playfair font-semibold text-[#1A1A1A] text-[36px] md:text-[40px] leading-[1.1] tracking-[-0.02em] mt-12 mb-6"
      {...props}
    />
  ),
  h2: (props: ComponentProps) => (
    <h2
      className="font-playfair font-semibold text-[#1A1A1A] text-[28px] md:text-[32px] leading-[1.15] tracking-[-0.018em] mt-12 mb-5 scroll-mt-24"
      {...props}
    />
  ),
  h3: (props: ComponentProps) => (
    <h3
      className="font-playfair font-semibold text-[#1A1A1A] text-[22px] md:text-[24px] leading-[1.2] tracking-[-0.012em] mt-9 mb-4 scroll-mt-24"
      {...props}
    />
  ),

  p: (props: ComponentProps) => (
    <p
      className="font-sans text-[17px] text-[#1A1A1A] leading-[1.75] mb-5"
      {...props}
    />
  ),

  ul: (props: ComponentProps) => (
    <ul
      className="font-sans text-[17px] text-[#1A1A1A] leading-[1.7] mb-5 ml-5 list-disc marker:text-[#FF6D1F] flex flex-col gap-2"
      {...props}
    />
  ),
  ol: (props: ComponentProps) => (
    <ol
      className="font-sans text-[17px] text-[#1A1A1A] leading-[1.7] mb-5 ml-5 list-decimal marker:text-[#FF6D1F] marker:font-semibold flex flex-col gap-2"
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
      ];
      const isCompetitor = NOFOLLOW_DOMAINS.some((d) => href.includes(d));
      const rel = isCompetitor ? 'nofollow noopener' : 'noopener';

      return (
        <a
          className="text-[#FF6D1F] underline decoration-[#FF6D1F]/40 underline-offset-[3px] hover:decoration-[#FF6D1F] font-medium transition-colors"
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
        className="text-[#FF6D1F] underline decoration-[#FF6D1F]/40 underline-offset-[3px] hover:decoration-[#FF6D1F] font-medium transition-colors"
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
        <code className="bg-[#FAF7F1] border border-[#E5E2DC] text-[#1A1A1A] px-1.5 py-0.5 text-[0.9em] font-mono">
          {children}
        </code>
      );
    }

    return <code className="text-[13.5px] font-mono text-[#FDFCF9]" {...props} />;
  },

  pre: (props: ComponentProps) => (
    <pre
      className="bg-[#1A1A1A] text-[#FDFCF9] p-5 overflow-x-auto mb-7 border border-[#1A1A1A] text-[13.5px] leading-[1.6]"
      {...props}
    />
  ),

  blockquote: (props: ComponentProps) => (
    <blockquote
      className="border-l-2 border-[#FF6D1F] pl-6 my-8 font-playfair italic text-[20px] md:text-[22px] leading-[1.5] text-[#1A1A1A]"
      {...props}
    />
  ),

  img: (props: ImageProps) => {
    // eslint-disable-next-line jsx-a11y/alt-text
    return (
      <Image
        className="my-8 border border-[#E5E2DC]"
        width={800}
        height={400}
        alt={props.alt || 'Blog image'}
        src={props.src || ''}
      />
    );
  },

  // Embedded iframes (YouTube/video etc.) — wrap in a 16:9 responsive
  // container so they scale to the content width on mobile instead of
  // overflowing at their declared 560×315 dimensions. width/height attrs
  // are dropped; the wrapper + w-full/h-full drive sizing.
  iframe: ({ width: _width, height: _height, className, ...rest }: React.IframeHTMLAttributes<HTMLIFrameElement>) => (
    <div className="relative w-full aspect-video my-8 border border-[#E5E2DC] bg-[#1A1A1A]">
      <iframe
        className={`absolute inset-0 w-full h-full ${className ?? ''}`}
        {...rest}
      />
    </div>
  ),

  hr: () => <hr className="my-12 border-[#E5E2DC]" />,

  table: (props: React.TableHTMLAttributes<HTMLTableElement>) => (
    <div className="overflow-x-auto my-8 border border-[#E5E2DC]">
      <table className="min-w-full" {...props} />
    </div>
  ),
  th: (props: React.ThHTMLAttributes<HTMLTableCellElement>) => (
    <th
      className="px-4 py-3 bg-[#FAF7F1] border-b border-[#E5E2DC] text-[#1A1A1A] font-sans text-[12px] font-bold tracking-[0.08em] uppercase text-left"
      {...props}
    />
  ),
  td: (props: React.TdHTMLAttributes<HTMLTableCellElement>) => (
    <td
      className="px-4 py-3 border-b border-[#E5E2DC] text-[#1A1A1A] font-sans text-[14px] last:border-b-0"
      {...props}
    />
  ),

  // Custom callout
  Callout: ({ type = 'info', children }: { type?: 'info' | 'warning' | 'success'; children: React.ReactNode }) => {
    const styles: Record<string, string> = {
      info: 'bg-[#FAF7F1] border-[#E5E2DC] text-[#1A1A1A]',
      warning: 'bg-[#FFF6E5] border-[#F5D38B] text-[#5C4A1F]',
      success: 'bg-[#F1F8F4] border-[#BBE3C9] text-[#14532D]',
    };

    return (
      <div className={`border-l-2 px-5 py-4 my-6 font-sans text-[15px] leading-[1.65] ${styles[type]}`}>
        {children}
      </div>
    );
  },
};
