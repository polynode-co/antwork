"use client";

import React from "react";
import { Button } from "@/components/ui/button";
import { Check, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { useTranslations } from 'next-intl';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => {
  return (
    <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
  );
};

export default function ComparisonSection() {
  const router = useRouter();
  const { user } = useAuth();
  const t = useTranslations('landing.comparison');

  const features = [
    {
      name: t('features.aiContentGeneration'),
      antwork: true,
      manual: false,
      otherTools: t('features.limited')
    },
    {
      name: t('features.autoExtractBrandDna'),
      antwork: true,
      manual: false,
      otherTools: false
    },
    {
      name: t('features.platformSupport'),
      antwork: true,
      manual: true,
      otherTools: t('features.threeToFivePlatforms')
    },
    {
      name: t('features.smartScheduling'),
      antwork: true,
      manual: false,
      otherTools: true
    },
    {
      name: t('features.reviewApproval'),
      antwork: true,
      manual: true,
      otherTools: t('features.limited')
    },
    {
      name: t('features.realTimeNews'),
      antwork: true,
      manual: false,
      otherTools: false
    },
    {
      name: t('features.multiBrandManagement'),
      antwork: true,
      manual: true,
      otherTools: t('features.extraCost')
    },
    {
      name: t('features.timeToFirstPost'),
      antwork: t('features.fiveMinutes'),
      manual: t('features.twoToThreeHours'),
      otherTools: t('features.thirtyToSixtyMinutes')
    },
    {
      name: t('features.autoAudienceDetection'),
      antwork: true,
      manual: false,
      otherTools: false
    },
    {
      name: t('features.knowledgeBase'),
      antwork: true,
      manual: false,
      otherTools: false
    }
  ];

  const renderValue = (value: boolean | string) => {
    if (value === true) {
      return (
        <div className="flex items-center justify-center">
          <Check className="w-5 h-5 text-green-500" />
        </div>
      );
    }
    if (value === false) {
      return (
        <div className="flex items-center justify-center">
          <X className="w-5 h-5 text-red-500" />
        </div>
      );
    }
    return (
      <div className="text-center text-sm text-palette-navy/70 font-medium">
        {value}
      </div>
    );
  };

  return (
    <section className="py-24 md:py-32 bg-palette-cream relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-20 right-10 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl"></div>
        <div className="absolute bottom-20 left-10 w-80 h-80 bg-palette-blue/10 rounded-full blur-3xl"></div>
      </div>

      <Container className="relative z-10">
        <div className="text-center mb-16 max-w-3xl mx-auto">
          <div className="inline-block mb-4 animate-fade-in-up">
            <span className="bg-gradient-to-r from-palette-blue/20 to-palette-blue/10 text-palette-navy px-5 py-2.5 rounded-full text-sm font-semibold border border-palette-blue/30 shadow-sm">
              {t('badge')}
            </span>
          </div>
          <h2 className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-navy mb-6 leading-tight animate-fade-in-up">
            {t('title')}
            <br />
            <span className="text-palette-blue">{t('titleHighlight')}</span>
          </h2>
          <p className="text-lg md:text-xl text-palette-navy/70 animate-fade-in-up">
            {t('subtitle')}
          </p>
        </div>

        <div className="max-w-6xl mx-auto">
          {/* Comparison Table */}
          <div className="bg-white rounded-3xl shadow-2xl border-2 border-palette-blue/20 overflow-hidden">
            {/* Header */}
            <div className="grid grid-cols-4 gap-4 bg-gradient-to-r from-palette-navy to-palette-navy/90 text-white p-6 font-bold">
              <div className="text-left">{t('table.header.feature')}</div>
              <div className="text-center">
                <div className="bg-palette-blue text-white px-4 py-2 rounded-lg inline-block">
                  {t('table.header.antwork')}
                </div>
              </div>
              <div className="text-center">{t('table.header.manual')}</div>
              <div className="text-center">{t('table.header.otherTools')}</div>
            </div>

            {/* Summary Row - Quick Comparison */}
            <div className="grid grid-cols-4 gap-4 bg-palette-cream/50 p-6 border-b-2 border-palette-blue/20">
              <div className="text-palette-navy font-bold text-sm md:text-base flex items-center">{t('table.quickComparison')}</div>
              <div className="bg-palette-blue/10 rounded-lg p-3 text-center">
                <div className="text-xs md:text-sm text-palette-navy font-semibold">{t('table.oneUrl')}</div>
                <div className="text-xs text-palette-navy/70 mt-1">{t('table.setupTime')}</div>
              </div>
              <div className="p-3 text-center">
                <div className="text-xs md:text-sm text-palette-navy font-semibold">{t('table.hoursDays')}</div>
                <div className="text-xs text-palette-navy/70 mt-1">{t('table.setupTime')}</div>
              </div>
              <div className="p-3 text-center">
                <div className="text-xs md:text-sm text-palette-navy font-semibold">{t('table.hoursDays')}</div>
                <div className="text-xs text-palette-navy/70 mt-1">{t('table.setupTime')}</div>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-4 bg-palette-cream/30 p-6 border-b-2 border-palette-blue/20">
              <div className="text-palette-navy font-bold text-sm md:text-base flex items-center"></div>
              <div className="bg-palette-blue/10 rounded-lg p-3 text-center">
                <div className="text-xs md:text-sm text-palette-navy font-semibold">{t('table.autoLearned')}</div>
                <div className="text-xs text-palette-navy/70 mt-1">{t('table.brandVoice')}</div>
              </div>
              <div className="p-3 text-center">
                <div className="text-xs md:text-sm text-palette-navy font-semibold">{t('table.manual')}</div>
                <div className="text-xs text-palette-navy/70 mt-1">{t('table.brandVoice')}</div>
              </div>
              <div className="p-3 text-center">
                <div className="text-xs md:text-sm text-palette-navy font-semibold">{t('table.manual')}</div>
                <div className="text-xs text-palette-navy/70 mt-1">{t('table.brandVoice')}</div>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-4 bg-palette-cream/50 p-6 border-b-2 border-palette-blue/20">
              <div className="text-palette-navy font-bold text-sm md:text-base flex items-center"></div>
              <div className="bg-palette-blue/10 rounded-lg p-3 text-center">
                <div className="text-xs md:text-sm text-palette-navy font-semibold">{t('table.unlimited')}</div>
                <div className="text-xs text-palette-navy/70 mt-1">{t('table.scaling')}</div>
              </div>
              <div className="p-3 text-center">
                <div className="text-xs md:text-sm text-palette-navy font-semibold">{t('table.limited')}</div>
                <div className="text-xs text-palette-navy/70 mt-1">{t('table.scaling')}</div>
              </div>
              <div className="p-3 text-center">
                <div className="text-xs md:text-sm text-palette-navy font-semibold">{t('table.perSeat')}</div>
                <div className="text-xs text-palette-navy/70 mt-1">{t('table.scaling')}</div>
              </div>
            </div>

            {/* Rows */}
            <div className="divide-y divide-palette-blue/10">
              {features.map((feature, index) => (
                <div
                  key={index}
                  className="grid grid-cols-4 gap-4 p-6 hover:bg-palette-cream/30 transition-colors duration-200"
                >
                  <div className="text-palette-navy font-medium flex items-center">
                    {feature.name}
                  </div>
                  <div className="bg-palette-blue/10 rounded-lg p-3">
                    {renderValue(feature.antwork)}
                  </div>
                  <div className="p-3">
                    {renderValue(feature.manual)}
                  </div>
                  <div className="p-3">
                    {renderValue(feature.otherTools)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Key Differentiators */}
          <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-white border-2 border-palette-blue/20 rounded-2xl p-6 shadow-lg text-center">
              <div className="w-12 h-12 bg-palette-blue/10 rounded-full flex items-center justify-center mx-auto mb-4">
                <Check className="w-6 h-6 text-palette-blue" />
              </div>
              <h3 className="text-lg font-bold text-palette-navy mb-2">
                {t('differentiators.autoExtract.title')}
              </h3>
              <p className="text-sm text-palette-navy/70">
                {t('differentiators.autoExtract.description')}
              </p>
            </div>
            <div className="bg-white border-2 border-palette-blue/20 rounded-2xl p-6 shadow-lg text-center">
              <div className="w-12 h-12 bg-palette-blue/10 rounded-full flex items-center justify-center mx-auto mb-4">
                <Check className="w-6 h-6 text-palette-blue" />
              </div>
              <h3 className="text-lg font-bold text-palette-navy mb-2">
                {t('differentiators.multiBrand.title')}
              </h3>
              <p className="text-sm text-palette-navy/70">
                {t('differentiators.multiBrand.description')}
              </p>
            </div>
            <div className="bg-white border-2 border-palette-navy/20 rounded-2xl p-6 shadow-lg text-center">
              <div className="w-12 h-12 bg-palette-navy/10 rounded-full flex items-center justify-center mx-auto mb-4">
                <Check className="w-6 h-6 text-palette-navy" />
              </div>
              <h3 className="text-lg font-bold text-palette-navy mb-2">
                {t('differentiators.reviewApproval.title')}
              </h3>
              <p className="text-sm text-palette-navy/70">
                {t('differentiators.reviewApproval.description')}
              </p>
            </div>
          </div>

          {/* CTA */}
          <div className="mt-12 text-center">
            <Button
              onClick={() => {
                if (user) {
                  router.push('/home');
                } else {
                  router.push('/login');
                }
              }}
              size="lg"
              className="bg-gradient-to-r from-palette-blue to-palette-blue/80 hover:from-palette-blue/90 hover:to-palette-blue/70 text-white font-bold px-8 py-6 text-lg shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 rounded-xl"
            >
              {t('cta')}
              <svg className="w-5 h-5 ml-2 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
              </svg>
            </Button>
          </div>
        </div>
      </Container>
    </section>
  );
}

