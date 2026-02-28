"use client";

import React from "react";
import { useTranslations, useLocale } from "next-intl";
import Image from "next/image";
import { motion } from "framer-motion";
import { AntHead } from "@/components/ui/ant-head";
import { Globe, Share2, BarChart3 } from "lucide-react";

const sourceIcons = [Globe, Share2, BarChart3] as const;
const sourceKeys = ["website", "socials", "performance"] as const;
const sourceColors = ["text-blue-400", "text-purple-400", "text-emerald-400"] as const;
const sourceDotColors = ["bg-blue-400", "bg-purple-400", "bg-emerald-400"] as const;
const sourceGlows = ["shadow-blue-400/40", "shadow-purple-400/40", "shadow-emerald-400/40"] as const;

const outputKeys = ["onBrand", "targeted", "learning"] as const;
const outputBadges = ["ON-BRAND", "TARGETED", "VIRAL"] as const;
const outputBadgeColors = [
  "bg-palette-orange/20 text-palette-orange border-palette-orange/30",
  "bg-blue-400/20 text-blue-400 border-blue-400/30",
  "bg-emerald-400/20 text-emerald-400 border-emerald-400/30",
] as const;

export default function AgentFlowSection() {
  const t = useTranslations("landing.agentFlow");
  const locale = useLocale();
  const svgSrc =
    locale === "es" ? "/ai-brand-flow-es.svg" : "/ai-brand-flow.svg";

  return (
    <section className="py-16 md:py-24 bg-palette-dark relative overflow-hidden">
      <div className="container mx-auto px-4 relative z-10">
        {/* Header */}
        <div className="text-center mb-10 md:mb-14 max-w-3xl mx-auto">
          <motion.h2
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-cream mb-6 leading-tight"
          >
            {t("title")}
          </motion.h2>
          <motion.p
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="text-lg md:text-xl text-palette-cream/70"
          >
            {t("subtitle")}
          </motion.p>
        </div>
      </div>

      {/* Desktop: SVG graphic */}
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={{ duration: 0.6, delay: 0.2 }}
        className="hidden md:block w-full max-w-[1400px] mx-auto px-2 sm:px-4"
      >
        <Image
          src={svgSrc}
          alt="Antwork learning flow: website, social profiles, and performance data feed into Antwork to produce on-brand, targeted, viral posts"
          width={1400}
          height={720}
          className="w-full h-auto"
          priority={false}
          loading="lazy"
        />
      </motion.div>

      {/* Mobile: Visual flow layout */}
      <div className="md:hidden px-4 relative">
        {/* Animated pulse keyframes */}
        <style>{`
          @keyframes flow-pulse {
            0%, 100% { opacity: 0.15; }
            50% { opacity: 0.4; }
          }
          @keyframes dot-travel {
            0% { transform: translateY(0); opacity: 0; }
            20% { opacity: 1; }
            80% { opacity: 1; }
            100% { transform: translateY(100%); opacity: 0; }
          }
        `}</style>

        {/* ── DATA SOURCES: 3 icon circles in a row ── */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.4, delay: 0.1 }}
        >
          <p className="text-[10px] font-semibold tracking-[0.2em] uppercase text-palette-cream/40 text-center mb-5">
            {t("dataSources")}
          </p>
          <div className="flex justify-center gap-6">
            {sourceKeys.map((key, i) => {
              const Icon = sourceIcons[i];
              return (
                <motion.div
                  key={key}
                  initial={{ opacity: 0, y: 10 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.3, delay: 0.15 + i * 0.1 }}
                  className="flex flex-col items-center gap-2 w-24"
                >
                  <div
                    className={`w-14 h-14 rounded-2xl bg-white/[0.05] border border-white/10 flex items-center justify-center shadow-lg ${sourceGlows[i]}`}
                  >
                    <Icon className={`w-6 h-6 ${sourceColors[i]}`} />
                  </div>
                  <p className="text-[11px] font-semibold text-palette-cream text-center leading-tight">
                    {t(`sources.${key}.title`)}
                  </p>
                  <p className="text-[9px] text-palette-cream/40 text-center leading-tight">
                    {t(`sources.${key}.desc`)}
                  </p>
                </motion.div>
              );
            })}
          </div>
        </motion.div>

        {/* ── CONVERGING LINES ── */}
        <motion.div
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, delay: 0.3 }}
          className="flex justify-center my-2"
        >
          <svg
            width="200"
            height="48"
            viewBox="0 0 200 48"
            fill="none"
            className="overflow-visible"
          >
            {/* Left line */}
            <path
              d="M40 0 Q40 24 100 44"
              stroke="url(#grad-blue)"
              strokeWidth="1.5"
              strokeDasharray="4 3"
              opacity="0.5"
            />
            {/* Center line */}
            <path
              d="M100 0 L100 44"
              stroke="url(#grad-purple)"
              strokeWidth="1.5"
              strokeDasharray="4 3"
              opacity="0.5"
            />
            {/* Right line */}
            <path
              d="M160 0 Q160 24 100 44"
              stroke="url(#grad-green)"
              strokeWidth="1.5"
              strokeDasharray="4 3"
              opacity="0.5"
            />
            {/* Animated dots on lines */}
            <circle r="2.5" fill="#60a5fa">
              <animateMotion
                dur="2s"
                repeatCount="indefinite"
                path="M40 0 Q40 24 100 44"
              />
            </circle>
            <circle r="2.5" fill="#c084fc">
              <animateMotion
                dur="2s"
                repeatCount="indefinite"
                path="M100 0 L100 44"
                begin="0.3s"
              />
            </circle>
            <circle r="2.5" fill="#34d399">
              <animateMotion
                dur="2s"
                repeatCount="indefinite"
                path="M160 0 Q160 24 100 44"
                begin="0.6s"
              />
            </circle>
            <defs>
              <linearGradient id="grad-blue" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.6" />
                <stop offset="100%" stopColor="#60a5fa" stopOpacity="0.1" />
              </linearGradient>
              <linearGradient id="grad-purple" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#c084fc" stopOpacity="0.6" />
                <stop offset="100%" stopColor="#c084fc" stopOpacity="0.1" />
              </linearGradient>
              <linearGradient id="grad-green" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#34d399" stopOpacity="0.6" />
                <stop offset="100%" stopColor="#34d399" stopOpacity="0.1" />
              </linearGradient>
            </defs>
          </svg>
        </motion.div>

        {/* ── ANTWORK HUB ── */}
        <motion.div
          initial={{ opacity: 0, scale: 0.85 }}
          whileInView={{ opacity: 1, scale: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, delay: 0.25 }}
          className="flex justify-center relative"
        >
          {/* Radial glow rings */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div
              className="w-48 h-48 rounded-full border border-palette-orange/10"
              style={{ animation: "flow-pulse 3s ease-in-out infinite" }}
            />
          </div>
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div
              className="w-64 h-64 rounded-full border border-palette-orange/5"
              style={{
                animation: "flow-pulse 3s ease-in-out infinite 0.5s",
              }}
            />
          </div>

          <div className="relative z-10 flex flex-col items-center">
            {/* Glow behind */}
            <div className="absolute -inset-6 bg-palette-orange/8 rounded-full blur-2xl" />
            {/* Circle */}
            <div className="relative w-28 h-28 rounded-full border-2 border-palette-orange/30 bg-gradient-to-b from-palette-orange/10 to-transparent flex flex-col items-center justify-center">
              <AntHead
                size="lg"
                animate
                className="w-10 h-10 text-palette-orange"
              />
              <p className="text-[11px] font-black text-palette-cream mt-1 tracking-wider">
                ANTWORK
              </p>
              <p className="text-[8px] text-palette-cream/40">
                {t("centerLabel")}
              </p>
            </div>
          </div>
        </motion.div>

        {/* ── DIVERGING LINES ── */}
        <motion.div
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, delay: 0.4 }}
          className="flex justify-center my-2"
        >
          <svg
            width="200"
            height="48"
            viewBox="0 0 200 48"
            fill="none"
            className="overflow-visible"
          >
            <path
              d="M100 0 Q100 24 40 44"
              stroke="url(#grad-out)"
              strokeWidth="1.5"
              strokeDasharray="4 3"
              opacity="0.4"
            />
            <path
              d="M100 0 L100 44"
              stroke="url(#grad-out)"
              strokeWidth="1.5"
              strokeDasharray="4 3"
              opacity="0.4"
            />
            <path
              d="M100 0 Q100 24 160 44"
              stroke="url(#grad-out)"
              strokeWidth="1.5"
              strokeDasharray="4 3"
              opacity="0.4"
            />
            {/* Animated dots */}
            <circle r="2.5" fill="#f97316">
              <animateMotion
                dur="2s"
                repeatCount="indefinite"
                path="M100 0 Q100 24 40 44"
                begin="1s"
              />
            </circle>
            <circle r="2.5" fill="#f97316">
              <animateMotion
                dur="2s"
                repeatCount="indefinite"
                path="M100 0 L100 44"
                begin="1.2s"
              />
            </circle>
            <circle r="2.5" fill="#f97316">
              <animateMotion
                dur="2s"
                repeatCount="indefinite"
                path="M100 0 Q100 24 160 44"
                begin="1.4s"
              />
            </circle>
            <defs>
              <linearGradient id="grad-out" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f97316" stopOpacity="0.5" />
                <stop offset="100%" stopColor="#f97316" stopOpacity="0.1" />
              </linearGradient>
            </defs>
          </svg>
        </motion.div>

        {/* ── RESULTS: 3 distinct mini-cards in a row ── */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.4, delay: 0.35 }}
        >
          <p className="text-[10px] font-semibold tracking-[0.2em] uppercase text-palette-cream/40 text-center mb-5">
            {t("results")}
          </p>
          <div className="flex justify-center gap-3">
            {outputKeys.map((key, i) => (
              <motion.div
                key={key}
                initial={{ opacity: 0, y: 10 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.3, delay: 0.4 + i * 0.1 }}
                className="flex-1 max-w-[120px]"
              >
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 flex flex-col items-center gap-2 h-full">
                  {/* Badge */}
                  <span
                    className={`text-[8px] font-bold px-2 py-0.5 rounded-full border ${outputBadgeColors[i]}`}
                  >
                    {outputBadges[i]}
                  </span>

                  {/* Visual element per card */}
                  {i === 0 && (
                    /* On-brand: mini post preview */
                    <div className="w-full rounded-lg bg-white/[0.06] p-2 space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <div className="w-3 h-3 rounded-full bg-palette-orange/60" />
                        <div className="h-1.5 bg-white/20 rounded-full flex-1" />
                      </div>
                      <div className="h-1 bg-white/10 rounded-full w-full" />
                      <div className="h-1 bg-white/10 rounded-full w-4/5" />
                      <div className="h-1 bg-white/10 rounded-full w-3/5" />
                    </div>
                  )}

                  {i === 1 && (
                    /* Targeted: platform icons row */
                    <div className="flex gap-1.5 py-1">
                      {[
                        "/linkedin-logo.svg",
                        "/x-logo.svg",
                        "/instagram-logo.svg",
                        "/facebook-logo.svg",
                      ].map((logo) => (
                        <Image
                          key={logo}
                          src={logo}
                          alt=""
                          width={16}
                          height={16}
                          className="w-4 h-4 brightness-0 invert opacity-50"
                        />
                      ))}
                    </div>
                  )}

                  {i === 2 && (
                    /* Learning: mini chart */
                    <svg
                      viewBox="0 0 60 28"
                      className="w-full h-7"
                      fill="none"
                    >
                      <path
                        d="M4 24 Q15 22 25 16 Q35 10 45 8 Q52 6 56 2"
                        stroke="#34d399"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                      <circle cx="56" cy="2" r="2.5" fill="#34d399" />
                    </svg>
                  )}

                  {/* Title */}
                  <p className="text-[10px] font-bold text-palette-cream text-center leading-tight">
                    {t(`outputs.${key}.title`)}
                  </p>
                </div>
              </motion.div>
            ))}
          </div>
        </motion.div>

        {/* Tagline */}
        <motion.p
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.4, delay: 0.5 }}
          className="text-[10px] tracking-[0.12em] uppercase text-palette-cream/30 text-center mt-8 font-medium"
        >
          {t("tagline")}
        </motion.p>
      </div>
    </section>
  );
}
