"use client";

import React from "react";
import Link from "next/link";
import { 
  Sparkles, 
  Calendar, 
  Users, 
  MessageSquare,
  Target,
  Hash,
  Image as ImageIcon,
  Layers,
  BarChart3,
  Globe,
  Shield,
  FolderOpen,
  Share2,
  CheckCircle2,
  Search,
  TrendingUp,
  Cpu,
  Archive
} from 'lucide-react';
import { motion } from "framer-motion";
import { useTranslations } from 'next-intl';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

interface Feature {
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  title: string;
  description: string;
  color: string;
  bgColor: string;
  borderColor: string;
}

export default function AllFeaturesGrid() {
  const t = useTranslations('landing.allFeatures');
  
  const features: Feature[] = [
    {
      icon: Sparkles,
      title: t('features.brandDnaExtraction.title'),
      description: t('features.brandDnaExtraction.description'),
      color: "#ff6d1f",
      bgColor: "bg-palette-orange/10",
      borderColor: "border-palette-orange/20"
    },
    {
      icon: Cpu,
      title: t('features.aiContentGeneration.title'),
      description: t('features.aiContentGeneration.description'),
      color: "#8b5cf6",
      bgColor: "bg-purple-500/10",
      borderColor: "border-purple-500/20"
    },
    {
      icon: Target,
      title: t('features.smartCampaigns.title'),
      description: t('features.smartCampaigns.description'),
      color: "#10b981",
      bgColor: "bg-green-500/10",
      borderColor: "border-green-500/20"
    },
    {
      icon: Calendar,
      title: t('features.intelligentScheduling.title'),
      description: t('features.intelligentScheduling.description'),
      color: "#3b82f6",
      bgColor: "bg-blue-500/10",
      borderColor: "border-blue-500/20"
    },
    {
      icon: MessageSquare,
      title: t('features.aiChatAssistant.title'),
      description: t('features.aiChatAssistant.description'),
      color: "#f59e0b",
      bgColor: "bg-amber-500/10",
      borderColor: "border-amber-500/20"
    },
    {
      icon: Hash,
      title: t('features.smartHashtagGeneration.title'),
      description: t('features.smartHashtagGeneration.description'),
      color: "#ec4899",
      bgColor: "bg-pink-500/10",
      borderColor: "border-pink-500/20"
    },
    {
      icon: Layers,
      title: t('features.multiMediaPosts.title'),
      description: t('features.multiMediaPosts.description'),
      color: "#a855f7",
      bgColor: "bg-purple-600/10",
      borderColor: "border-purple-600/20"
    },
    {
      icon: ImageIcon,
      title: t('features.mediaLibrary.title'),
      description: t('features.mediaLibrary.description'),
      color: "#f97316",
      bgColor: "bg-orange-500/10",
      borderColor: "border-orange-500/20"
    },
    {
      icon: CheckCircle2,
      title: t('features.postApprovalWorkflow.title'),
      description: t('features.postApprovalWorkflow.description'),
      color: "#22c55e",
      bgColor: "bg-green-600/10",
      borderColor: "border-green-600/20"
    },
    {
      icon: Users,
      title: t('features.teamCollaboration.title'),
      description: t('features.teamCollaboration.description'),
      color: "#6366f1",
      bgColor: "bg-indigo-500/10",
      borderColor: "border-indigo-500/20"
    },
    {
      icon: FolderOpen,
      title: t('features.multiWorkspaceManagement.title'),
      description: t('features.multiWorkspaceManagement.description'),
      color: "#8b5cf6",
      bgColor: "bg-violet-500/10",
      borderColor: "border-violet-500/20"
    },
    {
      icon: Globe,
      title: t('features.platformSupport.title'),
      description: t('features.platformSupport.description'),
      color: "#0ea5e9",
      bgColor: "bg-sky-500/10",
      borderColor: "border-sky-500/20"
    },
    {
      icon: Share2,
      title: t('features.crossPlatformPublishing.title'),
      description: t('features.crossPlatformPublishing.description'),
      color: "#d946ef",
      bgColor: "bg-fuchsia-500/10",
      borderColor: "border-fuchsia-500/20"
    },
    {
      icon: Search,
      title: t('features.ragPoweredAi.title'),
      description: t('features.ragPoweredAi.description'),
      color: "#ff6d1f",
      bgColor: "bg-palette-orange/10",
      borderColor: "border-palette-orange/20"
    },
    {
      icon: TrendingUp,
      title: t('features.platformSpecificOptimization.title'),
      description: t('features.platformSpecificOptimization.description'),
      color: "#10b981",
      bgColor: "bg-emerald-500/10",
      borderColor: "border-emerald-500/20"
    },
    {
      icon: BarChart3,
      title: t('features.contentCalendarView.title'),
      description: t('features.contentCalendarView.description'),
      color: "#f59e0b",
      bgColor: "bg-amber-600/10",
      borderColor: "border-amber-600/20"
    },
    {
      icon: Archive,
      title: t('features.postManagement.title'),
      description: t('features.postManagement.description'),
      color: "#64748b",
      bgColor: "bg-slate-500/10",
      borderColor: "border-slate-500/20"
    },
    {
      icon: Shield,
      title: t('features.enterpriseSecurity.title'),
      description: t('features.enterpriseSecurity.description'),
      color: "#dc2626",
      bgColor: "bg-red-500/10",
      borderColor: "border-red-500/20"
    }
  ];

  return (
    <section className="py-24 md:py-32 bg-palette-dark-lighter relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-20 left-10 w-96 h-96 bg-palette-blue/5 rounded-full blur-3xl"></div>
        <div className="absolute bottom-20 right-10 w-96 h-96 bg-palette-orange/5 rounded-full blur-3xl"></div>
      </div>

      <Container className="relative z-10">
        {/* Header */}
        <div className="text-center mb-16 md:mb-20 max-w-3xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="inline-block"
          >
            <span className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-palette-orange/10 border border-palette-orange/20 text-palette-orange text-sm font-semibold mb-6">
              <Sparkles className="w-4 h-4" />
              {t('badge')}
            </span>
          </motion.div>

          <motion.h2
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-cream mb-6 leading-tight"
          >
            {t('title')}
            <br />
            <span className="text-palette-orange">{t('titleHighlight')}</span> {t('titleSuffix')}
          </motion.h2>
          
          <motion.p
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="text-lg md:text-xl text-palette-cream/70"
          >
            {t('subtitle')}
          </motion.p>
        </div>

        {/* Features Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 max-w-7xl mx-auto">
          {features.map((feature, index) => {
            const Icon = feature.icon;
            return (
              <motion.div
                key={index}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: index * 0.05 }}
                whileHover={{ scale: 1.02, y: -4 }}
                className="group bg-palette-dark border border-palette-cream/10 rounded-2xl p-6 hover:border-palette-orange/30 transition-all duration-300 hover:shadow-xl hover:shadow-palette-orange/5"
              >
                {/* Icon */}
                <div className={`w-14 h-14 ${feature.bgColor} rounded-xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform duration-300 border ${feature.borderColor}`}>
                  <Icon className="w-7 h-7" style={{ color: feature.color }} />
                </div>

                {/* Title */}
                <h3 className="text-xl font-bold text-palette-cream mb-3 group-hover:text-palette-orange transition-colors">
                  {feature.title}
                </h3>
                
                {/* Description */}
                <p className="text-palette-cream/70 text-sm leading-relaxed">
                  {feature.description}
                </p>
              </motion.div>
            );
          })}
        </div>

        {/* CTA Section */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, delay: 0.3 }}
          className="mt-16 text-center"
        >
          <p className="text-palette-cream/60 text-sm mb-6">
            {t('cta.note')}
          </p>
          <Link
            href="/onboarding"
            className="inline-flex items-center gap-2 px-8 py-4 bg-palette-orange text-white font-bold rounded-xl hover:bg-palette-orange/90 transition-colors shadow-lg shadow-palette-orange/20 hover:shadow-xl hover:shadow-palette-orange/30"
          >
            {t('cta.button')}
            <Sparkles className="w-5 h-5" />
          </Link>
        </motion.div>
      </Container>
    </section>
  );
}
