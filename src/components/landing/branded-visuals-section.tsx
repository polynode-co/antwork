"use client";

import React from "react";
import Image from "next/image";
import { motion } from "framer-motion";
import { useTranslations } from "next-intl";

const cards = [
  {
    key: "minimalist",
    image: "/branded-visual-minimalist.png",
    tagBg: "bg-zinc-800/80 text-white",
  },
  {
    key: "bold",
    image: "/branded-visual-bold.png",
    tagBg: "bg-white/20 text-white",
  },
  {
    key: "playful",
    image: "/branded-visual-playful.png",
    tagBg: "bg-white/25 text-white",
  },
];

export default function BrandedVisualsSection() {
  const t = useTranslations("landing.brandedVisuals");

  return (
    <section className="py-20 md:py-28 bg-palette-dark relative">
      <div className="container mx-auto px-4 max-w-6xl">
        {/* Header */}
        <div className="text-center mb-14 md:mb-20">
          <motion.h2
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4 }}
            className="text-3xl sm:text-4xl md:text-5xl font-bold text-palette-cream leading-tight"
          >
            {t("title")}{" "}
            <span className="text-palette-orange">{t("titleHighlight")}</span>
          </motion.h2>
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4, delay: 0.1 }}
            className="mt-4 text-palette-cream/50 text-base md:text-lg max-w-2xl mx-auto"
          >
            {t("subtitle")}
          </motion.p>
        </div>

        {/* Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 md:gap-8">
          {cards.map((card, i) => (
            <motion.div
              key={card.key}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.4, delay: i * 0.1 }}
              className="group relative aspect-[3/4] rounded-2xl overflow-hidden border border-palette-cream/10 shadow-lg hover:shadow-xl transition-shadow duration-300"
            >
              <Image
                src={card.image}
                alt={t(`cards.${card.key}.brand`)}
                fill
                className="object-cover"
                sizes="(max-width: 768px) 100vw, 33vw"
              />

              {/* Content overlay */}
              <div className="relative h-full flex flex-col justify-end p-6 bg-gradient-to-t from-black/50 to-transparent">
                <span
                  className={`inline-block self-start px-3 py-1 rounded-full text-xs font-medium mb-3 ${card.tagBg} backdrop-blur-sm`}
                >
                  {t(`cards.${card.key}.label`)}
                </span>
                <h3 className="text-xl font-bold text-white">
                  {t(`cards.${card.key}.brand`)}
                </h3>
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
