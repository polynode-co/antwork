'use client';

import { useState } from 'react';
import { Link } from '@/i18n/routing';
import { Twitter, Linkedin, LinkIcon, Check } from 'lucide-react';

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
        <Twitter className="w-5 h-5" />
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
  return (
    <div>
      <div className="relative overflow-hidden rounded-2xl border border-palette-orange/20 bg-gradient-to-b from-palette-orange/10 via-palette-dark-lighter to-palette-dark-lighter p-6">
        <div className="absolute -top-12 -right-12 h-32 w-32 rounded-full bg-palette-orange/10 blur-2xl" />
        <h3 className="relative text-lg font-bold text-palette-cream mb-2">
          Try Antwork Free
        </h3>
        <p className="relative text-sm text-palette-cream/60 mb-5">
          AI-powered social media content that stays on-brand, every time.
        </p>
        <Link
          href="/login"
          className="relative block w-full text-center bg-palette-orange text-white px-4 py-2.5 rounded-lg font-semibold text-sm hover:brightness-110 transition-all"
        >
          Get Started
        </Link>
        <p className="relative text-xs text-palette-cream/40 text-center mt-3">
          No credit card required
        </p>
      </div>
    </div>
  );
}
