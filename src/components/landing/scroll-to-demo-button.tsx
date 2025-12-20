"use client";

import React from "react";
import { Button } from "@/components/ui/button";
import { useTranslations } from 'next-intl';

export function ScrollToDemoButton() {
  const t = useTranslations('landing');

  const handleClick = () => {
    const element = document.getElementById('product-demo');
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="mt-6 md:mt-8 flex flex-col items-center gap-2 w-full max-w-2xl mx-auto">
      <Button
        onClick={handleClick}
        variant="ghost"
        className="text-palette-cream/70 hover:text-palette-cream font-medium text-sm md:text-base underline underline-offset-4 decoration-palette-cream/30 hover:decoration-palette-cream transition-colors"
      >
        {t('hero.watchDemo')}
        <svg className="w-4 h-4 ml-2 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
        </svg>
      </Button>
    </div>
  );
}






