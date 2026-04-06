"use client";

import React from "react";
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Globe, Sparkles, Wand2, Calendar, Rocket, ArrowRight, CheckCircle2, X, Edit3, Link2, Target, Users, MessageCircle, UserPlus, Share2 } from "lucide-react";
import { motion } from "framer-motion";
import Image from "next/image";

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function HowItWorksSection() {
  const t = useTranslations('landing.howItWorks');
  const router = useRouter();

  const steps = [
    {
      number: 1,
      icon: UserPlus,
      title: t('steps.step1.title'),
      description: t('steps.step1.description'),
      color: "#4A9EFF", // Blue
      visualElement: (
        <motion.div
          initial={{ opacity: 0, scale: 0.8 }}
          whileInView={{ opacity: 1, scale: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="space-y-3"
        >
          {/* Account creation visual */}
          <div className="flex items-center gap-3 p-3 rounded-xl border border-palette-blue/20 bg-palette-blue/5">
            <div className="w-10 h-10 rounded-full bg-palette-blue/20 flex items-center justify-center">
              <UserPlus className="w-5 h-5 text-palette-blue" />
            </div>
            <div className="flex-1">
              <div className="text-sm font-medium text-palette-cream/80">{t('step1Visual.createAccount')}</div>
              <div className="text-xs text-palette-cream/50">{t('step1Visual.freeSignup')}</div>
            </div>
            <motion.div
              initial={{ scale: 0 }}
              whileInView={{ scale: 1 }}
              viewport={{ once: true }}
              transition={{ delay: 0.4, type: "spring" }}
            >
              <CheckCircle2 className="w-5 h-5 text-green-500" />
            </motion.div>
          </div>
          {/* Connect signals */}
          <div className="flex gap-2">
            {[
              { icon: Globe, label: t('step1Visual.website'), color: "#4A9EFF" },
              { icon: Share2, label: t('step1Visual.socials'), color: "#9333EA" },
            ].map((item, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 10 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.5 + idx * 0.15 }}
                className="flex-1 flex items-center gap-2 p-2.5 rounded-lg border transition-colors"
                style={{ borderColor: `${item.color}25`, backgroundColor: `${item.color}08` }}
              >
                <item.icon className="w-4 h-4 flex-shrink-0" style={{ color: item.color }} />
                <span className="text-xs text-palette-cream/70">{item.label}</span>
              </motion.div>
            ))}
          </div>
        </motion.div>
      )
    },
    {
      number: 2,
      icon: Sparkles,
      title: t('steps.step2.title'),
      description: t('steps.step2.description'),
      color: "#ff6d1f", // Orange
      visualElement: (
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, delay: 0.2 }}
        >
          {/* Compact brand card */}
          <div className="space-y-3">
            {/* Logo + Colors inline */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <motion.div
                  initial={{ scale: 0 }}
                  whileInView={{ scale: 1 }}
                  viewport={{ once: true }}
                  transition={{ delay: 0.25, type: "spring", stiffness: 200 }}
                  className="w-8 h-8 rounded-lg bg-palette-cream/10 flex items-center justify-center"
                >
                  <Image src="/logo.svg" alt="Antwork" width={20} height={20} className="brightness-0 invert opacity-90" />
                </motion.div>
                <span className="text-xs font-semibold text-palette-cream/70">{t('identity.title')}</span>
              </div>
              <div className="flex gap-1.5">
                {["#FF6D1F", "#1A1A2E", "#F5E7C6"].map((color, idx) => (
                  <motion.div
                    key={idx}
                    initial={{ scale: 0 }}
                    whileInView={{ scale: 1 }}
                    viewport={{ once: true }}
                    transition={{ delay: 0.3 + idx * 0.08, type: "spring", stiffness: 200 }}
                    className="w-7 h-7 rounded-md ring-1 ring-white/10"
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>
            </div>

            {/* Goals row */}
            <div className="flex items-center gap-2">
              <Target className="w-3 h-3 text-blue-400 flex-shrink-0" />
              <div className="flex gap-1.5 flex-wrap flex-1">
                {[t('goals.item1'), t('goals.item2')].map((goal, idx) => (
                  <motion.span
                    key={idx}
                    initial={{ opacity: 0 }}
                    whileInView={{ opacity: 1 }}
                    viewport={{ once: true }}
                    transition={{ delay: 0.4 + idx * 0.08 }}
                    className="text-[10px] text-blue-300/80 bg-blue-500/10 px-2 py-1 rounded border border-blue-500/15 leading-none"
                  >
                    {goal}
                  </motion.span>
                ))}
              </div>
            </div>

            {/* Tone row */}
            <div className="flex items-center gap-2">
              <MessageCircle className="w-3 h-3 text-purple-400 flex-shrink-0" />
              <div className="flex gap-1.5 flex-wrap flex-1">
                {[t('voice.professional'), t('voice.clear'), t('voice.direct')].map((tone, idx) => (
                  <motion.span
                    key={idx}
                    initial={{ opacity: 0 }}
                    whileInView={{ opacity: 1 }}
                    viewport={{ once: true }}
                    transition={{ delay: 0.5 + idx * 0.08 }}
                    className="text-[10px] text-purple-300/80 bg-purple-500/10 px-2 py-1 rounded border border-purple-500/15 leading-none"
                  >
                    {tone}
                  </motion.span>
                ))}
              </div>
            </div>

            {/* Audience row */}
            <div className="flex items-center gap-2">
              <Users className="w-3 h-3 text-emerald-400 flex-shrink-0" />
              <div className="flex gap-1.5 flex-wrap flex-1">
                {[t('audience.item1'), t('audience.item2')].map((audience, idx) => (
                  <motion.span
                    key={idx}
                    initial={{ opacity: 0 }}
                    whileInView={{ opacity: 1 }}
                    viewport={{ once: true }}
                    transition={{ delay: 0.6 + idx * 0.08 }}
                    className="text-[10px] text-emerald-300/80 bg-emerald-500/10 px-2 py-1 rounded border border-emerald-500/15 leading-none"
                  >
                    {audience}
                  </motion.span>
                ))}
              </div>
            </div>
          </div>
        </motion.div>
      )
    },
    {
      number: 3,
      icon: Link2,
      title: t('steps.step3.title'),
      description: t('steps.step3.description'),
      color: "#4A9EFF", // Blue
      visualElement: (
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          whileInView={{ opacity: 1, scale: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, delay: 0.3 }}
          className="space-y-3"
        >
          {/* Social platforms - carousel on mobile, grid on desktop */}
          <div className="relative">
            {/* Mobile grid */}
            <div className="md:hidden grid grid-cols-4 gap-2">
                {[
                  { name: "LinkedIn", logo: "/linkedin-logo.svg", isWebp: false },
                  { name: "X", logo: "/x-logo.svg", isWebp: false },
                  { name: "Instagram", logo: "/instagram-logo.svg", isWebp: false },
                  { name: "Facebook", logo: "/facebook-logo.svg", isWebp: false },
                  { name: "YouTube", logo: "/youtube-logo.svg", isWebp: false },
                  { name: "TikTok", logo: "/tiktok-logo.svg", isWebp: false },
                  { name: "Threads", logo: "/threads-logo.webp", isWebp: true },
                  { name: "Pinterest", logo: "/pinterest-logo.svg", isWebp: false }
                ].map((platform, idx) => (
                  <motion.div
                    key={idx}
                    initial={{ scale: 0, rotate: -180 }}
                    whileInView={{ scale: 1, rotate: 0 }}
                    viewport={{ once: true }}
                    transition={{
                      delay: 0.4 + idx * 0.05,
                      type: "spring",
                      stiffness: 200
                    }}
                    className="w-full aspect-square rounded-lg bg-[#1a1a1a] border border-palette-cream/10 flex items-center justify-center relative overflow-hidden group hover:border-[#4A9EFF]/30 transition-colors p-2"
                  >
                    <motion.div
                      className="absolute inset-0 bg-gradient-to-r from-transparent via-[#4A9EFF]/10 to-transparent opacity-0 group-hover:opacity-100"
                      animate={{ x: ["-100%", "100%"] }}
                      transition={{
                        duration: 1.5,
                        repeat: Infinity,
                        ease: "linear"
                      }}
                    />
                    <div className="relative w-full h-full flex items-center justify-center">
                      <Image
                        src={platform.logo}
                        alt={platform.name}
                        width={28}
                        height={28}
                        className={`object-contain w-full h-full ${platform.isWebp ? '' : 'brightness-0 invert opacity-70'}`}
                        style={platform.isWebp ? { filter: 'invert(1) opacity(0.7)' } : {}}
                        unoptimized={platform.isWebp}
                      />
                    </div>
                  </motion.div>
                ))}
            </div>
            
            {/* Desktop grid */}
            <div className="hidden md:grid grid-cols-4 gap-2">
              {[
                { name: "LinkedIn", logo: "/linkedin-logo.svg", isWebp: false },
                { name: "X", logo: "/x-logo.svg", isWebp: false },
                { name: "Instagram", logo: "/instagram-logo.svg", isWebp: false },
                { name: "Facebook", logo: "/facebook-logo.svg", isWebp: false },
                { name: "YouTube", logo: "/youtube-logo.svg", isWebp: false },
                { name: "TikTok", logo: "/tiktok-logo.svg", isWebp: false },
                { name: "Threads", logo: "/threads-logo.webp", isWebp: true },
                { name: "Pinterest", logo: "/pinterest-logo.svg", isWebp: false }
              ].map((platform, idx) => (
                <motion.div
                  key={idx}
                  initial={{ scale: 0, rotate: -180 }}
                  whileInView={{ scale: 1, rotate: 0 }}
                  viewport={{ once: true }}
                  transition={{ 
                    delay: 0.4 + idx * 0.05,
                    type: "spring",
                    stiffness: 200
                  }}
                  className="w-16 h-16 rounded-lg bg-[#1a1a1a] border border-palette-cream/10 flex items-center justify-center relative overflow-hidden group hover:border-[#4A9EFF]/30 transition-colors p-3"
                >
                  {/* Shimmer effect on hover */}
                  <motion.div
                    className="absolute inset-0 bg-gradient-to-r from-transparent via-[#4A9EFF]/10 to-transparent opacity-0 group-hover:opacity-100"
                    animate={{ x: ["-100%", "100%"] }}
                    transition={{ 
                      duration: 1.5,
                      repeat: Infinity,
                      ease: "linear"
                    }}
                  />
                  
                  {/* Platform logo */}
                  <div className="relative w-full h-full flex items-center justify-center">
                    <Image 
                      src={platform.logo} 
                      alt={platform.name}
                      width={36}
                      height={36}
                      className={`object-contain w-full h-full ${platform.isWebp ? '' : 'brightness-0 invert opacity-70'}`}
                      style={platform.isWebp ? { filter: 'invert(1) opacity(0.7)' } : {}}
                      unoptimized={platform.isWebp}
                    />
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        </motion.div>
      )
    },
    {
      number: 4,
      icon: Wand2,
      title: t('steps.step4.title'),
      description: t('steps.step4.description'),
      color: "#9333EA", // Purple
      visualElement: (
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          whileInView={{ opacity: 1, scale: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, delay: 0.3 }}
          className="bg-[#1a1a1a] rounded-lg p-4 border border-purple-500/20 relative overflow-hidden"
        >
          <motion.div
            className="absolute inset-0 bg-gradient-to-r from-transparent via-purple-500/10 to-transparent"
            animate={{ x: ["-100%", "100%"] }}
            transition={{ 
              duration: 2,
              repeat: Infinity,
              repeatDelay: 1,
              ease: "linear"
            }}
          />
          <div className="relative space-y-2">
            <div className="h-2 bg-palette-cream/10 rounded-full w-full" />
            <div className="h-2 bg-palette-cream/10 rounded-full w-5/6" />
            <div className="h-2 bg-palette-cream/10 rounded-full w-4/6" />
          </div>
          <motion.div
            initial={{ scale: 0 }}
            whileInView={{ scale: 1 }}
            viewport={{ once: true }}
            transition={{ delay: 0.6, type: "spring" }}
            className="absolute bottom-2 right-2"
          >
            <div className="bg-purple-500/20 rounded-full p-2">
              <Wand2 className="w-4 h-4 text-purple-400" />
            </div>
          </motion.div>
        </motion.div>
      )
    },
    {
      number: 5,
      icon: Calendar,
      title: t('steps.step5.title'),
      description: t('steps.step5.description'),
      color: "#10B981", // Green
      visualElement: (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, delay: 0.4 }}
          className="bg-[#1a1a1a] rounded-lg p-3 border border-green-500/20"
        >
          {/* Calendar with status icons */}
          <div className="grid grid-cols-7 gap-1 mb-3">
            {Array.from({ length: 7 }).map((_, idx) => {
              // Assign statuses to all days with variety
              const statuses = [
                { icon: CheckCircle2, color: "text-green-500" }, // Day 1 - Approved
                { icon: Edit3, color: "text-blue-500" },         // Day 2 - Draft
                { icon: CheckCircle2, color: "text-green-500" }, // Day 3 - Approved
                { icon: X, color: "text-red-500" },              // Day 4 - Rejected
                { icon: Edit3, color: "text-blue-500" },         // Day 5 - Draft
                { icon: CheckCircle2, color: "text-green-500" }, // Day 6 - Approved
                { icon: CheckCircle2, color: "text-green-500" }  // Day 7 - Approved
              ];
              
              const status = statuses[idx];
              
              return (
                <div key={idx} className="aspect-square rounded bg-palette-cream/5 flex items-center justify-center relative">
                  <span className="text-[8px] text-palette-cream/30">{idx + 1}</span>
                  <motion.div
                    initial={{ scale: 0, rotate: -180 }}
                    whileInView={{ scale: 1, rotate: 0 }}
                    viewport={{ once: true }}
                    transition={{ 
                      delay: 0.5 + idx * 0.05,
                      type: "spring",
                      stiffness: 200
                    }}
                    className="absolute -top-0.5 -right-0.5"
                  >
                    {React.createElement(status.icon, { className: `w-2.5 h-2.5 ${status.color}` })}
                  </motion.div>
                </div>
              );
            })}
          </div>
          
          {/* Status legend in single row */}
          <div className="flex items-center justify-between gap-2">
            {[
              { icon: CheckCircle2, iconColor: "text-green-500", label: "Approved", bgColor: "bg-green-500" },
              { icon: X, iconColor: "text-red-500", label: "Rejected", bgColor: "bg-red-500" },
              { icon: Edit3, iconColor: "text-blue-500", label: "Draft", bgColor: "bg-blue-500" }
            ].map((post, idx) => {
              const Icon = post.icon;
              return (
                <motion.div
                  key={idx}
                  initial={{ scale: 0, opacity: 0 }}
                  whileInView={{ scale: 1, opacity: 1 }}
                  viewport={{ once: true }}
                  transition={{ delay: 0.7 + idx * 0.1, duration: 0.3 }}
                  className="flex items-center gap-1.5 flex-1"
                >
                  <div 
                    className="h-5 rounded flex items-center px-2 gap-1 flex-1"
                    style={{ 
                      backgroundColor: `${post.bgColor}20`
                    }}
                  >
                    <Icon className={`w-2.5 h-2.5 ${post.iconColor} flex-shrink-0`} />
                    <span className="text-[9px] text-palette-cream/50 truncate">{post.label}</span>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </motion.div>
      )
    },
    {
      number: 6,
      icon: Rocket,
      title: t('steps.step6.title'),
      description: t('steps.step6.description'),
      color: "#ff6d1f", // Orange
      visualElement: (
        <motion.div
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, delay: 0.5 }}
          className="relative"
        >
          {/* Rocket icon in top-right corner */}
          <motion.div
            initial={{ scale: 0 }}
            whileInView={{ scale: 1 }}
            viewport={{ once: true }}
            transition={{ delay: 1.2, type: "spring" }}
            className="absolute -top-4 -right-4 md:-top-5 md:-right-5 z-20"
          >
            <div className="bg-palette-orange rounded-full p-1.5 shadow-lg">
              <Rocket className="w-4 h-4 text-white" />
            </div>
          </motion.div>
          
          <div className="flex justify-center items-center gap-1.5 sm:gap-2 flex-wrap">
            {[
              { name: "LinkedIn", logo: "/linkedin-logo.svg", bgColor: "#0A66C2", isWebp: false, hasGradient: false },
              { name: "X", logo: "/x-logo.svg", bgColor: "#000000", isWebp: false, hasGradient: false },
              { name: "Instagram", logo: "/instagram-logo.png", bgColor: "#E4405F", isWebp: false, hasGradient: true, gradientFrom: "#E4405F", gradientVia: "#F56040", gradientTo: "#FCAF45" },
              { name: "Facebook", logo: "/facebook-logo.svg", bgColor: "#1877F2", isWebp: false, hasGradient: false },
              { name: "YouTube", logo: "/youtube-logo.svg", bgColor: "#FF0000", isWebp: false, hasGradient: false },
              { name: "TikTok", logo: "/tiktok-logo.svg", bgColor: "#000000", isWebp: false, hasGradient: false },
              { name: "Threads", logo: "/threads-logo.webp", bgColor: "#000000", isWebp: true, hasGradient: false },
              { name: "Pinterest", logo: "/pinterest-logo.svg", bgColor: "#BD081C", isWebp: false, hasGradient: false }
            ].map((platform, idx) => {
              const backgroundStyle = platform.hasGradient
                ? {
                    background: `linear-gradient(135deg, ${platform.gradientFrom} 0%, ${platform.gradientVia} 50%, ${platform.gradientTo} 100%)`
                  }
                : { backgroundColor: platform.bgColor };
              
              // Don't apply invert filter to webp files (like Threads) or gradient logos (like Instagram)
              const shouldInvert = !platform.isWebp && !platform.hasGradient;
              
              return (
                <motion.div
                  key={idx}
                  initial={{ scale: 0, y: 20 }}
                  whileInView={{ scale: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ 
                    delay: 0.7 + idx * 0.1,
                    type: "spring",
                    stiffness: 200
                  }}
                  whileHover={{ scale: 1.2, rotate: 5 }}
                  className="w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center relative overflow-hidden p-1.5 sm:p-2"
                  style={backgroundStyle}
                >
                  <motion.div
                    className="absolute inset-0 rounded-full"
                    style={backgroundStyle}
                    animate={{ 
                      scale: [1, 1.3, 1],
                      opacity: [0.5, 0, 0.5]
                    }}
                    transition={{ 
                      duration: 2,
                      repeat: Infinity,
                      delay: idx * 0.2
                    }}
                  />
                  <div className="relative z-10 w-full h-full flex items-center justify-center">
                    <Image 
                      src={platform.logo} 
                      alt={platform.name}
                      width={24}
                      height={24}
                      className={`object-contain w-full h-full ${shouldInvert ? 'brightness-0 invert' : ''}`}
                      unoptimized={platform.isWebp}
                    />
                  </div>
                </motion.div>
              );
            })}
          </div>
        </motion.div>
      )
    }
  ];

  return (
    <section id="how-it-works" className="py-24 md:py-32 bg-[#1a1a1a] relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-20 right-20 w-96 h-96 bg-palette-orange/5 rounded-full blur-3xl animate-pulse"></div>
        <div className="absolute bottom-20 left-20 w-80 h-80 bg-palette-blue/5 rounded-full blur-3xl animate-pulse delay-1000"></div>
      </div>

      <Container className="relative z-10">
        {/* Section Header */}
        <div className="text-center mb-20 max-w-3xl mx-auto">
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

        {/* Steps */}
        <div className="max-w-5xl mx-auto space-y-8 md:space-y-12">
          {steps.map((step, idx) => {
            const Icon = step.icon;
            const isEven = idx % 2 === 0;
            
            return (
              <motion.div
                key={step.number}
                initial={{ opacity: 0, y: 50 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-100px" }}
                transition={{ duration: 0.6, delay: idx * 0.1 }}
                className="relative"
              >
                <div className={`grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-12 items-center ${isEven ? '' : 'md:flex-row-reverse'}`}>
                  {/* Content Side */}
                  <div className={`${!isEven ? 'md:order-2' : ''}`}>
                    <div className="flex items-start gap-4">
                      {/* Step Number */}
                      <motion.div
                        whileHover={{ scale: 1.1, rotate: 5 }}
                        className="flex-shrink-0 w-12 h-12 md:w-14 md:h-14 rounded-full flex items-center justify-center font-black text-xl md:text-2xl relative"
                        style={{
                          backgroundColor: `${step.color}15`,
                          border: `2px solid ${step.color}40`,
                          color: step.color
                        }}
                      >
                        <span className="relative z-10">{step.number}</span>
                        <motion.div
                          className="absolute inset-0 rounded-full"
                          style={{ backgroundColor: step.color }}
                          animate={{ 
                            scale: [1, 1.2, 1],
                            opacity: [0.2, 0, 0.2]
                          }}
                          transition={{ 
                            duration: 2,
                            repeat: Infinity,
                            delay: idx * 0.3
                          }}
                        />
                      </motion.div>

                      {/* Text Content */}
                      <div className="flex-1">
                        <div className="flex items-center gap-3 mb-3">
                          <div 
                            className="w-10 h-10 rounded-lg flex items-center justify-center"
                            style={{ backgroundColor: `${step.color}15` }}
                          >
                            <Icon className="w-5 h-5" style={{ color: step.color }} />
                          </div>
                          <h3 className="text-2xl md:text-3xl font-bold text-palette-cream">
                            {step.title}
                          </h3>
                        </div>
                        <p className="text-base md:text-lg text-palette-cream/70 leading-relaxed">
                          {step.description}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Visual Side */}
                  <div className={`${!isEven ? 'md:order-1' : ''}`}>
                    <div className="bg-palette-dark-lighter border border-palette-cream/10 rounded-2xl p-6 md:p-8 shadow-xl hover:border-palette-orange/30 transition-colors duration-300">
                      {step.visualElement}
                    </div>
                  </div>
                </div>

                {/* Connecting Arrow (except last step) */}
                {idx < steps.length - 1 && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.5 }}
                    whileInView={{ opacity: 1, scale: 1 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.5, delay: 0.3 }}
                    className="hidden md:flex justify-center my-8"
                  >
                    <motion.div
                      animate={{ y: [0, 10, 0] }}
                      transition={{ 
                        duration: 2,
                        repeat: Infinity,
                        ease: "easeInOut"
                      }}
                    >
                      <ArrowRight 
                        className="w-8 h-8 text-palette-orange/50 rotate-90"
                        strokeWidth={2.5}
                      />
                    </motion.div>
                  </motion.div>
                )}
              </motion.div>
            );
          })}
        </div>

        {/* CTA at the bottom */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: 0.3 }}
          className="mt-20 text-center"
        >
          <motion.button
            onClick={() => router.push('/workspace/new')}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            className="inline-flex items-center gap-2 bg-palette-orange hover:bg-palette-orange/90 text-white font-bold px-8 py-4 rounded-xl shadow-lg hover:shadow-xl transition-all duration-300"
          >
            {t('cta')}
            <ArrowRight className="w-5 h-5" />
          </motion.button>
        </motion.div>
      </Container>
    </section>
  );
}
