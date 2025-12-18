"use client";

import React, { useState } from "react";
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context';
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useTranslations } from 'next-intl';

export default function WebsiteInputCta() {
  const router = useRouter();
  const { user } = useAuth();
  const [websiteUrl, setWebsiteUrl] = useState('');
  const t = useTranslations('landing.websiteInputCta');

  const handleWebsiteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (websiteUrl.trim()) {
      // Store website URL in sessionStorage or pass as query param
      const url = websiteUrl.trim().startsWith('http') ? websiteUrl.trim() : `https://${websiteUrl.trim()}`;
      if (user) {
        router.push(`/onboarding?website=${encodeURIComponent(url)}`);
      } else {
        router.push(`/login?redirect=/onboarding&website=${encodeURIComponent(url)}`);
      }
    }
  };

  return (
    <div className="mt-10 md:mt-12 w-full max-w-2xl mx-auto">
      <form onSubmit={handleWebsiteSubmit} className="w-full">
        {/* Action zone with padding */}
        <div className="p-4 md:p-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center w-full">
            <Input
              type="text"
              placeholder="website.com"
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              className="w-full h-14 md:h-16 text-base md:text-lg border-2 border-palette-orange/30 focus:border-palette-orange/60 rounded-xl px-4 md:px-6 bg-white shadow-lg placeholder:text-palette-navy/50"
            />
            <Button
              type="submit"
              size="lg"
              className="w-full bg-palette-orange/90 hover:bg-palette-orange/85 text-white font-bold px-8 md:px-14 h-14 md:h-16 text-base md:text-lg shadow-[0_8px_20px_-5px_rgba(255,109,31,0.25),0_3px_10px_rgba(255,109,31,0.15)] hover:shadow-[0_12px_30px_-8px_rgba(255,109,31,0.3),0_5px_15px_rgba(255,109,31,0.2)] hover:scale-[1.02] transition-all duration-300 rounded-xl py-3 md:py-4"
            >
              {t('button')}
              <svg className="w-5 h-5 ml-2 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
              </svg>
            </Button>
          </div>
        </div>
        {/* Reassurance text - spans below both input and button */}
        <div className="mt-4 md:mt-5 flex flex-wrap items-center justify-center gap-3 text-xs md:text-sm text-palette-navy/70">
          <span className="flex items-center gap-1">
            <svg className="w-3 h-3 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            {t('noSignup')}
          </span>
          <span className="flex items-center gap-1">
            <svg className="w-3 h-3 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            {t('takesSeconds')}
          </span>
          <span className="flex items-center gap-1">
            <svg className="w-3 h-3 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            {t('noCreditCard')}
          </span>
        </div>
      </form>
    </div>
  );
}




