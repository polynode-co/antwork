"use client";

import React from 'react';
import Image from 'next/image';
import { motion } from 'framer-motion';
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context-lite';
import { Button } from '@/components/ui/button';
import { 
  ArrowRight, 
  Sparkles, 
  Globe, 
  Calendar, 
  CheckCircle, 
  RefreshCw,
  Shield,
  Zap,
  Target,
  Megaphone,
  TrendingUp,
  Package,
  XCircle
} from 'lucide-react';
import { CampaignWorkflowDemo } from './campaign-workflow-demo';
import AnimatedStats from '@/components/landing/animated-stats';
import { useTranslations } from 'next-intl';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export function CampaignsPageContent() {
  const router = useRouter();
  const { user } = useAuth();
  const t = useTranslations('features.campaigns');

  const handleCTA = () => {
    if (user) {
      router.push('/workspace');
    } else {
      router.push('/login');
    }
  };

  const features = [
    {
      icon: Sparkles,
      title: t('features.aiGeneration.title'),
      description: t('features.aiGeneration.description'),
      color: '#8b5cf6'
    },
    {
      icon: Globe,
      title: t('features.multiPlatform.title'),
      description: t('features.multiPlatform.description'),
      color: '#3b82f6'
    },
    {
      icon: Calendar,
      title: t('features.smartScheduling.title'),
      description: t('features.smartScheduling.description'),
      color: '#10b981'
    },
    {
      icon: CheckCircle,
      title: t('features.reviewApproval.title'),
      description: t('features.reviewApproval.description'),
      color: '#f59e0b'
    },
    {
      icon: RefreshCw,
      title: t('features.flexible.title'),
      description: t('features.flexible.description'),
      color: '#ec4899'
    },
    {
      icon: Shield,
      title: t('features.brandConsistency.title'),
      description: t('features.brandConsistency.description'),
      color: '#ff6d1f'
    }
  ];

  const useCases = [
    {
      icon: Package,
      title: t('useCases.productLaunch.title'),
      description: t('useCases.productLaunch.description')
    },
    {
      icon: Megaphone,
      title: t('useCases.eventPromotion.title'),
      description: t('useCases.eventPromotion.description')
    },
    {
      icon: TrendingUp,
      title: t('useCases.contentSeries.title'),
      description: t('useCases.contentSeries.description')
    },
    {
      icon: Sparkles,
      title: t('useCases.seasonal.title'),
      description: t('useCases.seasonal.description')
    },
    {
      icon: Target,
      title: t('useCases.awareness.title'),
      description: t('useCases.awareness.description')
    }
  ];

  return (
    <div className="bg-palette-dark min-h-screen">
      {/* Add padding for fixed header */}
      <div className="pt-20">
        {/* Hero Section */}
        <section className="py-20 md:py-28 relative overflow-hidden">
          {/* Background Effects */}
          <div className="absolute inset-0 pointer-events-none">
            <div className="absolute top-20 left-10 w-96 h-96 bg-palette-orange/10 rounded-full blur-3xl"></div>
            <div className="absolute bottom-20 right-10 w-96 h-96 bg-purple-500/10 rounded-full blur-3xl"></div>
          </div>

          {/* Scattered Ants Decoration */}
          <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden opacity-20">
            <Image src="/logo.svg" alt="" width={35} height={35} className="absolute top-[20%] left-[10%] transform -rotate-12 brightness-0 invert" />
            <Image src="/logo.svg" alt="" width={28} height={28} className="absolute top-[40%] right-[15%] transform rotate-45 brightness-0 invert" />
            <Image src="/logo.svg" alt="" width={32} height={32} className="absolute top-[60%] left-[12%] transform rotate-20 brightness-0 invert" />
            <Image src="/logo.svg" alt="" width={40} height={40} className="absolute top-[30%] right-[8%] transform -rotate-30 brightness-0 invert" />
          </div>

          <Container className="relative z-10">
            <motion.div 
              className="max-w-4xl mx-auto text-center"
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6 }}
            >
              {/* Hero Icon */}
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: "spring", delay: 0.2 }}
                className="w-16 h-16 md:w-20 md:h-20 mx-auto mb-6 md:mb-8 bg-gradient-to-br from-palette-orange/20 to-purple-500/20 rounded-2xl flex items-center justify-center"
              >
                <Zap className="w-8 h-8 md:w-10 md:h-10 text-palette-orange" />
              </motion.div>

              <motion.h1
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className="text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-black text-palette-cream mb-6 leading-tight"
              >
                {t('hero.title')}
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 }}
                className="text-lg md:text-xl lg:text-2xl text-palette-cream/70 mb-8 leading-relaxed px-4"
              >
                {t('hero.subtitle')}
              </motion.p>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.4 }}
              >
                <Button
                  onClick={handleCTA}
                  size="lg"
                  className="group bg-gradient-to-r from-palette-orange to-palette-orange/80 hover:from-palette-orange/90 hover:to-palette-orange/70 text-white font-bold px-6 py-5 md:px-8 md:py-6 text-base md:text-lg shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 rounded-xl"
                >
                  {t('hero.cta')}
                  <ArrowRight className="w-4 h-4 md:w-5 md:h-5 ml-2 group-hover:translate-x-1 transition-transform" />
                </Button>
              </motion.div>
            </motion.div>
          </Container>
        </section>

        {/* Wave Divider */}
        <div className="relative h-24 bg-palette-dark">
          <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill="#2a2a2a" className="fill-palette-dark-lighter" opacity="0.8"/>
            <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill="#2a2a2a" className="fill-palette-dark-lighter"/>
          </svg>
        </div>

        {/* Workflow Demo Section */}
        <section className="py-24 md:py-32 bg-palette-dark-lighter">
          <Container>
            <CampaignWorkflowDemo />
          </Container>
        </section>

        {/* Wave Divider */}
        <div className="relative h-24 bg-palette-dark-lighter">
          <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill="#222222" className="fill-palette-dark" opacity="0.8"/>
            <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill="#222222" className="fill-palette-dark"/>
          </svg>
        </div>

        {/* Features Grid */}
        <section className="py-24 md:py-32 bg-palette-dark">
          <Container>
            <div className="text-center mb-16 max-w-3xl mx-auto">
              <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
                {t('features.title')}
              </h2>
            </div>

            <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {features.map((feature, index) => {
                const Icon = feature.icon;
                return (
                  <motion.div
                    key={index}
                    initial={{ opacity: 0, y: 20 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.5, delay: index * 0.1 }}
                    className="group bg-gradient-to-br from-palette-dark-lighter to-[#1a1a1a] border border-palette-cream/10 hover:border-palette-orange/30 rounded-2xl p-6 md:p-8 transition-all duration-300 hover:scale-105"
                  >
                    <div 
                      className="w-14 h-14 rounded-xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform"
                      style={{ backgroundColor: `${feature.color}20` }}
                    >
                      <Icon className="w-7 h-7" style={{ color: feature.color }} />
                    </div>
                    <h3 className="text-xl font-bold text-palette-cream mb-3">
                      {feature.title}
                    </h3>
                    <p className="text-palette-cream/70 leading-relaxed">
                      {feature.description}
                    </p>
                  </motion.div>
                );
              })}
            </div>
          </Container>
        </section>

        {/* Animated Stats */}
        <AnimatedStats />

        {/* Wave Divider */}
        <div className="relative h-24 bg-palette-dark">
          <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill="#2a2a2a" className="fill-palette-dark-lighter" opacity="0.8"/>
            <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill="#2a2a2a" className="fill-palette-dark-lighter"/>
          </svg>
        </div>

        {/* Benefits Section */}
        <section className="py-24 md:py-32 bg-palette-dark-lighter">
          <Container>
            <div className="text-center mb-16 max-w-3xl mx-auto">
              <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
                {t('benefits.title')}
              </h2>
            </div>

            <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-8">
              {/* Before */}
              <motion.div
                initial={{ opacity: 0, x: -30 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.6 }}
                className="bg-gradient-to-br from-red-500/10 to-red-500/5 border border-red-500/20 rounded-2xl p-6 md:p-8"
              >
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-10 h-10 md:w-12 md:h-12 rounded-full bg-red-500/20 flex items-center justify-center flex-shrink-0">
                    <XCircle className="w-5 h-5 md:w-6 md:h-6 text-red-400" />
                  </div>
                  <h3 className="text-xl md:text-2xl font-bold text-palette-cream">
                    {t('benefits.before.title')}
                  </h3>
                </div>
                <ul className="space-y-3">
                  <li className="flex items-start gap-3">
                    <span className="text-red-400 mt-1">×</span>
                    <span className="text-palette-cream/70">{t('benefits.before.point1')}</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="text-red-400 mt-1">×</span>
                    <span className="text-palette-cream/70">{t('benefits.before.point2')}</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="text-red-400 mt-1">×</span>
                    <span className="text-palette-cream/70">{t('benefits.before.point3')}</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="text-red-400 mt-1">×</span>
                    <span className="text-palette-cream/70">{t('benefits.before.point4')}</span>
                  </li>
                </ul>
              </motion.div>

              {/* After */}
              <motion.div
                initial={{ opacity: 0, x: 30 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.6 }}
                className="bg-gradient-to-br from-green-500/10 to-green-500/5 border border-green-500/20 rounded-2xl p-6 md:p-8"
              >
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-10 h-10 md:w-12 md:h-12 rounded-full bg-green-500/20 flex items-center justify-center flex-shrink-0">
                    <CheckCircle className="w-5 h-5 md:w-6 md:h-6 text-green-400" />
                  </div>
                  <h3 className="text-xl md:text-2xl font-bold text-palette-cream">
                    {t('benefits.after.title')}
                  </h3>
                </div>
                <ul className="space-y-3">
                  <li className="flex items-start gap-3">
                    <CheckCircle className="w-5 h-5 text-green-400 mt-0.5 flex-shrink-0" />
                    <span className="text-palette-cream/70">{t('benefits.after.point1')}</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <CheckCircle className="w-5 h-5 text-green-400 mt-0.5 flex-shrink-0" />
                    <span className="text-palette-cream/70">{t('benefits.after.point2')}</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <CheckCircle className="w-5 h-5 text-green-400 mt-0.5 flex-shrink-0" />
                    <span className="text-palette-cream/70">{t('benefits.after.point3')}</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <CheckCircle className="w-5 h-5 text-green-400 mt-0.5 flex-shrink-0" />
                    <span className="text-palette-cream/70">{t('benefits.after.point4')}</span>
                  </li>
                </ul>
              </motion.div>
            </div>
          </Container>
        </section>

        {/* Wave Divider */}
        <div className="relative h-24 bg-palette-dark-lighter">
          <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill="#222222" className="fill-palette-dark" opacity="0.8"/>
            <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill="#222222" className="fill-palette-dark"/>
          </svg>
        </div>

        {/* Use Cases Section */}
        <section className="py-24 md:py-32 bg-palette-dark relative overflow-hidden">
          {/* Background decoration */}
          <div className="absolute inset-0 opacity-5">
            <div className="absolute top-20 left-10 w-72 h-72 bg-palette-orange rounded-full blur-3xl"></div>
            <div className="absolute bottom-20 right-10 w-96 h-96 bg-purple-500 rounded-full blur-3xl"></div>
          </div>

          <Container className="relative z-10">
            <div className="text-center mb-16 max-w-3xl mx-auto">
              <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
                {t('useCases.title')}
              </h2>
            </div>

            <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {useCases.map((useCase, index) => {
                const Icon = useCase.icon;

                return (
                  <motion.div
                    key={index}
                    initial={{ opacity: 0, scale: 0.9 }}
                    whileInView={{ opacity: 1, scale: 1 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.5, delay: index * 0.1 }}
                    className="group bg-gradient-to-br from-palette-dark-lighter to-palette-dark border border-palette-cream/10 hover:border-palette-orange/40 rounded-2xl p-6 transition-all duration-300 hover:scale-105 hover:shadow-xl"
                  >
                    <div className="w-14 h-14 bg-palette-orange/10 rounded-xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                      <Icon className="w-7 h-7 text-palette-orange" />
                    </div>

                    <h3 className="text-lg font-bold text-palette-cream mb-2">
                      {useCase.title}
                    </h3>
                    
                    <p className="text-palette-cream/70 text-sm leading-relaxed">
                      {useCase.description}
                    </p>
                  </motion.div>
                );
              })}
            </div>
          </Container>
        </section>

        {/* Wave Divider */}
        <div className="relative h-24 bg-palette-dark">
          <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill="#2a2a2a" className="fill-palette-dark-lighter" opacity="0.8"/>
            <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill="#2a2a2a" className="fill-palette-dark-lighter"/>
          </svg>
        </div>

        {/* CTA Section */}
        <section className="py-24 md:py-32 bg-palette-dark-lighter relative overflow-hidden">
          <div className="absolute inset-0 pointer-events-none">
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] bg-gradient-to-br from-palette-orange/20 via-purple-500/10 to-transparent rounded-full blur-3xl"></div>
          </div>

          <Container className="relative z-10">
            <motion.div
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
              className="max-w-4xl mx-auto text-center"
            >
              <div className="w-14 h-14 md:w-16 md:h-16 mx-auto mb-6 bg-gradient-to-br from-palette-orange to-purple-500 rounded-2xl flex items-center justify-center">
                <Zap className="w-7 h-7 md:w-8 md:h-8 text-white" />
              </div>

              <h2 className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-black text-palette-cream mb-6 px-4">
                {t('cta.title')}
              </h2>

              <p className="text-lg md:text-xl text-palette-cream/70 mb-8 max-w-2xl mx-auto px-4">
                {t('cta.description')}
              </p>

              <Button
                onClick={handleCTA}
                size="lg"
                className="group bg-gradient-to-r from-palette-orange to-purple-500 hover:from-palette-orange/90 hover:to-purple-500/90 text-white font-bold px-8 py-5 md:px-10 md:py-6 text-base md:text-lg shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 rounded-xl"
              >
                {t('cta.button')}
                <ArrowRight className="w-4 h-4 md:w-5 md:h-5 ml-2 group-hover:translate-x-1 transition-transform" />
              </Button>

              {!user && (
                <p className="mt-4 text-sm text-palette-cream/50">
                  No credit card required • Start free trial
                </p>
              )}
            </motion.div>
          </Container>
        </section>
      </div>
    </div>
  );
}
