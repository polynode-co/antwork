"use client";

import React, { useState } from "react";
import { useTranslations } from 'next-intl';
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { motion } from "framer-motion";
import Image from "next/image";
import { Sparkles } from "lucide-react";

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function PlatformPreviews() {
  const t = useTranslations('landing.platformPreviews');
  const [activeTab, setActiveTab] = useState("linkedin");

  const platforms = [
    { id: "linkedin", name: t('platforms.linkedin'), logo: "/linkedin-logo.svg", color: "#0077B5" },
    { id: "x", name: t('platforms.x'), logo: "/x-logo.svg", color: "#000000" },
    { id: "facebook", name: t('platforms.facebook'), logo: "/facebook-logo.svg", color: "#1877F2" },
    { id: "instagram", name: t('platforms.instagram'), logo: "/instagram-logo.svg", color: "#E4405F" },
    { id: "youtube", name: t('platforms.youtube'), logo: "/youtube-logo.svg", color: "#FF0000" },
    { id: "threads", name: t('platforms.threads'), logo: "/threads-logo.webp", color: "#000000" },
    { id: "tiktok", name: t('platforms.tiktok'), logo: "/tiktok-logo.svg", color: "#000000" },
    { id: "pinterest", name: t('platforms.pinterest'), logo: "/pinterest-logo.svg", color: "#E60023" }
  ];

  const platformContent = {
    linkedin: {
      text: "Excited to share our latest AI-powered feature: instant brand DNA extraction from any website.\n\nJust drop your URL and watch your brand profile build itself in real-time.\n\nThis is game-changing for agencies managing multiple clients. Try it free: antwork.io",
      format: "Professional, longer-form"
    },
    x: {
      text: "Just shipped: AI that extracts your brand DNA from any website in 30 seconds 🚀\n\nNo more manual brand guides. Drop your URL → Get your complete brand profile.\n\nFree to try: antwork.io",
      format: "Concise, with emoji"
    },
    facebook: {
      text: "We just launched something exciting! 🎉\n\nOur new AI feature instantly extracts your brand DNA from your website—colors, voice, audience, and more—in just 30 seconds.\n\nPerfect for agencies juggling multiple clients. Try it free at antwork.io",
      format: "Conversational, emoji-friendly"
    },
    instagram: {
      text: "✨ Brand DNA extraction in 30 seconds\n\n🎨 Colors, voice & audience—auto-detected\n🚀 Perfect for agencies & multi-brand teams\n💯 Try it free\n\n👉 Link in bio",
      format: "Emoji-heavy, short lines"
    },
    youtube: {
      text: "New Video: How Our AI Extracts Your Brand DNA in 30 Seconds\n\nWatch how we've built an AI that analyzes your website and automatically creates your complete brand profile—colors, voice, target audience, and more.\n\nPerfect for content creators managing multiple brands. Link in description.",
      format: "Video-focused, descriptive"
    },
    threads: {
      text: "just launched AI brand extraction 🔥\n\ndrop your website url → get full brand profile in 30 sec\n\ncolors, voice, audience, everything\n\ntrying it feels like magic ngl",
      format: "Casual, lowercase style"
    },
    tiktok: {
      text: "POV: You're watching AI extract your entire brand DNA from your website in 30 seconds 🤯\n\n#AI #BrandStrategy #ContentCreation #SocialMediaMarketing #TechTok",
      format: "Video-first, hashtag-heavy"
    },
    pinterest: {
      text: "Brand DNA Extraction Made Simple with AI\n\nDiscover how to automatically extract your brand colors, voice, and audience from any website in seconds. Perfect for agencies and multi-brand management.\n\n📌 Save this for later\n🔗 Try it free: antwork.io",
      format: "Visual-first, save-focused"
    }
  };

  return (
    <section id="platform-previews" className="py-24 md:py-32 bg-[#1a1a1a] relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-20 left-10 w-96 h-96 bg-[#ff6d1f]/5 rounded-full blur-3xl"></div>
        <div className="absolute bottom-20 right-10 w-72 h-72 bg-palette-blue/5 rounded-full blur-3xl"></div>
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
            <div className="mb-12 overflow-x-auto scrollbar-hide -mx-4 px-4 md:mx-0 md:px-0">
              <TabsList className="flex md:grid w-auto md:w-full md:grid-cols-8 bg-transparent p-2 md:p-3 gap-1 md:gap-0 min-h-[80px] md:min-h-[90px]">
                {platforms.map((platform, index) => (
                  <TabsTrigger
                    key={platform.id}
                    value={platform.id}
                    className={`data-[state=active]:bg-[#ff6d1f] data-[state=active]:text-white transition-all rounded-lg p-3 md:p-4 min-w-[100px] md:min-w-0 h-full flex-shrink-0 md:flex-shrink ${index === 0 ? 'ml-4 md:ml-0' : ''}`}
                  >
                    <div className="flex flex-col items-center justify-center gap-2 h-full">
                      {platform.id === 'threads' ? (
                        <Image
                          src={platform.logo}
                          alt={platform.name}
                          width={32}
                          height={32}
                          className={`object-contain ${activeTab === platform.id ? 'brightness-0 invert' : ''}`}
                          style={activeTab === platform.id ? {} : { filter: 'invert(1) opacity(0.7)' }}
                          unoptimized
                        />
                      ) : (
                        <Image
                          src={platform.logo}
                          alt={platform.name}
                          width={32}
                          height={32}
                          className={`object-contain ${activeTab === platform.id ? 'brightness-0 invert' : 'brightness-0 invert opacity-70'}`}
                          unoptimized={platform.id === 'threads'}
                        />
                      )}
                      <span className="text-[10px] sm:text-xs font-medium whitespace-nowrap">{platform.name}</span>
                    </div>
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>

            {platforms.map((platform) => (
              <TabsContent key={platform.id} value={platform.id}>
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5 }}
                >
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
                    {/* Platform Preview - Enhanced with visual mockup */}
                    <motion.div
                      initial={{ opacity: 0, x: -30 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.6 }}
                    >
                      <Card className="bg-[#2a2a2a] border-palette-cream/10 p-8 h-full relative overflow-hidden">
                        {/* Subtle animated background */}
                        <motion.div
                          className="absolute inset-0 opacity-5"
                          style={{ 
                            background: `radial-gradient(circle at 50% 50%, ${platform.color}, transparent)` 
                          }}
                          animate={{
                            scale: [1, 1.2, 1],
                            opacity: [0.05, 0.1, 0.05]
                          }}
                          transition={{
                            duration: 4,
                            repeat: Infinity,
                            ease: "easeInOut"
                          }}
                        />

                        <div className="relative z-10">
                          <div className="flex items-center gap-3 mb-6 pb-6 border-b border-palette-cream/10">
                            <motion.div
                              whileHover={{ rotate: 360, scale: 1.1 }}
                              transition={{ duration: 0.6 }}
                            >
                              <Image
                                src={platform.logo}
                                alt={platform.name}
                                width={32}
                                height={32}
                                className="object-contain"
                                unoptimized={platform.id === 'threads'}
                              />
                            </motion.div>
                            <div>
                              <h3 className="text-xl font-bold text-palette-cream">{platform.name}</h3>
                              <p className="text-sm text-palette-cream/60">
                                {platformContent[platform.id as keyof typeof platformContent].format}
                              </p>
                            </div>
                          </div>

                          <div className="space-y-4">
                            {/* Enhanced post preview with device frame */}
                            <div className="relative">
                              <motion.div
                                initial={{ y: 20, opacity: 0 }}
                                animate={{ y: 0, opacity: 1 }}
                                transition={{ duration: 0.5, delay: 0.2 }}
                                className="bg-[#1a1a1a] rounded-xl p-6 border border-palette-cream/5 shadow-xl relative overflow-hidden"
                              >
                                {/* Animated gradient border effect */}
                                <motion.div
                                  className="absolute inset-0 rounded-xl"
                                  style={{
                                    background: `linear-gradient(135deg, ${platform.color}20, transparent)`,
                                  }}
                                  animate={{
                                    opacity: [0.2, 0.4, 0.2]
                                  }}
                                  transition={{
                                    duration: 3,
                                    repeat: Infinity,
                                    ease: "easeInOut"
                                  }}
                                />
                                
                                <div className="relative">
                                  {/* Profile header mockup */}
                                  <div className="flex items-center gap-3 mb-4 pb-4 border-b border-palette-cream/5">
                                    <div className="w-10 h-10 rounded-full bg-[#ff6d1f]/20 flex items-center justify-center">
                                      <Image 
                                        src="/logo.svg" 
                                        alt="Antwork" 
                                        width={24} 
                                        height={24}
                                        className="brightness-0 invert"
                                      />
                                    </div>
                                    <div className="flex-1">
                                      <p className="text-sm font-semibold text-palette-cream">Antwork</p>
                                      <p className="text-xs text-palette-cream/50">2 hours ago</p>
                                    </div>
                                  </div>

                                  <p className="text-palette-cream/90 whitespace-pre-line leading-relaxed">
                                    {platformContent[platform.id as keyof typeof platformContent].text}
                                  </p>
                                </div>
                              </motion.div>

                              {/* Floating "AI Generated" badge */}
                              <motion.div
                                initial={{ opacity: 0, scale: 0 }}
                                animate={{ opacity: 1, scale: 1 }}
                                transition={{ delay: 0.5, type: "spring" }}
                                className="absolute -top-3 -right-3 bg-[#ff6d1f] text-white px-3 py-1 rounded-full text-xs font-semibold shadow-lg flex items-center gap-1"
                              >
                                <Sparkles className="w-3 h-3" />
                                AI Generated
                              </motion.div>
                            </div>

                            {/* Animated engagement stats */}
                            <motion.div 
                              className="flex items-center gap-6 text-sm text-palette-cream/50 pt-4"
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              transition={{ delay: 0.4 }}
                            >
                              <motion.div 
                                className="flex items-center gap-2 cursor-pointer"
                                whileHover={{ scale: 1.1, color: "#FF6D1F" }}
                              >
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                                </svg>
                                <motion.span
                                  key={platform.id}
                                  initial={{ opacity: 0, y: -10 }}
                                  animate={{ opacity: 1, y: 0 }}
                                >243</motion.span>
                              </motion.div>
                              <motion.div 
                                className="flex items-center gap-2 cursor-pointer"
                                whileHover={{ scale: 1.1, color: "#FF6D1F" }}
                              >
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                                </svg>
                                <span>47</span>
                              </motion.div>
                              <motion.div 
                                className="flex items-center gap-2 cursor-pointer"
                                whileHover={{ scale: 1.1, color: "#FF6D1F" }}
                              >
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
                                </svg>
                                <span>89</span>
                              </motion.div>
                            </motion.div>
                          </div>
                        </div>
                      </Card>
                    </motion.div>

                    {/* Adaptation Highlights */}
                    <Card className="bg-[#2a2a2a] border-palette-cream/10 p-8 h-full">
                      <h4 className="text-xl font-bold text-palette-cream mb-6">Platform Optimizations</h4>
                      
                      <div className="space-y-4">
                        <div className="bg-[#1a1a1a] rounded-lg p-4 border border-palette-cream/5">
                          <div className="flex items-start gap-3">
                            <div className="w-2 h-2 bg-[#ff6d1f] rounded-full mt-2"></div>
                            <div className="flex-1">
                              <p className="text-sm font-semibold text-palette-cream mb-1">Character Count</p>
                              <p className="text-sm text-palette-cream/70">
                                Optimized for {platform.id === 'x' ? '280' : platform.id === 'linkedin' ? '3,000' : '2,200'} characters
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="bg-[#1a1a1a] rounded-lg p-4 border border-palette-cream/5">
                          <div className="flex items-start gap-3">
                            <div className="w-2 h-2 bg-[#ff6d1f] rounded-full mt-2"></div>
                            <div className="flex-1">
                              <p className="text-sm font-semibold text-palette-cream mb-1">Tone Adjustment</p>
                              <p className="text-sm text-palette-cream/70">
                                {platform.id === 'linkedin' ? 'Professional & detailed' : 
                                 platform.id === 'threads' ? 'Casual & authentic' :
                                 platform.id === 'x' ? 'Concise & punchy' : 'Engaging & conversational'}
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="bg-[#1a1a1a] rounded-lg p-4 border border-palette-cream/5">
                          <div className="flex items-start gap-3">
                            <div className="w-2 h-2 bg-[#ff6d1f] rounded-full mt-2"></div>
                            <div className="flex-1">
                              <p className="text-sm font-semibold text-palette-cream mb-1">Format Style</p>
                              <p className="text-sm text-palette-cream/70">
                                {platformContent[platform.id as keyof typeof platformContent].format}
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="bg-[#1a1a1a] rounded-lg p-4 border border-palette-cream/5">
                          <div className="flex items-start gap-3">
                            <div className="w-2 h-2 bg-[#ff6d1f] rounded-full mt-2"></div>
                            <div className="flex-1">
                              <p className="text-sm font-semibold text-palette-cream mb-1">Best Practices</p>
                              <p className="text-sm text-palette-cream/70">
                                {platform.id === 'youtube' ? 'Video-first with description' :
                                 platform.id === 'pinterest' ? 'Visual-first with save CTA' :
                                 platform.id === 'tiktok' ? 'Hashtag strategy included' : 'Native formatting applied'}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </Card>
                  </div>
                </motion.div>
              </TabsContent>
            ))}
          </Tabs>

          {/* Simple statement */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.3 }}
            className="mt-12 text-center"
          >
            <p className="text-palette-cream/60 text-sm">
              Same content, formatted differently for each platform
            </p>
          </motion.div>
        </div>
      </Container>
    </section>
  );
}
