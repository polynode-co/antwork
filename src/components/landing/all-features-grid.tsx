"use client";

import React from "react";
import {
  Brain,
  MessageCircle,
  PenTool,
  Globe,
  Calendar,
  ImageIcon,
  Search,
  Users,
  BarChart3,
} from 'lucide-react';
import { motion } from "framer-motion";
import { useTranslations } from 'next-intl';

interface Feature {
  icon: React.ComponentType<{ className?: string }>;
  titleKey: string;
  descKey: string;
  accent: string;
}

const features: Feature[] = [
  { icon: Brain, titleKey: 'brandLearning', descKey: 'brandLearning', accent: 'text-palette-orange' },
  { icon: MessageCircle, titleKey: 'agentChat', descKey: 'agentChat', accent: 'text-purple-400' },
  { icon: PenTool, titleKey: 'contentCreation', descKey: 'contentCreation', accent: 'text-emerald-400' },
  { icon: Globe, titleKey: 'crossPlatform', descKey: 'crossPlatform', accent: 'text-sky-400' },
  { icon: Calendar, titleKey: 'scheduling', descKey: 'scheduling', accent: 'text-blue-400' },
  { icon: ImageIcon, titleKey: 'imageGeneration', descKey: 'imageGeneration', accent: 'text-pink-400' },
  { icon: Search, titleKey: 'webResearch', descKey: 'webResearch', accent: 'text-teal-400' },
  { icon: Users, titleKey: 'teamWorkspaces', descKey: 'teamWorkspaces', accent: 'text-indigo-400' },
  { icon: BarChart3, titleKey: 'analytics', descKey: 'analytics', accent: 'text-green-400' },
];

export default function AllFeaturesGrid() {
  const t = useTranslations('landing.allFeatures');

  return (
    <section className="py-20 md:py-28 bg-palette-dark relative">
      <div className="container mx-auto px-4 max-w-5xl">
        {/* Header */}
        <div className="text-center mb-14 md:mb-20">
          <motion.h2
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4 }}
            className="text-3xl sm:text-4xl md:text-5xl font-bold text-palette-cream leading-tight"
          >
            {t('title')}{' '}
            <span className="text-palette-orange">{t('titleHighlight')}</span>
          </motion.h2>
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4, delay: 0.1 }}
            className="mt-4 text-palette-cream/50 text-base md:text-lg max-w-2xl mx-auto"
          >
            {t('subtitle')}
          </motion.p>
        </div>

        {/* Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-px bg-palette-cream/[0.06] rounded-2xl overflow-hidden border border-palette-cream/[0.06]">
          {features.map((feature, i) => {
            const Icon = feature.icon;
            return (
              <motion.div
                key={i}
                initial={{ opacity: 0 }}
                whileInView={{ opacity: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.35, delay: i * 0.06 }}
                className="bg-palette-dark p-7 md:p-9 group"
              >
                <Icon className={`w-6 h-6 ${feature.accent} mb-5`} />
                <h3 className="text-lg font-semibold text-palette-cream mb-2">
                  {t(`features.${feature.titleKey}.title`)}
                </h3>
                <p className="text-sm text-palette-cream/45 leading-relaxed">
                  {t(`features.${feature.descKey}.description`)}
                </p>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
