"use client";

import React, { useState } from "react";
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context';
import Image from "next/image";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Sparkles, Palette, Users, Target, ArrowRight, Globe } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function BrandDnaDemo() {
  const t = useTranslations('landing.brandDnaDemo');
  const router = useRouter();
  const { user } = useAuth();
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [isExtracting] = useState(false);
  const [progress] = useState(0);

  const handleWebsiteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    // Use demo data if no website entered
    const urlToUse = websiteUrl.trim() || 'antwork.io';
    
    // Normalize the URL
    const normalizedUrl = urlToUse.startsWith('http') 
      ? urlToUse.replace(/^https?:\/\//, '')
      : urlToUse;
    
    // Store website URL in localStorage so it persists across login/signup
    if (typeof window !== 'undefined') {
      localStorage.setItem('antwork_pending_website', normalizedUrl);
    }
    
    if (user) {
      router.push(`/onboarding?website=${encodeURIComponent(normalizedUrl)}`);
    } else {
      router.push(`/login?redirect=/onboarding&website=${encodeURIComponent(normalizedUrl)}`);
    }
  };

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
      "Professional",
      "Clear",
      "Action-oriented",
      "Transparent"
    ],
    audience: [
      "Marketing teams",
      "Agency owners",
      "SaaS founders",
      "Content creators"
    ]
  };

  return (
    <section id="brand-dna-demo" className="py-24 md:py-32 bg-gradient-to-b from-[#222222] to-[#1a1a1a] relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-20 left-10 w-96 h-96 bg-[#ff6d1f]/10 rounded-full blur-3xl animate-pulse"></div>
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
            {/* Left: Input/Progress */}
            <motion.div
              initial={{ opacity: 0, x: -50 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
              className="space-y-6 flex flex-col"
            >
              <Card className="bg-[#2a2a2a] border-palette-cream/10 p-8 shadow-xl flex-1 flex flex-col h-full">
                <h3 className="text-2xl font-bold text-palette-cream mb-6">
                  {t('tryYourWebsite')}
                </h3>
                
                {/* Demo extraction visualization */}
                <form onSubmit={handleWebsiteSubmit} className="space-y-4">
                  <div className="relative">
                    {/* Globe icon on the left */}
                    <div className="absolute left-4 top-1/2 -translate-y-1/2 z-10 text-[#ff6d1f]">
                      <Globe className="w-5 h-5" />
                    </div>
                    
                    {/* https:// prefix */}
                    <div className="absolute left-12 top-1/2 -translate-y-1/2 flex items-center pointer-events-none z-10">
                      <span className="text-sm font-medium text-gray-500">
                        https://
                      </span>
                    </div>
                    
                    <input
                      type="text"
                      placeholder="antwork.io"
                      value={websiteUrl}
                      onChange={(e) => setWebsiteUrl(e.target.value)}
                      className="h-14 w-full rounded-xl border-2 border-[#ff6d1f]/30 bg-white pl-24 pr-12 text-gray-700 placeholder:text-gray-400 focus:outline-none focus:border-[#ff6d1f] focus:ring-2 focus:ring-[#ff6d1f]/20 transition-all"
                    />
                    
                    {/* Animated sparkles around input */}
                    <motion.div
                      animate={{ 
                        scale: [1, 1.2, 1],
                        opacity: [0.5, 1, 0.5]
                      }}
                      transition={{ 
                        duration: 2,
                        repeat: Infinity,
                        ease: "easeInOut"
                      }}
                      className="absolute -top-2 -right-2 w-4 h-4"
                    >
                      <Sparkles className="w-4 h-4 text-[#ff6d1f]" />
                    </motion.div>
                  </div>

                  {/* Visual extraction animation - Always show for demo */}
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.5, delay: 0.5 }}
                    className="space-y-4 p-6 bg-[#1a1a1a] rounded-xl border border-palette-cream/5"
                  >
                    {/* Animated data points flying in */}
                    <div className="space-y-3">
                      {[
                        { icon: Palette, text: "Extracting brand colors...", delay: 0.6 },
                        { icon: Target, text: "Analyzing brand voice...", delay: 0.9 },
                        { icon: Users, text: "Identifying target audience...", delay: 1.2 },
                        { icon: Sparkles, text: "Building brand DNA profile...", delay: 1.5 }
                      ].map((item, idx) => (
                        <motion.div
                          key={idx}
                          initial={{ opacity: 0, x: -20 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ duration: 0.4, delay: item.delay }}
                          className="flex items-center gap-3"
                        >
                          <item.icon className="w-5 h-5 text-[#ff6d1f]" />
                          <span className="text-sm text-palette-cream/70">{item.text}</span>
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: "100%" }}
                            transition={{ duration: 1.5, delay: item.delay }}
                            className="ml-auto h-1 bg-[#ff6d1f]/20 rounded-full overflow-hidden"
                          >
                            <motion.div
                              initial={{ x: "-100%" }}
                              animate={{ x: "100%" }}
                              transition={{ 
                                duration: 1,
                                repeat: Infinity,
                                ease: "linear",
                                delay: item.delay
                              }}
                              className="h-full w-1/2 bg-gradient-to-r from-transparent via-[#ff6d1f] to-transparent"
                            />
                          </motion.div>
                        </motion.div>
                      ))}
                    </div>
                  </motion.div>

                  <AnimatePresence mode="wait">
                    {isExtracting && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        className="space-y-4"
                      >
                        <Progress value={progress} className="h-2" />
                        <div className="space-y-2 text-sm text-palette-cream/70">
                          <p>{t('analyzing')}</p>
                          <p>{t('extracting')}</p>
                          <p>{t('understanding')}</p>
                          <p>{t('building')}</p>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div className="pt-4">
                    <motion.button
                      type="submit"
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      className="w-full bg-[#ff6d1f] hover:bg-[#ff6d1f]/90 text-white font-bold px-8 h-14 text-base rounded-xl shadow-lg hover:shadow-xl transition-all duration-300"
                    >
                      {t('tryYourWebsite')} →
                    </motion.button>
                  </div>
                </form>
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
                className="bg-[#2a2a2a] border border-[#ff6d1f]/30 rounded-full p-3 shadow-lg"
              >
                <ArrowRight className="w-6 h-6 text-[#ff6d1f]" />
              </motion.div>
            </motion.div>

            {/* Right: Extracted Results */}
            <motion.div
              initial={{ opacity: 0, x: 50 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: 0.2 }}
              className="flex flex-col"
            >
              <Card className="bg-[#2a2a2a] border-palette-cream/10 p-8 shadow-xl flex-1 flex flex-col h-full">
                <h3 className="text-2xl font-bold text-palette-cream mb-6">
                  {t('complete')}
                </h3>

                <Tabs defaultValue="identity" className="w-full">
                  <TabsList className="grid w-full grid-cols-3 mb-6 bg-[#1a1a1a] p-1 rounded-lg">
                    <TabsTrigger 
                      value="identity" 
                      className="data-[state=active]:bg-[#ff6d1f] data-[state=active]:text-white text-palette-cream/70 rounded-md"
                    >
                      <Palette className="w-5 h-5 sm:w-4 sm:h-4 sm:mr-2 flex-shrink-0" />
                      <span className="hidden sm:inline truncate">{t('extracted.identity')}</span>
                    </TabsTrigger>
                    <TabsTrigger 
                      value="voice" 
                      className="data-[state=active]:bg-[#ff6d1f] data-[state=active]:text-white text-palette-cream/70 rounded-md"
                    >
                      <Target className="w-5 h-5 sm:w-4 sm:h-4 sm:mr-2 flex-shrink-0" />
                      <span className="hidden sm:inline truncate">{t('extracted.voice')}</span>
                    </TabsTrigger>
                    <TabsTrigger 
                      value="audience" 
                      className="data-[state=active]:bg-[#ff6d1f] data-[state=active]:text-white text-palette-cream/70 rounded-md"
                    >
                      <Users className="w-5 h-5 sm:w-4 sm:h-4 sm:mr-2 flex-shrink-0" />
                      <span className="hidden sm:inline truncate">{t('extracted.audience')}</span>
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="identity" className="space-y-6 flex-1 flex flex-col">
                    {/* Visual logo preview */}
                    <div>
                      <p className="text-sm text-palette-cream/60 mb-3">Logo Detected</p>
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
                      <p className="text-sm text-palette-cream/60 mb-3">Typography</p>
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-palette-cream/80 font-medium">Primary:</span>
                          <span className="text-sm text-palette-cream/60 font-mono">{extractedData.identity.typography.primary}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-palette-cream/80 font-medium">Secondary:</span>
                          <span className="text-sm text-palette-cream/60 font-mono">{extractedData.identity.typography.secondary}</span>
                        </div>
                      </div>
                    </div>

                    <div>
                      <p className="text-sm text-palette-cream/60 mb-3">Brand Colors</p>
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
                        <Badge className="bg-[#ff6d1f]/10 text-palette-cream border-[#ff6d1f]/20 px-4 py-2 text-sm">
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
                        <Users className="w-4 h-4 text-[#ff6d1f]" />
                        <span>{segment}</span>
                      </motion.div>
                    ))}
                  </TabsContent>
                </Tabs>

                <div className="mt-6 pt-6 border-t border-palette-cream/10">
                  <button className="text-[#ff6d1f] hover:text-[#ff6d1f]/80 font-semibold text-sm transition-colors">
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
