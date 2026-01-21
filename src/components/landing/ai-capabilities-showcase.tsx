"use client";

import React, { useState } from "react";
import { useTranslations } from 'next-intl';
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Sparkles, Zap, MessageSquare, CheckCircle2, XCircle, Target } from "lucide-react";
import { motion } from "framer-motion";
import { CitationText } from "@/components/ui/citation-text";

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function AICapabilitiesShowcase() {
  const t = useTranslations('landing.aiCapabilities');
  const [activeTab, setActiveTab] = useState("content");

  const sampleCitations = [
    { index: 1, uri: "https://example.com", title: "Product Documentation" },
    { index: 2, uri: "https://example.com/blog", title: "Company Blog" }
  ];

  return (
    <section id="ai-capabilities" className="py-24 md:py-32 bg-[#222222] relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-20 right-10 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl animate-pulse"></div>
        <div className="absolute bottom-20 left-10 w-72 h-72 bg-[#ff6d1f]/10 rounded-full blur-3xl animate-pulse delay-1000"></div>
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
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="grid w-full grid-cols-3 mb-12 md:mb-16 bg-[#2a2a2a] p-1 rounded-xl border border-palette-cream/10">
              <TabsTrigger 
                value="content" 
                className="data-[state=active]:bg-[#ff6d1f] data-[state=active]:text-white text-palette-cream font-semibold rounded-lg transition-all"
              >
                <Sparkles className="w-5 h-5 md:w-4 md:h-4 md:mr-2 flex-shrink-0" />
                <span className="hidden md:inline truncate">{t('contentGeneration.title')}</span>
              </TabsTrigger>
              <TabsTrigger 
                value="campaign" 
                className="data-[state=active]:bg-[#ff6d1f] data-[state=active]:text-white text-palette-cream font-semibold rounded-lg transition-all"
              >
                <Zap className="w-5 h-5 md:w-4 md:h-4 md:mr-2 flex-shrink-0" />
                <span className="hidden md:inline truncate">{t('campaignIntelligence.title')}</span>
              </TabsTrigger>
              <TabsTrigger 
                value="chat" 
                className="data-[state=active]:bg-[#ff6d1f] data-[state=active]:text-white text-palette-cream font-semibold rounded-lg transition-all"
              >
                <MessageSquare className="w-5 h-5 md:w-4 md:h-4 md:mr-2 flex-shrink-0" />
                <span className="hidden md:inline truncate">{t('aiChat.title')}</span>
              </TabsTrigger>
            </TabsList>

            {/* Content Generation Tab */}
            <TabsContent value="content">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5 }}
              >
                <div className="text-center mb-6 md:mb-8">
                  <h3 className="text-xl md:text-2xl lg:text-3xl font-bold text-palette-cream mb-2 md:mb-3 px-4">
                    {t('contentGeneration.subtitle')}
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
                  {/* Generic AI */}
                  <motion.div
                    initial={{ opacity: 0, x: -30 }}
                    whileInView={{ opacity: 1, x: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.6 }}
                  >
                    <Card className="bg-[#2a2a2a] border-red-500/30 p-4 md:p-6 relative overflow-hidden h-full">
                      {/* Dull background effect */}
                      <div className="absolute inset-0 bg-gradient-to-br from-red-500/5 to-transparent opacity-50" />
                      
                      <div className="relative z-10">
                        <div className="absolute top-4 right-4">
                          <motion.div
                            animate={{ scale: [1, 1.2, 1] }}
                            transition={{ duration: 2, repeat: Infinity }}
                          >
                            <XCircle className="w-6 h-6 text-red-500" />
                          </motion.div>
                        </div>
                        <Badge className="bg-red-500/10 text-red-400 border-red-500/20 mb-4">
                          {t('contentGeneration.generic')}
                        </Badge>
                        
                        {/* Visual representation of generic text */}
                        <div className="mb-4 p-3 md:p-4 bg-[#1a1a1a] rounded-lg border border-red-500/10">
                          <motion.p 
                            className="text-sm md:text-base text-palette-cream/50 italic leading-relaxed"
                            initial={{ opacity: 0.5 }}
                            animate={{ opacity: [0.5, 0.7, 0.5] }}
                            transition={{ duration: 3, repeat: Infinity }}
                          >
                            {t('contentGeneration.genericExample')}
                          </motion.p>
                        </div>

                        {/* Visual lack of features */}
                        <div className="mt-6 pt-6 border-t border-palette-cream/10 space-y-3">
                          {[
                            { label: t('contentGeneration.genericFeatures.genericVoice'), delay: 0 },
                            { label: t('contentGeneration.genericFeatures.noSources'), delay: 0.1 },
                            { label: t('contentGeneration.genericFeatures.oneSizeFitsAll'), delay: 0.2 }
                          ].map((item, idx) => (
                            <motion.div
                              key={idx}
                              initial={{ opacity: 0, x: -20 }}
                              whileInView={{ opacity: 1, x: 0 }}
                              viewport={{ once: true }}
                              transition={{ delay: item.delay }}
                              className="flex items-center gap-2 text-sm text-palette-cream/50"
                            >
                              <XCircle className="w-4 h-4 flex-shrink-0" />
                              <span className="line-through">{item.label}</span>
                            </motion.div>
                          ))}
                        </div>
                      </div>
                    </Card>
                  </motion.div>

                  {/* Antwork AI */}
                  <motion.div
                    initial={{ opacity: 0, x: 30 }}
                    whileInView={{ opacity: 1, x: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.6 }}
                  >
                    <Card className="bg-[#2a2a2a] border-[#ff6d1f]/30 p-4 md:p-6 relative overflow-hidden h-full">
                      {/* Vibrant background effect */}
                      <motion.div 
                        className="absolute inset-0 bg-gradient-to-br from-[#ff6d1f]/10 to-transparent"
                        animate={{ 
                          opacity: [0.3, 0.5, 0.3],
                          scale: [1, 1.05, 1]
                        }}
                        transition={{ duration: 4, repeat: Infinity }}
                      />
                      
                      <div className="relative z-10">
                        <div className="absolute top-4 right-4">
                          <motion.div
                            animate={{ 
                              scale: [1, 1.1, 1],
                              rotate: [0, 10, 0]
                            }}
                            transition={{ duration: 2, repeat: Infinity }}
                          >
                            <CheckCircle2 className="w-6 h-6 text-[#ff6d1f]" />
                          </motion.div>
                        </div>
                        <Badge className="bg-[#ff6d1f]/10 text-[#ff6d1f] border-[#ff6d1f]/20 mb-4">
                          {t('contentGeneration.antwork')}
                        </Badge>
                        
                        {/* Visual representation with shimmer effect */}
                        <div className="mb-4 p-3 md:p-4 bg-[#1a1a1a] rounded-lg border border-[#ff6d1f]/20 relative overflow-hidden">
                          <motion.div
                            className="absolute inset-0 bg-gradient-to-r from-transparent via-[#ff6d1f]/10 to-transparent"
                            animate={{ x: ["-100%", "100%"] }}
                            transition={{ 
                              duration: 3,
                              repeat: Infinity,
                              repeatDelay: 2,
                              ease: "linear"
                            }}
                          />
                          <div className="relative text-sm md:text-base text-palette-cream/90 leading-relaxed">
                            <CitationText
                              text={t('contentGeneration.antworkExample')}
                              citations={sampleCitations}
                            />
                          </div>
                        </div>

                        <motion.div 
                          className="mt-4"
                          initial={{ scale: 0 }}
                          whileInView={{ scale: 1 }}
                          viewport={{ once: true }}
                          transition={{ type: "spring", delay: 0.3 }}
                        >
                          <Badge className="bg-palette-blue/10 text-palette-blue border-palette-blue/20 text-xs flex items-center gap-1 w-fit">
                            <Sparkles className="w-3 h-3" />
                            {t('contentGeneration.citations')}
                          </Badge>
                        </motion.div>

                        {/* Visual features with animated checkmarks */}
                        <div className="mt-6 pt-6 border-t border-palette-cream/10 space-y-3">
                          {[
                            { label: t('contentGeneration.feature1'), delay: 0 },
                            { label: t('contentGeneration.feature2'), delay: 0.1 },
                            { label: t('contentGeneration.feature3'), delay: 0.2 }
                          ].map((item, idx) => (
                            <motion.div
                              key={idx}
                              initial={{ opacity: 0, x: -20 }}
                              whileInView={{ opacity: 1, x: 0 }}
                              viewport={{ once: true }}
                              transition={{ delay: item.delay }}
                              className="flex items-center gap-2 text-sm text-palette-cream/80"
                            >
                              <motion.div
                                initial={{ scale: 0, rotate: -180 }}
                                whileInView={{ scale: 1, rotate: 0 }}
                                viewport={{ once: true }}
                                transition={{ 
                                  type: "spring",
                                  delay: item.delay + 0.2,
                                  stiffness: 200
                                }}
                              >
                                <CheckCircle2 className="w-4 h-4 text-[#ff6d1f] flex-shrink-0" />
                              </motion.div>
                              <span>{item.label}</span>
                            </motion.div>
                          ))}
                        </div>
                      </div>
                    </Card>
                  </motion.div>
                </div>
              </motion.div>
            </TabsContent>

            {/* Campaign Intelligence Tab */}
            <TabsContent value="campaign">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5 }}
              >
                <Card className="bg-[#2a2a2a] border-palette-cream/10 p-8 md:p-12">
                  <div className="text-center mb-8">
                    <h3 className="text-2xl md:text-3xl font-bold text-palette-cream mb-3">
                      {t('campaignIntelligence.subtitle')}
                    </h3>
                    <p className="text-lg text-palette-cream/70">
                      {t('campaignIntelligence.description')}
                    </p>
                  </div>

                  {/* Campaign timeline visualization with visual flow */}
                  <div className="space-y-4 max-w-2xl mx-auto relative">
                    {/* Visual flow line */}
                    <div className="absolute left-8 top-0 bottom-0 w-0.5 bg-gradient-to-b from-[#ff6d1f]/20 via-[#ff6d1f]/40 to-[#ff6d1f]/20 hidden md:block" />
                    
                    {[
                      { week: 1, theme: t('campaignIntelligence.themes.introduction'), posts: 6, platforms: ["Li", "X", "Fb"] },
                      { week: 2, theme: t('campaignIntelligence.themes.problemAwareness'), posts: 6, platforms: ["Li", "X", "Fb"] },
                      { week: 3, theme: t('campaignIntelligence.themes.solutionShowcase'), posts: 6, platforms: ["Li", "X", "Fb"] },
                      { week: 4, theme: t('campaignIntelligence.themes.socialProof'), posts: 6, platforms: ["Li", "X", "Fb"] },
                      { week: 5, theme: t('campaignIntelligence.themes.callToAction'), posts: 6, platforms: ["Li", "X", "Fb"] }
                    ].map((item, idx) => (
                      <motion.div
                        key={item.week}
                        initial={{ opacity: 0, x: -50 }}
                        whileInView={{ opacity: 1, x: 0 }}
                        viewport={{ once: true }}
                        transition={{ duration: 0.5, delay: idx * 0.1 }}
                        className="flex items-center gap-4 relative"
                      >
                        {/* Week indicator with pulse */}
                        <motion.div 
                          className="flex-shrink-0 w-16 text-sm font-semibold text-palette-cream/80 relative z-10"
                          animate={{ 
                            scale: [1, 1.05, 1],
                          }}
                          transition={{ 
                            duration: 2,
                            delay: idx * 0.3,
                            repeat: Infinity,
                            repeatDelay: 5
                          }}
                        >
                          <div className="bg-[#ff6d1f]/10 border-2 border-[#ff6d1f]/30 rounded-full w-12 h-12 flex items-center justify-center">
                            {item.week}
                          </div>
                        </motion.div>

                        <motion.div 
                          className="flex-1 bg-[#1a1a1a] rounded-xl p-4 border border-palette-cream/5 relative overflow-hidden group hover:border-[#ff6d1f]/20 transition-colors"
                          whileHover={{ scale: 1.02, y: -2 }}
                          transition={{ duration: 0.2 }}
                        >
                          {/* Animated background on hover */}
                          <motion.div
                            className="absolute inset-0 bg-gradient-to-r from-[#ff6d1f]/0 via-[#ff6d1f]/5 to-[#ff6d1f]/0 opacity-0 group-hover:opacity-100"
                            animate={{ x: ["-100%", "100%"] }}
                            transition={{ 
                              duration: 2,
                              repeat: Infinity,
                              ease: "linear"
                            }}
                          />

                          <div className="flex items-center gap-3 relative z-10">
                            {/* Platform icons with animation */}
                            <div className="flex -space-x-2">
                              {item.platforms.map((platform, pIdx) => (
                                <motion.div
                                  key={pIdx}
                                  initial={{ scale: 0, rotate: -180 }}
                                  whileInView={{ scale: 1, rotate: 0 }}
                                  viewport={{ once: true }}
                                  transition={{ 
                                    delay: idx * 0.1 + pIdx * 0.05,
                                    type: "spring",
                                    stiffness: 200
                                  }}
                                  whileHover={{ scale: 1.2, zIndex: 10 }}
                                  className={`w-8 h-8 rounded-full border-2 border-[#2a2a2a] flex items-center justify-center text-xs font-semibold cursor-pointer ${
                                    platform === "Li" ? "bg-blue-500/20 text-blue-400" :
                                    platform === "X" ? "bg-gray-800/80 text-gray-300" :
                                    "bg-blue-600/20 text-blue-400"
                                  }`}
                                >
                                  {platform}
                                </motion.div>
                              ))}
                            </div>

                            <div className="flex-1 text-sm text-palette-cream/70 font-medium">
                              {item.theme}
                            </div>

                            {/* Animated badge */}
                            <motion.div
                              initial={{ opacity: 0, scale: 0 }}
                              whileInView={{ opacity: 1, scale: 1 }}
                              viewport={{ once: true }}
                              transition={{ delay: idx * 0.1 + 0.2 }}
                            >
                              <Badge className="bg-[#ff6d1f]/10 text-[#ff6d1f] border-[#ff6d1f]/20 text-xs">
                                {t('campaignIntelligence.postsCount', { count: item.posts })}
                              </Badge>
                            </motion.div>
                          </div>

                          {/* Mini progress bar */}
                          <motion.div
                            className="mt-3 h-1 bg-[#2a2a2a] rounded-full overflow-hidden"
                            initial={{ opacity: 0 }}
                            whileInView={{ opacity: 1 }}
                            viewport={{ once: true }}
                            transition={{ delay: idx * 0.1 + 0.3 }}
                          >
                            <motion.div
                              className="h-full bg-gradient-to-r from-[#ff6d1f] to-palette-blue rounded-full"
                              initial={{ width: 0 }}
                              whileInView={{ width: "100%" }}
                              viewport={{ once: true }}
                              transition={{ 
                                delay: idx * 0.1 + 0.4,
                                duration: 0.8,
                                ease: "easeOut"
                              }}
                            />
                          </motion.div>
                        </motion.div>
                      </motion.div>
                    ))}
                  </div>

                  <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6">
                    {[
                      { value: t('campaignIntelligence.feature1'), label: t('campaignIntelligence.stats.generationTime'), icon: Zap, color: "#ff6d1f" },
                      { value: "100%", label: t('campaignIntelligence.feature2'), icon: CheckCircle2, color: "#ff6d1f" },
                      { value: "8+", label: t('campaignIntelligence.feature3'), icon: Target, color: "#ff6d1f" }
                    ].map((stat, idx) => (
                      <motion.div
                        key={idx}
                        initial={{ opacity: 0, scale: 0.8, y: 20 }}
                        whileInView={{ opacity: 1, scale: 1, y: 0 }}
                        viewport={{ once: true }}
                        transition={{ 
                          delay: idx * 0.1,
                          type: "spring",
                          stiffness: 200
                        }}
                        whileHover={{ scale: 1.05, y: -5 }}
                        className="text-center p-6 bg-[#1a1a1a] rounded-xl border border-palette-cream/5 relative overflow-hidden group cursor-pointer"
                      >
                        {/* Animated background gradient */}
                        <motion.div
                          className="absolute inset-0 bg-gradient-to-br from-[#ff6d1f]/10 to-transparent opacity-0 group-hover:opacity-100"
                          transition={{ duration: 0.3 }}
                        />

                        {/* Floating icon */}
                        <motion.div
                          initial={{ opacity: 0, y: -10 }}
                          whileInView={{ opacity: 1, y: 0 }}
                          viewport={{ once: true }}
                          transition={{ delay: idx * 0.1 + 0.2 }}
                          className="absolute top-3 right-3 opacity-20 group-hover:opacity-40 transition-opacity"
                        >
                          <stat.icon className="w-8 h-8" style={{ color: stat.color }} />
                        </motion.div>

                        <div className="relative z-10">
                          <motion.div 
                            className="text-4xl font-bold mb-2"
                            style={{ color: stat.color }}
                            animate={{ 
                              scale: [1, 1.05, 1],
                            }}
                            transition={{ 
                              duration: 2,
                              delay: idx * 0.5,
                              repeat: Infinity,
                              repeatDelay: 3
                            }}
                          >
                            {stat.value}
                          </motion.div>
                          <div className="text-sm text-palette-cream/70 font-medium">{stat.label}</div>
                        </div>

                        {/* Bottom accent line */}
                        <motion.div
                          className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-[#ff6d1f] to-transparent"
                          initial={{ scaleX: 0 }}
                          whileInView={{ scaleX: 1 }}
                          viewport={{ once: true }}
                          transition={{ delay: idx * 0.1 + 0.3, duration: 0.6 }}
                        />
                      </motion.div>
                    ))}
                  </div>
                </Card>
              </motion.div>
            </TabsContent>

            {/* AI Chat Tab */}
            <TabsContent value="chat">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5 }}
              >
                <Card className="bg-[#2a2a2a] border-palette-cream/10 p-8 md:p-12">
                  <div className="text-center mb-8">
                    <h3 className="text-2xl md:text-3xl font-bold text-palette-cream mb-3">
                      {t('aiChat.subtitle')}
                    </h3>
                    <p className="text-lg text-palette-cream/70 max-w-2xl mx-auto">
                      {t('aiChat.description')}
                    </p>
                  </div>

                  {/* Chat interface mockup */}
                  <div className="max-w-3xl mx-auto space-y-4">
                    <div className="bg-[#1a1a1a] rounded-lg p-4 border border-palette-cream/5">
                      <div className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-full bg-palette-blue/20 flex items-center justify-center flex-shrink-0">
                          <MessageSquare className="w-4 h-4 text-palette-blue" />
                        </div>
                        <div className="flex-1">
                          <p className="text-sm text-palette-cream/90">
                            {t('aiChat.userMessage')}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="bg-[#ff6d1f]/10 rounded-lg p-4 border border-[#ff6d1f]/20">
                      <div className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-full bg-[#ff6d1f]/20 flex items-center justify-center flex-shrink-0">
                          <Sparkles className="w-4 h-4 text-[#ff6d1f]" />
                        </div>
                        <div className="flex-1 space-y-3">
                          <p className="text-sm text-palette-cream/90">
                            {t('aiChat.suggestionsLabel')}
                          </p>
                          <div className="bg-[#2a2a2a] rounded-lg p-3 text-sm text-palette-cream/80 leading-relaxed">
                            <span className="bg-green-500/20 px-1 rounded">{t('aiChat.addOpening')}</span> &quot;{t('aiChat.openingExample')}&quot;<br/>
                            <span className="bg-blue-500/20 px-1 rounded">{t('aiChat.addCta')}</span> &quot;{t('aiChat.ctaExample')}&quot;
                          </div>
                          <div className="flex gap-2">
                            <button className="px-4 py-2 bg-[#ff6d1f] text-white rounded-lg text-sm font-medium hover:bg-[#ff6d1f]/90 transition-colors">
                              {t('aiChat.applyButton')}
                            </button>
                            <button className="px-4 py-2 bg-[#1a1a1a] text-palette-cream/70 rounded-lg text-sm font-medium hover:bg-[#1a1a1a]/80 transition-colors">
                              {t('aiChat.ignoreButton')}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-8 text-center">
                    <p className="text-sm text-palette-cream/60">
                      {t('aiChat.feature1')} • {t('aiChat.feature2')} • {t('aiChat.feature3')}
                    </p>
                  </div>
                </Card>
              </motion.div>
            </TabsContent>
          </Tabs>
        </div>
      </Container>
    </section>
  );
}
