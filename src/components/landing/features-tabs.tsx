"use client";

import React from "react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useTranslations } from 'next-intl';

export function FeaturesTabs() {
  const t = useTranslations('landing');

  return (
    <Tabs defaultValue="brands" className="w-full">
      <TabsList className="grid w-full grid-cols-3 mb-12 bg-palette-dark-lighter p-1 rounded-xl border border-palette-cream/10 shadow-lg">
        <TabsTrigger value="brands" className="data-[state=active]:bg-palette-orange data-[state=active]:text-white text-palette-cream font-semibold rounded-lg transition-all">
          {t('features.tabs.brands')}
        </TabsTrigger>
        <TabsTrigger value="agencies" className="data-[state=active]:bg-palette-orange data-[state=active]:text-white text-palette-cream font-semibold rounded-lg transition-all">
          {t('features.tabs.agencies')}
        </TabsTrigger>
        <TabsTrigger value="saas" className="data-[state=active]:bg-palette-orange data-[state=active]:text-white text-palette-cream font-semibold rounded-lg transition-all">
          {t('features.tabs.saas')}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="brands" className="mt-8">
        <div className="bg-palette-dark-lighter rounded-3xl p-8 md:p-12 shadow-xl border border-palette-cream/10">
          <div className="text-center mb-8">
            <h3 className="text-3xl md:text-4xl font-bold text-palette-cream mb-4">
              {t('features.brands.title')}
            </h3>
            <p className="text-lg text-palette-cream/70 mb-6">
              {t('features.brands.description')}
            </p>
            <div className="inline-flex items-center gap-2 bg-palette-orange/10 text-palette-cream px-4 py-2 rounded-full text-sm font-semibold">
              <span className="text-2xl font-bold text-palette-orange">6-10 hours</span>
              <span>{t('features.brands.timeSaved')}</span>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="text-center p-6 bg-palette-dark-lighter/50 rounded-2xl border border-palette-cream/5">
              <div className="text-3xl font-bold text-palette-orange mb-2">100%</div>
              <div className="text-palette-cream font-medium">{t('features.brands.consistency')}</div>
            </div>
            <div className="text-center p-6 bg-palette-dark-lighter/50 rounded-2xl border border-palette-cream/5">
              <div className="text-3xl font-bold text-palette-orange mb-2">5 min</div>
              <div className="text-palette-cream font-medium">{t('features.brands.setupTime')}</div>
            </div>
            <div className="text-center p-6 bg-palette-dark-lighter/50 rounded-2xl border border-palette-cream/5">
              <div className="text-3xl font-bold text-palette-orange mb-2">Daily</div>
              <div className="text-palette-cream font-medium">{t('features.brands.autoPosts')}</div>
            </div>
          </div>
        </div>
      </TabsContent>

      <TabsContent value="agencies" className="mt-8">
        <div className="bg-palette-dark-lighter rounded-3xl p-8 md:p-12 shadow-xl border border-palette-cream/10">
          <div className="text-center mb-8">
            <h3 className="text-3xl md:text-4xl font-bold text-palette-cream mb-4">
              {t('features.agencies.title')}
            </h3>
            <p className="text-lg text-palette-cream/70 mb-6">
              {t('features.agencies.description')}
            </p>
            <div className="inline-flex items-center gap-2 bg-palette-orange/10 text-palette-cream px-4 py-2 rounded-full text-sm font-semibold">
              <span className="text-2xl font-bold text-palette-orange">6-10 hours</span>
              <span>{t('features.agencies.timeSaved')}</span>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="text-center p-6 bg-palette-dark-lighter/50 rounded-2xl border border-palette-cream/5">
              <div className="text-3xl font-bold text-palette-orange mb-2">Unlimited</div>
              <div className="text-palette-cream font-medium">{t('features.agencies.brandsClients')}</div>
            </div>
            <div className="text-center p-6 bg-palette-dark-lighter/50 rounded-2xl border border-palette-cream/5">
              <div className="text-3xl font-bold text-palette-orange mb-2">Auto</div>
              <div className="text-palette-cream font-medium">{t('features.agencies.dnaExtraction')}</div>
            </div>
            <div className="text-center p-6 bg-palette-dark-lighter/50 rounded-2xl border border-palette-cream/5">
              <div className="text-3xl font-bold text-palette-orange mb-2">1 Platform</div>
              <div className="text-palette-cream font-medium">{t('features.agencies.allClients')}</div>
            </div>
          </div>
        </div>
      </TabsContent>

      <TabsContent value="saas" className="mt-8">
        <div className="bg-palette-dark-lighter rounded-3xl p-8 md:p-12 shadow-xl border border-palette-cream/10">
          <div className="text-center mb-8">
            <h3 className="text-3xl md:text-4xl font-bold text-palette-cream mb-4">
              {t('features.saas.title')}
            </h3>
            <p className="text-lg text-palette-cream/70 mb-6">
              {t('features.saas.description')}
            </p>
            <div className="inline-flex items-center gap-2 bg-palette-gold/10 text-palette-cream px-4 py-2 rounded-full text-sm font-semibold">
              <span className="text-2xl font-bold text-palette-orange">Multi-Product</span>
              <span>{t('features.saas.management')}</span>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="text-center p-6 bg-palette-dark-lighter/50 rounded-2xl border border-palette-cream/5">
              <div className="text-3xl font-bold text-palette-orange mb-2">All Products</div>
              <div className="text-palette-cream font-medium">{t('features.saas.oneDashboard')}</div>
            </div>
            <div className="text-center p-6 bg-palette-dark-lighter/50 rounded-2xl border border-palette-cream/5">
              <div className="text-3xl font-bold text-palette-orange mb-2">Auto</div>
              <div className="text-palette-cream font-medium">{t('features.saas.contentFromDocs')}</div>
            </div>
            <div className="text-center p-6 bg-palette-dark-lighter/50 rounded-2xl border border-palette-cream/5">
              <div className="text-3xl font-bold text-palette-orange mb-2">Consistent</div>
              <div className="text-palette-cream font-medium">{t('features.saas.brandVoice')}</div>
            </div>
          </div>
        </div>
      </TabsContent>
    </Tabs>
  );
}






