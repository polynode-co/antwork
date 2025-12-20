"use client";

import React from "react";
import { Button } from "@/components/ui/button";
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context';
import { useTranslations } from 'next-intl';

export function CTAButton() {
  const router = useRouter();
  const { user } = useAuth();
  const t = useTranslations('landing');

  const handleGetStarted = () => {
    if (user) {
      router.push('/home');
    } else {
      router.push('/login');
    }
  };

  return (
    <div className="mt-16 text-center">
      <Button
        onClick={handleGetStarted}
        size="lg"
        className="bg-gradient-to-r from-palette-blue to-palette-blue/80 hover:from-palette-blue/90 hover:to-palette-blue/70 text-white font-bold px-8 py-6 text-lg shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 rounded-xl"
      >
        {t('features.cta')}
        <svg className="w-5 h-5 ml-2 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
        </svg>
      </Button>
    </div>
  );
}






