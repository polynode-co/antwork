"use client";

import React, { useState } from "react";
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context';
import { Button } from "@/components/ui/button";
import { useTranslations } from 'next-intl';
import WebsiteInputField from "./website-input-field";

export default function WebsiteInputCta() {
  const router = useRouter();
  const { user } = useAuth();
  const [websiteUrl, setWebsiteUrl] = useState('');
  const t = useTranslations('landing.websiteInputCta');

  const handleWebsiteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (websiteUrl.trim()) {
      // Normalize the URL
      const normalizedUrl = websiteUrl.trim().startsWith('http') 
        ? websiteUrl.trim().replace(/^https?:\/\//, '')
        : websiteUrl.trim();
      
      // Store website URL in localStorage so it persists across login/signup
      if (typeof window !== 'undefined') {
        localStorage.setItem('antwork_pending_website', normalizedUrl);
      }
      
      if (user) {
        router.push(`/onboarding?website=${encodeURIComponent(normalizedUrl)}`);
      } else {
        router.push(`/login?redirect=/onboarding&website=${encodeURIComponent(normalizedUrl)}`);
      }
    }
  };

  return (
    <div className="mt-8 md:mt-10 lg:mt-12 w-full max-w-2xl mx-auto px-2 sm:px-4">
      <form onSubmit={handleWebsiteSubmit} className="w-full">
        {/* Action zone with padding */}
        <div className="p-3 sm:p-4 md:p-6">
          <div className="flex flex-col sm:grid sm:grid-cols-2 gap-3 items-stretch w-full">
            <WebsiteInputField
              value={websiteUrl}
              onChange={setWebsiteUrl}
              placeholder={t('placeholder')}
              className="w-full h-12 sm:h-14 md:h-16 text-sm sm:text-base md:text-lg border-2 border-gray-700/50 focus:border-palette-orange/60 focus:ring-2 focus:ring-palette-orange/20 rounded-xl pl-12 sm:pl-14 pr-3 sm:pr-4 bg-palette-dark-lighter shadow-lg placeholder:text-gray-500 text-gray-300 transition-all outline-none"
            />
            <Button
              type="submit"
              size="lg"
              className="w-full bg-gradient-to-r from-palette-orange to-[#ff8c3f] hover:from-palette-orange/90 hover:to-[#ff8c3f]/90 text-white font-bold px-6 sm:px-8 md:px-14 h-12 sm:h-14 md:h-16 text-sm sm:text-base md:text-lg shadow-[0_8px_20px_-5px_rgba(255,109,31,0.25),0_3px_10px_rgba(255,109,31,0.15)] hover:shadow-[0_12px_30px_-8px_rgba(255,109,31,0.3),0_5px_15px_rgba(255,109,31,0.2)] hover:scale-[1.02] transition-all duration-300 rounded-xl py-2 sm:py-3 md:py-4"
            >
              {t('button')}
              <svg className="w-4 h-4 sm:w-5 sm:h-5 ml-2 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
              </svg>
            </Button>
          </div>
        </div>
        {/* Reassurance text - spans below both input and button */}
        <div className="mt-3 sm:mt-4 md:mt-5 flex flex-row flex-wrap items-center justify-center gap-x-2 gap-y-1 sm:gap-3 text-[10px] sm:text-xs md:text-sm text-palette-cream/70 px-2">
          <span className="flex items-center gap-1">
            <svg className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-palette-orange flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            {t('noSignup')}
          </span>
          <span className="flex items-center gap-1">
            <svg className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-palette-orange flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            {t('takesSeconds')}
          </span>
          <span className="flex items-center gap-1">
            <svg className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-palette-orange flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            {t('noCreditCard')}
          </span>
        </div>
      </form>
    </div>
  );
}







