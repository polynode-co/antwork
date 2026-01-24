"use client";

import React, { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useTranslations } from 'next-intl';

interface FAQ {
  question: string;
  answer: string;
  popular?: boolean;
}

interface FAQAccordionProps {
  faqs: FAQ[];
}

export function FAQAccordion({ faqs }: FAQAccordionProps) {
  const [openFAQ, setOpenFAQ] = useState<number | null>(null);
  const tCommon = useTranslations('common');

  return (
    <div className="space-y-4">
      {faqs.map((faq, index) => (
        <Card 
          key={index} 
          data-faq-card
          data-faq-open={openFAQ === index ? 'true' : 'false'}
          className={`bg-palette-dark-lighter border ${faq.popular ? 'border-palette-orange/40 shadow-md' : 'border-palette-cream/10 shadow-sm'} hover:shadow-lg transition-all duration-200`}
        >
          <CardHeader 
            className={`cursor-pointer transition-colors duration-200 ${openFAQ === index ? '' : 'hover:bg-palette-orange/10'}`}
            onClick={() => setOpenFAQ(openFAQ === index ? null : index)}
          >
            <CardTitle className="text-xl font-bold text-palette-cream flex items-center justify-between">
              <div className="flex items-start gap-3 flex-1">
                <span className="text-palette-orange shrink-0">Q.</span>
                <div className="flex items-center gap-2 flex-1">
                  <span>{faq.question}</span>
                  {faq.popular && (
                    <span className="bg-palette-orange/20 text-palette-cream px-2 py-0.5 rounded-full text-xs font-semibold">
                      {tCommon('popular')}
                    </span>
                  )}
                </div>
              </div>
              <svg 
                className={`w-5 h-5 text-palette-orange transition-transform duration-200 flex-shrink-0 ${openFAQ === index ? 'rotate-180' : ''}`}
                fill="none" 
                stroke="currentColor" 
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </CardTitle>
          </CardHeader>
          {openFAQ === index && (
            <CardContent className="pt-0">
              <p className="text-palette-cream/70 leading-relaxed pl-8">
                {faq.answer}
              </p>
            </CardContent>
          )}
        </Card>
      ))}
    </div>
  );
}






