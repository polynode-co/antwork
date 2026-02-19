"use client";

import React, { useState } from "react";
import { useTranslations } from 'next-intl';
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Sparkles, MessageSquare, CheckCircle2, XCircle } from "lucide-react";
import { motion } from "framer-motion";

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function AICapabilitiesShowcase() {
  const t = useTranslations('landing.aiCapabilities');
  const [activeTab, setActiveTab] = useState("content");

  return (
    <section id="ai-capabilities" className="py-24 md:py-32 bg-palette-dark relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-20 right-10 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl animate-pulse"></div>
        <div className="absolute bottom-20 left-10 w-72 h-72 bg-palette-orange/10 rounded-full blur-3xl animate-pulse delay-1000"></div>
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
            <TabsList className="grid w-full grid-cols-2 mb-12 md:mb-16 bg-palette-dark-lighter p-1 rounded-xl border border-palette-cream/10">
              <TabsTrigger
                value="content"
                className="data-[state=active]:bg-palette-orange data-[state=active]:text-white text-palette-cream font-semibold rounded-lg transition-all"
              >
                <Sparkles className="w-5 h-5 md:w-4 md:h-4 md:mr-2 flex-shrink-0" />
                <span className="hidden md:inline truncate">{t('contentGeneration.title')}</span>
              </TabsTrigger>
              <TabsTrigger
                value="chat"
                className="data-[state=active]:bg-palette-orange data-[state=active]:text-white text-palette-cream font-semibold rounded-lg transition-all"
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
                    <Card className="bg-palette-dark-lighter border-red-500/30 p-4 md:p-6 relative overflow-hidden h-full">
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
                    <Card className="bg-palette-dark-lighter border-palette-orange/30 p-4 md:p-6 relative overflow-hidden h-full">
                      {/* Vibrant background effect */}
                      <motion.div 
                        className="absolute inset-0 bg-gradient-to-br from-palette-orange/10 to-transparent"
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
                            <CheckCircle2 className="w-6 h-6 text-palette-orange" />
                          </motion.div>
                        </div>
                        <Badge className="bg-palette-orange/10 text-palette-orange border-palette-orange/20 mb-4">
                          {t('contentGeneration.antwork')}
                        </Badge>
                        
                        {/* Visual representation with shimmer effect */}
                        <div className="mb-4 p-3 md:p-4 bg-[#1a1a1a] rounded-lg border border-palette-orange/20 relative overflow-hidden">
                          <motion.div
                            className="absolute inset-0 bg-gradient-to-r from-transparent via-palette-orange/10 to-transparent"
                            animate={{ x: ["-100%", "100%"] }}
                            transition={{ 
                              duration: 3,
                              repeat: Infinity,
                              repeatDelay: 2,
                              ease: "linear"
                            }}
                          />
                          <div className="relative text-sm md:text-base text-palette-cream/90 leading-relaxed">
                            {t('contentGeneration.antworkExample')}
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
                                <CheckCircle2 className="w-4 h-4 text-palette-orange flex-shrink-0" />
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

            {/* AI Chat Tab */}
            <TabsContent value="chat">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5 }}
              >
                <Card className="bg-palette-dark-lighter border-palette-cream/10 p-8 md:p-12">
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

                    <div className="bg-palette-orange/10 rounded-lg p-4 border border-palette-orange/20">
                      <div className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-full bg-palette-orange/20 flex items-center justify-center flex-shrink-0">
                          <Sparkles className="w-4 h-4 text-palette-orange" />
                        </div>
                        <div className="flex-1 space-y-3">
                          <p className="text-sm text-palette-cream/90">
                            {t('aiChat.suggestionsLabel')}
                          </p>
                          <div className="bg-palette-dark-lighter rounded-lg p-3 text-sm text-palette-cream/80 leading-relaxed">
                            <span className="bg-green-500/20 px-1 rounded">{t('aiChat.addOpening')}</span> &quot;{t('aiChat.openingExample')}&quot;<br/>
                            <span className="bg-blue-500/20 px-1 rounded">{t('aiChat.addCta')}</span> &quot;{t('aiChat.ctaExample')}&quot;
                          </div>
                          <div className="flex gap-2">
                            <button className="px-4 py-2 bg-palette-orange text-white rounded-lg text-sm font-medium hover:bg-palette-orange/90 transition-colors">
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
