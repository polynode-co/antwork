"use client";

import React from "react";
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context';
import { Button } from "@/components/ui/button";
import { useTranslations } from 'next-intl';

export default function WebsiteInputCta() {
  const router = useRouter();
  const { user } = useAuth();
  const t = useTranslations('landing.websiteInputCta');

  const handleClick = () => {
    if (user) {
      router.push('/workspace/new');
    } else {
      router.push('/login?redirect=/workspace/new');
    }
  };

  return (
    <div className="mt-8 md:mt-10 lg:mt-12 w-full max-w-2xl mx-auto px-2 sm:px-4">
      <div className="p-3 sm:p-4 md:p-6 flex justify-center">
        <Button
          onClick={handleClick}
          size="lg"
          className="w-full sm:w-auto bg-gradient-to-r from-palette-orange to-[#ff8c3f] hover:from-palette-orange/90 hover:to-[#ff8c3f]/90 text-white font-bold px-10 sm:px-14 md:px-20 h-14 sm:h-16 md:h-18 text-base sm:text-lg md:text-xl shadow-[0_8px_20px_-5px_rgba(255,109,31,0.25),0_3px_10px_rgba(255,109,31,0.15)] hover:shadow-[0_12px_30px_-8px_rgba(255,109,31,0.3),0_5px_15px_rgba(255,109,31,0.2)] hover:scale-[1.02] transition-all duration-300 rounded-xl py-3 sm:py-4 md:py-5"
        >
          {t('button')}
          <svg className="w-4 h-4 sm:w-5 sm:h-5 ml-2 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
          </svg>
        </Button>
      </div>
      {/* Reassurance text */}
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
          {t('noCreditCard')}
        </span>
        <span className="flex items-center gap-1">
          <svg className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-palette-orange flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
          {t('cancelAnytime')}
        </span>
      </div>
    </div>
  );
}
