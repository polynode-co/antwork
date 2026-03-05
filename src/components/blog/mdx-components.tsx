import Image from 'next/image';
import Link from 'next/link';
import React from 'react';

type ComponentProps = React.HTMLAttributes<HTMLElement>;
type ImageProps = React.ImgHTMLAttributes<HTMLImageElement>;

export const mdxComponents = {
  // Headings with your color scheme
  h1: (props: ComponentProps) => (
    <h1
      className="text-4xl font-black text-palette-cream mb-6 mt-8"
      {...props}
    />
  ),
  h2: (props: ComponentProps) => (
    <h2
      className="text-3xl font-bold text-palette-cream mb-4 mt-8"
      {...props}
    />
  ),
  h3: (props: ComponentProps) => (
    <h3
      className="text-2xl font-semibold text-palette-cream mb-3 mt-6"
      {...props}
    />
  ),
  
  // Paragraphs
  p: (props: ComponentProps) => (
    <p className="text-lg text-palette-cream/80 leading-relaxed mb-4" {...props} />
  ),
  
  // Lists
  ul: (props: ComponentProps) => (
    <ul className="list-disc list-inside mb-4 space-y-2 text-palette-cream/80" {...props} />
  ),
  ol: (props: ComponentProps) => (
    <ol className="list-decimal list-inside mb-4 space-y-2 text-palette-cream/80" {...props} />
  ),
  
  // Links — external links get native <a> with auto-nofollow on competitor domains
  a: ({ href: rawHref, children, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => {
    const href = rawHref || '#';
    const isExternal = href.startsWith('http://') || href.startsWith('https://');

    if (isExternal) {
      const NOFOLLOW_DOMAINS = [
        'hootsuite.com', 'buffer.com', 'sproutsocial.com', 'later.com',
        'socialbee.com', 'sendible.com', 'agorapulse.com', 'iconosquare.com',
      ];
      const isCompetitor = NOFOLLOW_DOMAINS.some(d => href.includes(d));
      const rel = isCompetitor ? 'nofollow noopener' : 'noopener';

      return (
        <a
          className="text-palette-orange hover:underline font-medium"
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
        className="text-palette-orange hover:underline font-medium"
        href={href}
        {...rest}
      >
        {children}
      </Link>
    );
  },
  
  // Code blocks with custom styling
  code: (props: React.HTMLAttributes<HTMLElement>) => {
    const { children, className } = props;
    const isInline = !className;
    
    if (isInline) {
      return (
        <code className="bg-palette-cream/10 text-palette-orange px-1.5 py-0.5 rounded text-sm font-mono">
          {children}
        </code>
      );
    }
    
    return <code className="text-sm" {...props} />;
  },
  
  // Pre blocks (code blocks)
  pre: (props: ComponentProps) => (
    <pre className="bg-[#1a1a1a] text-palette-cream p-4 rounded-lg overflow-x-auto mb-6 border border-palette-cream/10" {...props} />
  ),
  
  // Blockquotes
  blockquote: (props: ComponentProps) => (
    <blockquote className="border-l-4 border-palette-orange pl-4 italic text-palette-cream/70 my-6" {...props} />
  ),
  
  // Images
  img: (props: ImageProps) => {
    // eslint-disable-next-line jsx-a11y/alt-text
    return (
      <Image
        className="rounded-lg my-6"
        width={800}
        height={400}
        alt={props.alt || 'Blog image'}
        src={props.src || ''}
      />
    );
  },
  
  // Horizontal rule
  hr: () => (
    <hr className="my-8 border-palette-cream/20" />
  ),
  
  // Tables
  table: (props: React.TableHTMLAttributes<HTMLTableElement>) => (
    <div className="overflow-x-auto my-6">
      <table className="min-w-full divide-y divide-palette-cream/20" {...props} />
    </div>
  ),
  th: (props: React.ThHTMLAttributes<HTMLTableCellElement>) => (
    <th className="px-4 py-2 bg-palette-cream/10 text-palette-cream font-semibold text-left" {...props} />
  ),
  td: (props: React.TdHTMLAttributes<HTMLTableCellElement>) => (
    <td className="px-4 py-2 border-t border-palette-cream/10 text-palette-cream/80" {...props} />
  ),
  
  // Custom callout component
  Callout: ({ type = 'info', children }: { type?: 'info' | 'warning' | 'success'; children: React.ReactNode }) => {
    const styles = {
      info: 'bg-blue-500/10 border-blue-400 text-blue-200',
      warning: 'bg-yellow-500/10 border-yellow-400 text-yellow-200',
      success: 'bg-green-500/10 border-green-400 text-green-200',
    };
    
    return (
      <div className={`border-l-4 p-4 my-4 rounded ${styles[type]}`}>
        {children}
      </div>
    );
  },
};

