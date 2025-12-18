"use client";

import React, { useState } from "react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { Monitor, Smartphone, Calendar, BarChart3 } from 'lucide-react';
import { useTranslations } from 'next-intl';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function ProductDemoSection() {
  const router = useRouter();
  const { user } = useAuth();
  const t = useTranslations('landing.productDemo');

  const demoTabs = [
    {
      id: 'dashboard',
      label: t('tabs.dashboard.label'),
      icon: Monitor,
      description: t('tabs.dashboard.description'),
      image: '/demo-dashboard.png', // Placeholder - replace with actual screenshot
      alt: 'Antwork Dashboard showing unified social media management'
    },
    {
      id: 'content',
      label: t('tabs.content.label'),
      icon: Smartphone,
      description: t('tabs.content.description'),
      image: '/demo-content.png', // Placeholder - replace with actual screenshot
      alt: 'Antwork Brand DNA auto-extraction from website'
    },
    {
      id: 'scheduling',
      label: t('tabs.scheduling.label'),
      icon: Calendar,
      description: t('tabs.scheduling.description'),
      image: '/demo-calendar.png', // Placeholder - replace with actual screenshot
      alt: 'Antwork Calendar view for scheduling social media posts'
    },
    {
      id: 'analytics',
      label: t('tabs.analytics.label'),
      icon: BarChart3,
      description: t('tabs.analytics.description'),
      image: '/demo-analytics.png', // Placeholder - replace with actual screenshot
      alt: 'Antwork Analytics dashboard showing post performance'
    }
  ];

  const [activeTab, setActiveTab] = useState('dashboard');

  return (
    <section id="product-demo" className="py-24 md:py-32 bg-palette-cream relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-20 right-10 w-96 h-96 bg-palette-blue/5 rounded-full blur-3xl"></div>
        <div className="absolute bottom-20 left-10 w-72 h-72 bg-palette-blue/5 rounded-full blur-3xl"></div>
      </div>

      <Container className="relative z-10">
        <div className="text-center mb-12 md:mb-16 max-w-3xl mx-auto">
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

        <div className="max-w-7xl mx-auto">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="grid w-full grid-cols-2 md:grid-cols-4 mb-8 bg-palette-cream/50 p-1 rounded-xl border border-palette-blue/20">
              {demoTabs.map((tab) => {
                const Icon = tab.icon;
                return (
                  <TabsTrigger
                    key={tab.id}
                    value={tab.id}
                    className="data-[state=active]:bg-white data-[state=active]:text-palette-navy data-[state=active]:shadow-md transition-all duration-200 text-palette-navy/70"
                  >
                    <Icon className="w-4 h-4 mr-2 hidden sm:inline" />
                    <span className="text-xs sm:text-sm font-medium">{tab.label}</span>
                  </TabsTrigger>
                );
              })}
            </TabsList>

            {demoTabs.map((tab) => (
              <TabsContent
                key={tab.id}
                value={tab.id}
                className="mt-8 animate-fade-in-up"
              >
                <div className="bg-gradient-to-br from-palette-cream/30 to-white rounded-3xl p-4 md:p-8 border-2 border-palette-blue/20 shadow-xl">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-center">
                    {/* Screenshot with Annotations */}
                    <div className="relative group">
                      <div className="relative rounded-2xl overflow-visible shadow-2xl border-4 border-palette-navy/10 bg-palette-navy/5 p-2 md:p-4">
                        <div className="relative aspect-video bg-white rounded-lg overflow-hidden">
                          {/* Placeholder for screenshot - replace with actual image */}
                          <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-palette-cream to-white">
                            <div className="text-center p-8">
                              <tab.icon className="w-16 h-16 mx-auto mb-4 text-palette-blue/50" />
                              <p className="text-palette-navy/50 text-sm font-medium">
                                {tab.label} Screenshot
                              </p>
                              <p className="text-palette-navy/30 text-xs mt-2">
                                Replace with actual product screenshot
                              </p>
                            </div>
                          </div>
                          {/* Uncomment when you have actual screenshots:
                          <Image
                            src={tab.image}
                            alt={tab.alt}
                            fill
                            className="object-contain"
                            priority={activeTab === tab.id}
                          />
                          */}
                        </div>
                        {/* Device frame decoration */}
                        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-1/3 h-1 bg-palette-navy/20 rounded-b-full"></div>
                        
                        {/* Annotations/Callouts */}
                        {tab.id === 'content' && (
                          <>
                            {/* Brand voice detected annotation */}
                            <div className="absolute -top-2 left-1/4 bg-palette-orange text-white text-xs font-semibold px-3 py-1.5 rounded-full shadow-lg z-20 animate-pulse">
                              {t('tabs.content.annotation1')}
                              <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-full w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-palette-orange"></div>
                            </div>
                            {/* Platform-specific formatting annotation */}
                            <div className="absolute -right-4 top-1/3 bg-palette-orange text-white text-xs font-semibold px-3 py-1.5 rounded-full shadow-lg z-20">
                              {t('tabs.content.annotation2')}
                              <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-full w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-palette-orange"></div>
                            </div>
                          </>
                        )}
                        {tab.id === 'dashboard' && (
                          <>
                            {/* Multi-brand switching annotation */}
                            <div className="absolute -top-2 right-1/4 bg-palette-orange text-white text-xs font-semibold px-3 py-1.5 rounded-full shadow-lg z-20">
                              {t('annotationMultiBrand')}
                              <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-full w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-palette-orange"></div>
                            </div>
                          </>
                        )}
                      </div>
                      {/* Glow effect */}
                      <div className="absolute -inset-4 bg-palette-blue/10 rounded-3xl blur-xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 -z-10"></div>
                    </div>

                    {/* Description */}
                    <div className="space-y-6">
                      <div>
                        <h3 className="text-3xl md:text-4xl font-bold text-palette-navy mb-4">
                          {tab.label}
                        </h3>
                        <p className="text-lg text-palette-navy/70 leading-relaxed">
                          {tab.description}
                        </p>
                      </div>

                      {/* Feature highlights */}
                      <div className="space-y-3">
                        {tab.id === 'dashboard' && (
                          <>
                            <div className="flex items-center gap-3 text-palette-navy/80">
                              <div className="w-2 h-2 bg-palette-blue rounded-full"></div>
                              <span>{t('tabs.dashboard.feature1')}</span>
                            </div>
                            <div className="flex items-center gap-3 text-palette-navy/80">
                              <div className="w-2 h-2 bg-palette-blue rounded-full"></div>
                              <span>{t('tabs.dashboard.feature2')}</span>
                            </div>
                            <div className="flex items-center gap-3 text-palette-navy/80">
                              <div className="w-2 h-2 bg-palette-blue rounded-full"></div>
                              <span>{t('tabs.dashboard.feature3')}</span>
                            </div>
                          </>
                        )}
                        {tab.id === 'content' && (
                          <>
                            <div className="flex items-center gap-3 text-palette-navy/80">
                              <div className="w-2 h-2 bg-palette-blue rounded-full"></div>
                              <span>{t('tabs.content.feature1')}</span>
                            </div>
                            <div className="flex items-center gap-3 text-palette-navy/80">
                              <div className="w-2 h-2 bg-palette-blue rounded-full"></div>
                              <span>{t('tabs.content.feature2')}</span>
                            </div>
                            <div className="flex items-center gap-3 text-palette-navy/80">
                              <div className="w-2 h-2 bg-palette-blue rounded-full"></div>
                              <span>{t('tabs.content.feature3')}</span>
                            </div>
                          </>
                        )}
                        {tab.id === 'scheduling' && (
                          <>
                            <div className="flex items-center gap-3 text-palette-navy/80">
                              <div className="w-2 h-2 bg-palette-navy rounded-full"></div>
                              <span>{t('tabs.scheduling.feature1')}</span>
                            </div>
                            <div className="flex items-center gap-3 text-palette-navy/80">
                              <div className="w-2 h-2 bg-palette-navy rounded-full"></div>
                              <span>{t('tabs.scheduling.feature2')}</span>
                            </div>
                            <div className="flex items-center gap-3 text-palette-navy/80">
                              <div className="w-2 h-2 bg-palette-navy rounded-full"></div>
                              <span>{t('tabs.scheduling.feature3')}</span>
                            </div>
                          </>
                        )}
                        {tab.id === 'analytics' && (
                          <>
                            <div className="flex items-center gap-3 text-palette-navy/80">
                              <div className="w-2 h-2 bg-palette-blue rounded-full"></div>
                              <span>{t('tabs.analytics.feature1')}</span>
                            </div>
                            <div className="flex items-center gap-3 text-palette-navy/80">
                              <div className="w-2 h-2 bg-palette-blue rounded-full"></div>
                              <span>{t('tabs.analytics.feature2')}</span>
                            </div>
                            <div className="flex items-center gap-3 text-palette-navy/80">
                              <div className="w-2 h-2 bg-palette-blue rounded-full"></div>
                              <span>{t('tabs.analytics.feature3')}</span>
                            </div>
                          </>
                        )}
                      </div>

                      {/* CTA */}
                      <div className="pt-4">
                        <Button
                          onClick={() => {
                            if (user) {
                              router.push('/home');
                            } else {
                              router.push('/login');
                            }
                          }}
                          className="bg-palette-navy hover:bg-palette-navy/90 text-white font-bold px-6 py-6 text-base shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-300 rounded-xl"
                        >
                          {t('tryItFree')}
                          <svg className="w-5 h-5 ml-2 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                          </svg>
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              </TabsContent>
            ))}
          </Tabs>
        </div>
      </Container>
    </section>
  );
}




