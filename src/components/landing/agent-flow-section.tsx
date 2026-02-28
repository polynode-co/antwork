"use client";

import React from "react";
import { useTranslations, useLocale } from "next-intl";
import Image from "next/image";
import { motion } from "framer-motion";

export default function AgentFlowSection() {
  const t = useTranslations("landing.agentFlow");
  const locale = useLocale();
  const svgSrc = locale === "es" ? "/ai-brand-flow-es.svg" : "/ai-brand-flow.svg";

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

      {/* SVG Graphic — full width, no container constraint */}
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={{ duration: 0.6, delay: 0.2 }}
        className="w-full max-w-[1400px] mx-auto px-2 sm:px-4"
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
    </section>
  );
}
