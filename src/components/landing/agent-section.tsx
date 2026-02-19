"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { motion } from "framer-motion";
import {
  PenTool,
  Brain,
  Target,
  Globe,
  ImageIcon,
  BarChart3,
  Bot,
} from "lucide-react";

const Container = ({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) => (
  <div className={`container mx-auto px-4 ${className || ""}`}>{children}</div>
);

const capabilities = [
  { icon: PenTool, key: "contentCreation" },
  { icon: Brain, key: "brandIntelligence" },
  { icon: Target, key: "strategyPlanning" },
  { icon: Globe, key: "webResearch" },
  { icon: ImageIcon, key: "imageGeneration" },
  { icon: BarChart3, key: "postAnalytics" },
] as const;

function AntHeadIcon({ className }: { className?: string }) {
  return (
    <>
      <style>{`
        .agent-ant-head:hover .agent-antenna-l {
          animation: agent-ant-antenna-left 0.6s ease-in-out infinite;
          transform-origin: 52% 48%;
        }
        .agent-ant-head:hover .agent-antenna-r {
          animation: agent-ant-antenna-right 0.6s ease-in-out infinite 0.1s;
          transform-origin: 48% 48%;
        }
        @keyframes agent-ant-antenna-left {
          0%, 100% { transform: rotate(0deg); }
          50% { transform: rotate(-8deg); }
        }
        @keyframes agent-ant-antenna-right {
          0%, 100% { transform: rotate(0deg); }
          50% { transform: rotate(8deg); }
        }
      `}</style>
      <svg viewBox="0 0 100 100" className={className} fill="currentColor">
        <g className="agent-ant-head">
          <g className="agent-antenna-l">
            <path d="M38 42 Q30 20 18 10" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
            <circle cx="17" cy="9" r="4" />
          </g>
          <g className="agent-antenna-r">
            <path d="M62 42 Q70 20 82 10" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
            <circle cx="83" cy="9" r="4" />
          </g>
          <ellipse cx="50" cy="60" rx="30" ry="32" />
          <ellipse cx="39" cy="54" rx="5.5" ry="6" fill="white" />
          <ellipse cx="61" cy="54" rx="5.5" ry="6" fill="white" />
          <ellipse cx="40" cy="55" rx="2.5" ry="3" fill="#1a1a1a" />
          <ellipse cx="62" cy="55" rx="2.5" ry="3" fill="#1a1a1a" />
          <path d="M40 82 Q38 92 32 95" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M60 82 Q62 92 68 95" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
        </g>
      </svg>
    </>
  );
}

export default function AgentSection() {
  const t = useTranslations("landing.agent");

  return (
    <section className="py-24 md:py-32 bg-palette-dark relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-20 right-20 w-96 h-96 bg-palette-orange/5 rounded-full blur-3xl animate-pulse" />
        <div className="absolute bottom-40 left-20 w-80 h-80 bg-palette-blue/5 rounded-full blur-3xl animate-pulse delay-1000" />
      </div>

      <Container className="relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-16 items-center">
          {/* Left: Big AntHead Icon (desktop only) */}
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.2, type: "spring", stiffness: 150 }}
            className="hidden lg:flex items-center justify-center"
          >
            <div className="relative agent-ant-head cursor-pointer">
              <div className="absolute inset-0 bg-palette-orange/20 rounded-full blur-3xl scale-75" />
              <motion.div
                className="absolute inset-0 flex items-center justify-center"
                animate={{
                  scale: [1, 1.15, 1],
                  opacity: [0.3, 0, 0.3],
                }}
                transition={{
                  duration: 3,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
              >
                <div className="w-64 h-64 rounded-full border-2 border-palette-orange/30" />
              </motion.div>
              <AntHeadIcon className="w-64 h-64 text-palette-orange relative z-10" />
            </div>
          </motion.div>

          {/* Right: Text Content */}
          <motion.div
            initial={{ opacity: 0, x: 30 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
          >
            {/* Badge */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.4 }}
              className="inline-flex items-center gap-2 bg-palette-orange/10 border border-palette-orange/20 text-palette-orange px-4 py-1.5 rounded-full text-sm font-semibold mb-6"
            >
              <Bot className="w-4 h-4" />
              {t("badge")}
            </motion.div>

            {/* Headline */}
            <motion.h2
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, delay: 0.1 }}
              className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-cream mb-6 leading-tight"
            >
              {t("title")}{" "}
              <span className="text-palette-orange">{t("titleHighlight")}</span>
            </motion.h2>

            {/* Description */}
            <motion.p
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, delay: 0.2 }}
              className="text-lg md:text-xl text-palette-cream/70 mb-8 leading-relaxed max-w-lg"
            >
              {t("subtitle")}
            </motion.p>

            {/* AntHead Icon (mobile only, between subtitle and capabilities) */}
            <motion.div
              initial={{ opacity: 0, scale: 0.8 }}
              whileInView={{ opacity: 1, scale: 1 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: 0.2, type: "spring", stiffness: 150 }}
              className="flex lg:hidden items-center justify-center mb-8"
            >
              <div className="relative agent-ant-head cursor-pointer">
                <div className="absolute inset-0 bg-palette-orange/20 rounded-full blur-3xl scale-75" />
                <motion.div
                  className="absolute inset-0 flex items-center justify-center"
                  animate={{
                    scale: [1, 1.15, 1],
                    opacity: [0.3, 0, 0.3],
                  }}
                  transition={{
                    duration: 3,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }}
                >
                  <div className="w-28 h-28 rounded-full border-2 border-palette-orange/30" />
                </motion.div>
                <AntHeadIcon className="w-28 h-28 text-palette-orange relative z-10" />
              </div>
            </motion.div>

            {/* Capabilities Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {capabilities.map((cap, index) => (
                <motion.div
                  key={cap.key}
                  initial={{ opacity: 0, y: 15 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.4, delay: 0.3 + index * 0.08 }}
                  className="flex items-start gap-3 bg-palette-cream/[0.04] border border-palette-cream/10 rounded-xl px-4 py-3 hover:border-palette-orange/30 transition-colors duration-200"
                >
                  <cap.icon className="w-5 h-5 text-palette-orange shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-medium text-palette-orange/90 italic">
                      {t(`capabilities.${cap.key}.title`)}
                    </p>
                    <p className="text-xs text-palette-cream/50 mt-0.5">
                      {t(`capabilities.${cap.key}.description`)}
                    </p>
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>
        </div>
      </Container>
    </section>
  );
}
