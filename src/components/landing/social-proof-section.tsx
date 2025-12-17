"use client";

import React from "react";
import { Shield, Lock, CheckCircle2, Users, Clock, Zap } from 'lucide-react';
import { useTranslations } from 'next-intl';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function SocialProofSection() {
  const t = useTranslations('landing.socialProof');
  const statsRaw = t.raw('stats') as Array<{
    label: string;
    sublabel: string | null;
  }>;

  const stats = [
    {
      icon: Users,
      value: "1,000+",
      label: statsRaw[0].label,
      color: "palette-blue",
      sublabel: statsRaw[0].sublabel
    },
    {
      icon: Zap,
      value: "50K+",
      label: statsRaw[1].label,
      color: "palette-blue",
      sublabel: statsRaw[1].sublabel
    },
    {
      icon: Clock,
      value: "6-10 hours",
      label: statsRaw[2].label,
      color: "palette-navy",
      sublabel: statsRaw[2].sublabel
    }
  ];

  const trustBadgesRaw = t.raw('trustBadges') as Array<{
    text: string;
    description: string;
  }>;

  const trustBadges = [
    {
      icon: Shield,
      text: trustBadgesRaw[0].text,
      description: trustBadgesRaw[0].description
    },
    {
      icon: Lock,
      text: trustBadgesRaw[1].text,
      description: trustBadgesRaw[1].description
    },
    {
      icon: CheckCircle2,
      text: trustBadgesRaw[2].text,
      description: trustBadgesRaw[2].description
    }
  ];


  return (
    <section className="py-20 md:py-28 bg-palette-cream relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-10 left-10 w-64 h-64 bg-palette-blue/10 rounded-full blur-3xl"></div>
        <div className="absolute bottom-10 right-10 w-80 h-80 bg-palette-blue/10 rounded-full blur-3xl"></div>
      </div>

      <Container className="relative z-10">
        {/* User Count Badge */}
        <div className="text-center mb-12">
          <div className="inline-flex items-center gap-3 bg-white/80 backdrop-blur-sm border-2 border-palette-blue/30 rounded-full px-6 py-3 shadow-lg">
            <Users className="w-5 h-5 text-palette-blue" />
            <span className="text-palette-navy font-bold text-lg">
              {t('trustedBy')} <span className="text-palette-blue">{t('trustedByHighlight')}</span> {t('trustedBySuffix')}
            </span>
          </div>
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-16 max-w-4xl mx-auto">
          {stats.map((stat, index) => {
            const Icon = stat.icon;
            const colorClasses = {
              'palette-blue': 'bg-palette-blue/10 text-palette-blue',
              'palette-navy': 'bg-palette-navy/10 text-palette-navy'
            };
            return (
              <div
                key={index}
                className="bg-white border-2 border-palette-blue/20 rounded-2xl p-6 shadow-lg hover:shadow-xl transition-all duration-300 hover:-translate-y-1 text-center"
              >
                <div className={`w-16 h-16 mx-auto mb-4 rounded-2xl ${colorClasses[stat.color as keyof typeof colorClasses]} flex items-center justify-center`}>
                  <Icon className="w-8 h-8" />
                </div>
                <div className="text-3xl md:text-4xl font-black text-palette-navy mb-2">
                  {stat.value}
                </div>
                <div className="text-palette-navy/70 font-medium">
                  {stat.label}
                </div>
                {stat.sublabel && (
                  <div className="text-xs text-palette-navy/50 mt-1">
                    {stat.sublabel}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Trust Badges */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-4xl mx-auto">
          {trustBadges.map((badge, index) => {
            const Icon = badge.icon;
            return (
              <div
                key={index}
                className="bg-white border-2 border-palette-blue/20 rounded-2xl p-6 shadow-md hover:shadow-lg transition-all duration-300 text-center"
              >
                <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-palette-blue/10 flex items-center justify-center">
                  <Icon className="w-7 h-7 text-palette-blue" />
                </div>
                <h4 className="text-lg font-bold text-palette-navy mb-2">
                  {badge.text}
                </h4>
                <p className="text-sm text-palette-navy/70">
                  {badge.description}
                </p>
              </div>
            );
          })}
        </div>
      </Container>
    </section>
  );
}

