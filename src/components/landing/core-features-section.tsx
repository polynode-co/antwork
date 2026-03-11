"use client";

import React from "react";
import Image from "next/image";
import { useTranslations, useLocale } from "next-intl";
import { motion } from "framer-motion";
import { MessageSquare, Share2, Brain, BarChart3 } from "lucide-react";
import { getConfig } from "@/lib/config";

const bucket = getConfig().firebase.storageBucket;
const storageUrl = (file: string) =>
  `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/landing%2F${file}?alt=media`;

const features = [
  { key: "feat2", icon: Share2, video: storageUrl("composer.mp4") },
  { key: "feat1", icon: MessageSquare, video: storageUrl("agent-chat.mp4") },
  { key: "feat3", icon: Brain, svg: true },
  { key: "feat4", icon: BarChart3, video: storageUrl("analytics.mp4") },
] as const;

export default function CoreFeaturesSection() {
  const t = useTranslations("landing.coreFeatures");
  const locale = useLocale();

  return (
    <section className="py-24 md:py-32 bg-palette-dark relative overflow-hidden">
      <div className="container mx-auto px-4">
        {/* Section Label */}
        <motion.p
          initial={{ opacity: 0, y: 10 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center text-xs font-semibold tracking-[3px] text-palette-orange font-mono mb-6"
        >
          {t("label")}
        </motion.p>

        {/* Section Headline */}
        <motion.h2
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ delay: 0.1 }}
          className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-palette-cream text-center mb-16 md:mb-24 max-w-3xl mx-auto leading-tight"
        >
          {t("headline")}
        </motion.h2>

        {/* Feature Rows */}
        <div className="flex flex-col gap-16 md:gap-24 max-w-7xl mx-auto">
          {features.map((feat, index) => {
            const isReversed = index % 2 === 1;
            const Icon = feat.icon;

            return (
              <motion.div
                key={feat.key}
                initial={{ opacity: 0, y: 40 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.6 }}
                className={`flex flex-col ${isReversed ? "md:flex-row-reverse" : "md:flex-row"} items-center gap-8 md:gap-12`}
              >
                {/* Text Content */}
                <div className="md:w-5/12 flex flex-col gap-5">
                  <div className="w-12 h-12 rounded-xl bg-[#3A2A1A] flex items-center justify-center">
                    <Icon className="w-6 h-6 text-palette-orange" />
                  </div>
                  <h3 className="text-2xl md:text-3xl font-bold text-palette-cream leading-tight">
                    {t(`${feat.key}.title`)}
                  </h3>
                  <p className="text-base md:text-lg text-palette-cream/60 leading-relaxed">
                    {t(`${feat.key}.description`)}
                  </p>
                </div>

                {/* Media */}
                <div className="md:w-7/12 w-full">
                  {'video' in feat && feat.video ? (
                    <video
                      className="w-full aspect-[16/10] rounded-2xl bg-[#2E2E2E] border border-[#3A3A3A] object-cover"
                      autoPlay
                      loop
                      muted
                      playsInline
                    >
                      <source src={feat.video} type="video/mp4" />
                    </video>
                  ) : 'svg' in feat && feat.svg ? (
                    <Image
                      src={locale === "es" ? "/ai-brand-flow-es.svg" : "/ai-brand-flow.svg"}
                      alt={t(`${feat.key}.title`)}
                      width={600}
                      height={400}
                      className="w-full h-auto"
                    />
                  ) : (
                    <div className="w-full aspect-[16/10] rounded-2xl bg-[#2E2E2E] border border-[#3A3A3A] flex items-center justify-center">
                      <Icon className="w-10 h-10 text-palette-cream/20" />
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
