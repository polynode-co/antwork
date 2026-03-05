'use client';

import { useState } from 'react';
import { Link } from '@/i18n/routing';
import { Linkedin, Instagram, LinkIcon, Check, Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';

export function ShareSidebar({ title }: { title: string }) {
  const [copied, setCopied] = useState(false);

  const url = typeof window !== 'undefined' ? window.location.href : '';

  const shareOnX = () => {
    window.open(
      `https://twitter.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}`,
      '_blank',
      'noopener,noreferrer'
    );
  };

  const shareOnLinkedIn = () => {
    window.open(
      `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
      '_blank',
      'noopener,noreferrer'
    );
  };

  const copyLink = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex flex-col items-center gap-3 pt-2">
      <span className="text-xs font-medium text-palette-cream/50 mb-1">
        Share
      </span>
      <button
        onClick={shareOnX}
        className="p-2 rounded-full text-palette-cream/60 hover:text-palette-orange hover:bg-palette-cream/5 transition-colors"
        aria-label="Share on X"
      >
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>
      </button>
      <button
        onClick={shareOnLinkedIn}
        className="p-2 rounded-full text-palette-cream/60 hover:text-palette-orange hover:bg-palette-cream/5 transition-colors"
        aria-label="Share on LinkedIn"
      >
        <Linkedin className="w-5 h-5" />
      </button>
      <button
        onClick={copyLink}
        className="p-2 rounded-full text-palette-cream/60 hover:text-palette-orange hover:bg-palette-cream/5 transition-colors"
        aria-label="Copy link"
      >
        {copied ? (
          <Check className="w-5 h-5 text-green-400" />
        ) : (
          <LinkIcon className="w-5 h-5" />
        )}
      </button>
      {copied && (
        <span className="text-xs text-green-400">Copied!</span>
      )}
    </div>
  );
}

export function CtaSidebar() {
  const t = useTranslations('blogPost');
  return (
    <div>
      <div className="relative overflow-hidden rounded-2xl border border-palette-orange/20 bg-gradient-to-b from-palette-orange/10 via-palette-dark-lighter to-palette-dark-lighter p-6">
        <div className="absolute -top-12 -right-12 h-32 w-32 rounded-full bg-palette-orange/10 blur-2xl" />
        <div className="absolute -bottom-8 -left-8 h-24 w-24 rounded-full bg-palette-orange/5 blur-xl" />

        {/* Social platform icons */}
        <div className="relative flex items-center gap-2 mb-4">
          <div className="flex -space-x-1.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-palette-cream/10 text-palette-cream/70">
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-palette-cream/10 text-palette-cream/70">
              <Instagram className="w-3.5 h-3.5" />
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-palette-cream/10 text-palette-cream/70">
              <Linkedin className="w-3.5 h-3.5" />
            </span>
          </div>
          <span className="text-xs text-palette-cream/40">+ more</span>
        </div>

        <h3 className="relative text-lg font-bold text-palette-cream mb-2">
          {t('sidebarTitle')}
        </h3>
        <p className="relative text-sm text-palette-cream/60 mb-5">
          {t('sidebarDescription')}
        </p>
        <Link
          href="/login"
          className="relative flex items-center justify-center gap-2 w-full bg-palette-orange text-white px-4 py-2.5 rounded-lg font-semibold text-sm hover:brightness-110 transition-all"
        >
          <Sparkles className="w-4 h-4" />
          {t('sidebarButton')}
        </Link>
      </div>
    </div>
  );
}
