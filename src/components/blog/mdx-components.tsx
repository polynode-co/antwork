import Image from 'next/image';
import Link from 'next/link';
import React from 'react';

type ComponentProps = React.HTMLAttributes<HTMLElement>;
type ImageProps = React.ImgHTMLAttributes<HTMLImageElement>;

export const mdxComponents = {
  // Headings with your color scheme
  h1: (props: ComponentProps) => (
    <h1
      className="text-4xl font-black text-white mb-6 mt-8"
      {...props}
    />
  ),
  h2: (props: ComponentProps) => (
    <h2
      className="text-3xl font-bold text-white mb-4 mt-8"
      {...props}
    />
  ),
  h3: (props: ComponentProps) => (
    <h3
      className="text-2xl font-semibold text-white mb-3 mt-6"
      {...props}
    />
  ),
  
  // Paragraphs
  p: (props: ComponentProps) => (
    <p className="text-lg text-[#999999] leading-relaxed mb-4" {...props} />
  ),
  
  // Lists
  ul: (props: ComponentProps) => (
    <ul className="list-disc list-inside mb-4 space-y-2 text-[#999999]" {...props} />
  ),
  ol: (props: ComponentProps) => (
    <ol className="list-decimal list-inside mb-4 space-y-2 text-[#999999]" {...props} />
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
        <code className="bg-[#222222] text-palette-orange px-1.5 py-0.5 rounded text-sm font-mono">
          {children}
        </code>
      );
    }
    
    return <code className="text-sm" {...props} />;
  },
  
  // Pre blocks (code blocks)
  pre: (props: ComponentProps) => (
    <pre className="bg-[#1a1a1a] text-white p-4 rounded-lg overflow-x-auto mb-6 border border-[#222222]" {...props} />
  ),
  
  // Blockquotes
  blockquote: (props: ComponentProps) => (
    <blockquote className="border-l-4 border-palette-orange pl-4 italic text-[#999999] my-6" {...props} />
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
    <hr className="my-8 border-[#222222]" />
  ),
  
  // Tables
  table: (props: React.TableHTMLAttributes<HTMLTableElement>) => (
    <div className="overflow-x-auto my-6">
      <table className="min-w-full divide-y divide-[#222222]" {...props} />
    </div>
  ),
  th: (props: React.ThHTMLAttributes<HTMLTableCellElement>) => (
    <th className="px-4 py-2 bg-[#222222] text-white font-semibold text-left" {...props} />
  ),
  td: (props: React.TdHTMLAttributes<HTMLTableCellElement>) => (
    <td className="px-4 py-2 border-t border-[#222222] text-[#999999]" {...props} />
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

