'use client';

import { useState } from 'react';
import { Link } from '@/i18n/routing';
import { Linkedin, LinkIcon, Check, ArrowRight } from 'lucide-react';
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
    <div className="flex flex-col items-center gap-2 pt-2">
      <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#777777] uppercase mb-1">
        Share
      </span>
      <button
        onClick={shareOnX}
        className="p-2 text-[#777777] hover:text-[#FF6D1F] hover:bg-[#FAF7F1] transition-colors"
        aria-label="Share on X"
      >
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      </button>
      <button
        onClick={shareOnLinkedIn}
        className="p-2 text-[#777777] hover:text-[#FF6D1F] hover:bg-[#FAF7F1] transition-colors"
        aria-label="Share on LinkedIn"
      >
        <Linkedin className="w-4 h-4" />
      </button>
      <button
        onClick={copyLink}
        className="p-2 text-[#777777] hover:text-[#FF6D1F] hover:bg-[#FAF7F1] transition-colors"
        aria-label="Copy link"
      >
        {copied ? <Check className="w-4 h-4 text-[#16A34A]" /> : <LinkIcon className="w-4 h-4" />}
      </button>
      {copied && <span className="font-sans text-[11px] text-[#16A34A]">Copied!</span>}
    </div>
  );
}

export function CtaSidebar() {
  const t = useTranslations('blogPost');
  return (
    <div className="bg-[#FFF7F2] border border-[#F7D6C1] p-6 flex flex-col gap-3.5">
      <div className="flex items-center gap-2.5">
        <span className="w-6 h-px bg-[#FF6D1F]" />
        <span className="font-sans text-[10px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
          Try Antwork
        </span>
      </div>
      <h3 className="font-playfair font-semibold text-[20px] text-[#1A1A1A] leading-[1.2] tracking-[-0.012em]">
        {t('sidebarTitle')}
      </h3>
      <p className="font-sans text-[13px] text-[#555555] leading-[1.55]">
        {t('sidebarDescription')}
      </p>
      <Link
        href="/#install"
        className="inline-flex items-center justify-center gap-2 mt-1 px-4 py-2.5 bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[13px] font-semibold hover:bg-[#FF6D1F] hover:text-[#1A1A1A] transition-colors"
      >
        {t('sidebarButton')}
        <ArrowRight className="w-3.5 h-3.5" />
      </Link>
    </div>
  );
}
