"use client";

import React from "react";
import { useTranslations } from 'next-intl';
import Image from "next/image";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Sparkles, Palette, Users, Target, ArrowRight, Globe, BarChart3, Share2 } from "lucide-react";
import { motion } from "framer-motion";

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function BrandDnaDemo() {
  const t = useTranslations('landing.brandDnaDemo');

  const signals = [
    {
      icon: Globe,
      color: "#4A9EFF",
      title: t('signals.website.title'),
      description: t('signals.website.description'),
      delay: 0.2,
    },
    {
      icon: Share2,
      color: "#9333EA",
      title: t('signals.socials.title'),
      description: t('signals.socials.description'),
      delay: 0.4,
    },
    {
      icon: BarChart3,
      color: "#10B981",
      title: t('signals.performance.title'),
      description: t('signals.performance.description'),
      delay: 0.6,
    },
  ];

  // Sample extracted data for demo
  const extractedData = {
    identity: {
      colors: ["#FF6D1F", "#222222", "#F5E7C6"],
      logo: "/logo.svg",
      brandName: "Antwork",
      typography: {
        primary: "Inter",
        secondary: "System UI"
      }
    },
    voice: [
      t('voiceItems.professional'),
      t('voiceItems.clear'),
      t('voiceItems.actionOriented'),
      t('voiceItems.transparent')
    ],
    audience: [
      t('audienceItems.marketingTeams'),
      t('audienceItems.agencyOwners'),
      t('audienceItems.saasFounders'),
      t('audienceItems.contentCreators')
    ]
  };

  return (
    <section id="brand-dna-demo" className="py-24 md:py-32 bg-palette-dark relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-20 left-10 w-96 h-96 bg-palette-orange/10 rounded-full blur-3xl animate-pulse"></div>
        <div className="absolute bottom-20 right-10 w-72 h-72 bg-palette-blue/10 rounded-full blur-3xl animate-pulse delay-1000"></div>
      </div>

      <Container className="relative z-10">
        <div className="text-center mb-16 md:mb-20 max-w-3xl mx-auto">
          <motion.h2
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-cream mb-6 leading-tight"
          >
            {t('title')}
          </motion.h2>

          <motion.p
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="text-lg md:text-xl text-palette-cream/70"
          >
            {t('subtitle')}
          </motion.p>
        </div>

        <div className="max-w-6xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch relative">
            {/* Left: Data Signals */}
            <motion.div
              initial={{ opacity: 0, x: -50 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
              className="space-y-6 flex flex-col"
            >
              <Card className="bg-palette-dark-lighter border-palette-cream/10 p-8 shadow-xl flex-1 flex flex-col h-full">
                <h3 className="text-2xl font-bold text-palette-cream mb-6">
                  {t('signalsTitle')}
                </h3>

                <div className="space-y-4 flex-1">
                  {signals.map((signal, idx) => (
                    <motion.div
                      key={idx}
                      initial={{ opacity: 0, x: -30 }}
                      whileInView={{ opacity: 1, x: 0 }}
                      viewport={{ once: true }}
                      transition={{ duration: 0.5, delay: signal.delay }}
                      className="group"
                    >
                      <div
                        className="p-5 rounded-xl border transition-all duration-300 hover:scale-[1.02]"
                        style={{
                          borderColor: `${signal.color}30`,
                          backgroundColor: `${signal.color}08`
                        }}
                      >
                        <div className="flex items-start gap-4">
                          <motion.div
                            animate={{
                              scale: [1, 1.1, 1],
                              opacity: [0.7, 1, 0.7]
                            }}
                            transition={{
                              duration: 3,
                              repeat: Infinity,
                              ease: "easeInOut",
                              delay: idx * 0.5
                            }}
                            className="flex-shrink-0 w-10 h-10 rounded-lg flex items-center justify-center"
                            style={{ backgroundColor: `${signal.color}20` }}
                          >
                            <signal.icon className="w-5 h-5" style={{ color: signal.color }} />
                          </motion.div>
                          <div className="flex-1">
                            <h4 className="text-base font-semibold text-palette-cream mb-1">
                              {signal.title}
                            </h4>
                            <p className="text-sm text-palette-cream/60 leading-relaxed">
                              {signal.description}
                            </p>
                          </div>
                        </div>
                        {/* Animated data flow line */}
                        <div className="mt-3 h-1 bg-palette-cream/5 rounded-full overflow-hidden">
                          <motion.div
                            initial={{ x: "-100%" }}
                            animate={{ x: "100%" }}
                            transition={{
                              duration: 2,
                              repeat: Infinity,
                              ease: "linear",
                              delay: idx * 0.3
                            }}
                            className="h-full w-1/3 rounded-full"
                            style={{
                              background: `linear-gradient(to right, transparent, ${signal.color}, transparent)`
                            }}
                          />
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </div>

                {/* Convergence indicator */}
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.5, delay: 0.8 }}
                  className="mt-6 pt-4 border-t border-palette-cream/10 flex items-center justify-center gap-2 text-sm text-palette-cream/50"
                >
                  <Sparkles className="w-4 h-4 text-palette-orange" />
                  <span>{t('signalsConverge')}</span>
                </motion.div>
              </Card>
            </motion.div>

            {/* Arrow between cards */}
            <motion.div
              initial={{ opacity: 0, scale: 0 }}
              whileInView={{ opacity: 1, scale: 1 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, delay: 0.3 }}
              className="hidden lg:flex absolute left-[calc(50%-2rem)] top-1/2 -translate-x-1/2 -translate-y-1/2 z-10"
            >
              <motion.div
                animate={{ x: [0, 8, 0] }}
                transition={{
                  duration: 2,
                  repeat: Infinity,
                  ease: "easeInOut"
                }}
                className="bg-palette-dark-lighter border border-palette-orange/30 rounded-full p-3 shadow-lg"
              >
                <ArrowRight className="w-6 h-6 text-palette-orange" />
              </motion.div>
            </motion.div>

            {/* Right: Extracted Results (hidden on mobile) */}
            <motion.div
              initial={{ opacity: 0, x: 50 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: 0.2 }}
              className="hidden lg:flex flex-col"
            >
              <Card className="bg-palette-dark-lighter border-palette-cream/10 p-8 shadow-xl flex-1 flex flex-col h-full">
                <h3 className="text-2xl font-bold text-palette-cream mb-6">
                  {t('complete')}
                </h3>

                <Tabs defaultValue="identity" className="w-full">
                  <TabsList className="grid w-full grid-cols-3 mb-6 bg-[#1a1a1a] p-1 rounded-lg">
                    <TabsTrigger
                      value="identity"
                      className="data-[state=active]:bg-palette-orange data-[state=active]:text-white text-palette-cream/70 rounded-md"
                    >
                      <Palette className="w-5 h-5 sm:w-4 sm:h-4 sm:mr-2 flex-shrink-0" />
                      <span className="hidden sm:inline truncate">{t('extracted.identity')}</span>
                    </TabsTrigger>
                    <TabsTrigger
                      value="voice"
                      className="data-[state=active]:bg-palette-orange data-[state=active]:text-white text-palette-cream/70 rounded-md"
                    >
                      <Target className="w-5 h-5 sm:w-4 sm:h-4 sm:mr-2 flex-shrink-0" />
                      <span className="hidden sm:inline truncate">{t('extracted.voice')}</span>
                    </TabsTrigger>
                    <TabsTrigger
                      value="audience"
                      className="data-[state=active]:bg-palette-orange data-[state=active]:text-white text-palette-cream/70 rounded-md"
                    >
                      <Users className="w-5 h-5 sm:w-4 sm:h-4 sm:mr-2 flex-shrink-0" />
                      <span className="hidden sm:inline truncate">{t('extracted.audience')}</span>
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="identity" className="space-y-6 flex-1 flex flex-col">
                    {/* Visual logo preview */}
                    <div>
                      <p className="text-sm text-palette-cream/60 mb-3">{t('identitySection.logoDetected')}</p>
                      <div className="flex justify-start">
                        <Image
                          src={extractedData.identity.logo}
                          alt="Brand Logo"
                          width={60}
                          height={60}
                          className="brightness-0 invert opacity-80"
                        />
                      </div>
                    </div>

                    {/* Typography */}
                    <div>
                      <p className="text-sm text-palette-cream/60 mb-3">{t('identitySection.typography')}</p>
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-palette-cream/80 font-medium">{t('identitySection.primary')}:</span>
                          <span className="text-sm text-palette-cream/60 font-mono">{extractedData.identity.typography.primary}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-palette-cream/80 font-medium">{t('identitySection.secondary')}:</span>
                          <span className="text-sm text-palette-cream/60 font-mono">{extractedData.identity.typography.secondary}</span>
                        </div>
                      </div>
                    </div>

                    <div>
                      <p className="text-sm text-palette-cream/60 mb-3">{t('identitySection.brandColors')}</p>
                      <div className="flex gap-3">
                        {extractedData.identity.colors.map((color, idx) => (
                          <motion.div
                            key={idx}
                            initial={{ opacity: 0, scale: 0.8, y: 20 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            transition={{
                              delay: 0.4 + idx * 0.15,
                              type: "spring",
                              stiffness: 200
                            }}
                            className="relative group"
                          >
                            <motion.div
                              className="w-16 h-16 rounded-lg shadow-lg border-2 border-palette-cream/20 group-hover:scale-110 transition-transform cursor-pointer relative overflow-hidden"
                              style={{ backgroundColor: color }}
                              whileHover={{
                                rotate: [0, -5, 5, -5, 0],
                                transition: { duration: 0.5 }
                              }}
                            >
                              {/* Shimmer effect */}
                              <motion.div
                                className="absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent"
                                initial={{ x: "-100%" }}
                                animate={{ x: "200%" }}
                                transition={{
                                  duration: 2,
                                  repeat: Infinity,
                                  repeatDelay: 1,
                                  ease: "linear"
                                }}
                              />
                            </motion.div>
                            <div className="absolute -bottom-6 left-1/2 -translate-x-1/2 text-xs text-palette-cream/50 font-mono">
                              {color}
                            </div>
                          </motion.div>
                        ))}
                      </div>
                    </div>
                  </TabsContent>

                  <TabsContent value="voice" className="space-y-3">
                    {extractedData.voice.map((tone, idx) => (
                      <motion.div
                        key={idx}
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: idx * 0.1 }}
                      >
                        <Badge className="bg-palette-orange/10 text-palette-cream border-palette-orange/20 px-4 py-2 text-sm">
                          {tone}
                        </Badge>
                      </motion.div>
                    ))}
                  </TabsContent>

                  <TabsContent value="audience" className="space-y-3">
                    {extractedData.audience.map((segment, idx) => (
                      <motion.div
                        key={idx}
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: idx * 0.1 }}
                        className="flex items-center gap-3 text-palette-cream/80 bg-[#1a1a1a] p-3 rounded-lg"
                      >
                        <Users className="w-4 h-4 text-palette-orange" />
                        <span>{segment}</span>
                      </motion.div>
                    ))}
                  </TabsContent>
                </Tabs>

                <div className="mt-6 pt-6 border-t border-palette-cream/10">
                  <button className="text-palette-orange hover:text-palette-orange/80 font-semibold text-sm transition-colors">
                    {t('extracted.viewFullProfile')} →
                  </button>
                </div>
              </Card>
            </motion.div>
          </div>
        </div>
      </Container>
    </section>
  );
}
