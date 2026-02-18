"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { ArrowRight, Share2 } from "lucide-react";
import { motion } from "framer-motion";
import Image from "next/image";

const Container = ({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) => (
  <div className={`container mx-auto px-4 ${className || ""}`}>{children}</div>
);

const platforms = [
  { name: "LinkedIn", logo: "/linkedin-logo.svg", isWebp: false },
  { name: "X", logo: "/x-logo.svg", isWebp: false },
  { name: "YouTube", logo: "/youtube-logo.svg", isWebp: false },
  { name: "Facebook", logo: "/facebook-logo.svg", isWebp: false },
  { name: "Instagram", logo: "/instagram-logo.svg", isWebp: false },
  { name: "TikTok", logo: "/tiktok-logo.svg", isWebp: false },
  { name: "Threads", logo: "/threads-logo.webp", isWebp: true },
  { name: "Pinterest", logo: "/pinterest-logo.svg", isWebp: false },
];

export default function CrossPostingSection() {
  const t = useTranslations("landing.crossPosting");
  const router = useRouter();

  // Position 8 icons in an arc around the center
  // Using a semicircle/arc layout on the right side
  const getIconPosition = (index: number, total: number) => {
    const startAngle = -Math.PI * 0.85;
    const endAngle = Math.PI * 0.85;
    const angle = startAngle + (endAngle - startAngle) * (index / (total - 1));
    const radiusX = 140;
    const radiusY = 140;
    return {
      x: Math.cos(angle) * radiusX,
      y: Math.sin(angle) * radiusY,
    };
  };

  return (
    <section className="py-24 md:py-32 bg-palette-dark relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-40 left-20 w-96 h-96 bg-palette-orange/5 rounded-full blur-3xl animate-pulse" />
        <div className="absolute bottom-20 right-40 w-80 h-80 bg-palette-blue/5 rounded-full blur-3xl animate-pulse delay-1000" />
      </div>

      <Container className="relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-16 items-center">
          {/* Left: Text Content */}
          <motion.div
            initial={{ opacity: 0, x: -30 }}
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
              <Share2 className="w-4 h-4" />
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
              {t("description")}
            </motion.p>

            {/* CTAs */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, delay: 0.3 }}
              className="flex flex-col sm:flex-row gap-4"
            >
              {/* Primary CTA */}
              <motion.button
                onClick={() => router.push("/login")}
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                className="inline-flex items-center justify-center gap-2 bg-gradient-to-r from-palette-orange to-[#e85d0f] hover:from-[#e85d0f] hover:to-palette-orange text-white font-bold px-8 py-4 rounded-xl shadow-lg hover:shadow-xl transition-all duration-300"
              >
                {t("ctaPrimary")}
                <ArrowRight className="w-5 h-5" />
              </motion.button>

              {/* Secondary CTA */}
              <motion.button
                onClick={() => {
                  document
                    .getElementById("hero")
                    ?.scrollIntoView({ behavior: "smooth" });
                }}
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                className="inline-flex items-center justify-center gap-2 border border-palette-cream/20 hover:border-palette-cream/40 text-palette-cream font-bold px-8 py-4 rounded-xl transition-all duration-300"
              >
                {t("ctaSecondary")}
              </motion.button>
            </motion.div>
          </motion.div>

          {/* Right: Visual Diagram */}
          <motion.div
            initial={{ opacity: 0, x: 30 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.2 }}
            className="flex items-center justify-center"
          >
            <div className="relative w-full max-w-md aspect-square bg-palette-cream/[0.03] border border-palette-cream/10 rounded-3xl p-8 flex items-center justify-center">
              {/* SVG Lines connecting center to platforms */}
              <svg
                className="absolute inset-0 w-full h-full"
                viewBox="-200 -200 400 400"
                fill="none"
              >
                {platforms.map((_, index) => {
                  const pos = getIconPosition(index, platforms.length);
                  return (
                    <motion.line
                      key={index}
                      x1={0}
                      y1={0}
                      x2={pos.x}
                      y2={pos.y}
                      stroke="url(#lineGradient)"
                      strokeWidth={1.5}
                      strokeDasharray="6 4"
                      initial={{ pathLength: 0, opacity: 0 }}
                      whileInView={{ pathLength: 1, opacity: 1 }}
                      viewport={{ once: true }}
                      transition={{
                        duration: 0.8,
                        delay: 0.4 + index * 0.1,
                        ease: "easeOut",
                      }}
                    />
                  );
                })}
                {/* Pulse animation circles along lines */}
                {platforms.map((_, index) => {
                  const pos = getIconPosition(index, platforms.length);
                  return (
                    <motion.circle
                      key={`pulse-${index}`}
                      r={3}
                      fill="#FF6D1F"
                      initial={{ opacity: 0 }}
                      whileInView={{ opacity: 1 }}
                      viewport={{ once: true }}
                      transition={{ delay: 1.2 + index * 0.1 }}
                    >
                      <animateMotion
                        dur={`${2 + index * 0.3}s`}
                        repeatCount="indefinite"
                        path={`M0,0 L${pos.x},${pos.y}`}
                      />
                    </motion.circle>
                  );
                })}
                <defs>
                  <linearGradient
                    id="lineGradient"
                    x1="0%"
                    y1="0%"
                    x2="100%"
                    y2="100%"
                  >
                    <stop offset="0%" stopColor="#FF6D1F" stopOpacity={0.6} />
                    <stop
                      offset="100%"
                      stopColor="#FF6D1F"
                      stopOpacity={0.15}
                    />
                  </linearGradient>
                </defs>
              </svg>

              {/* Center: Antwork Logo */}
              <motion.div
                initial={{ scale: 0 }}
                whileInView={{ scale: 1 }}
                viewport={{ once: true }}
                transition={{
                  delay: 0.3,
                  type: "spring",
                  stiffness: 200,
                }}
                className="absolute z-10 w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-palette-orange flex items-center justify-center shadow-lg shadow-palette-orange/30"
              >
                <Image
                  src="/logo.svg"
                  alt="Antwork"
                  width={40}
                  height={40}
                  className="brightness-0 invert w-8 h-8 md:w-10 md:h-10"
                />
                {/* Pulse ring */}
                <motion.div
                  className="absolute inset-0 rounded-2xl border-2 border-palette-orange"
                  animate={{
                    scale: [1, 1.3, 1],
                    opacity: [0.5, 0, 0.5],
                  }}
                  transition={{
                    duration: 2,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }}
                />
              </motion.div>

              {/* Platform Icons */}
              {platforms.map((platform, index) => {
                const pos = getIconPosition(index, platforms.length);
                // Convert from SVG viewBox coords (-200..200) to percentage (0..100)
                const left = `calc(50% + ${(pos.x / 200) * 50}% - 20px)`;
                const top = `calc(50% + ${(pos.y / 200) * 50}% - 20px)`;

                return (
                  <motion.div
                    key={index}
                    initial={{ scale: 0, opacity: 0 }}
                    whileInView={{ scale: 1, opacity: 1 }}
                    viewport={{ once: true }}
                    transition={{
                      delay: 0.5 + index * 0.1,
                      type: "spring",
                      stiffness: 200,
                    }}
                    whileHover={{ scale: 1.2 }}
                    className="absolute z-10 w-10 h-10 md:w-11 md:h-11 rounded-xl bg-[#1a1a1a] border border-palette-cream/15 flex items-center justify-center hover:border-palette-orange/40 transition-colors duration-200 p-2"
                    style={{ left, top }}
                  >
                    <Image
                      src={platform.logo}
                      alt={platform.name}
                      width={28}
                      height={28}
                      className={`object-contain w-full h-full ${platform.isWebp ? "" : "brightness-0 invert opacity-80"}`}
                      style={
                        platform.isWebp
                          ? { filter: "invert(1) opacity(0.8)" }
                          : {}
                      }
                      unoptimized={platform.isWebp}
                    />
                  </motion.div>
                );
              })}
            </div>
          </motion.div>
        </div>
      </Container>
    </section>
  );
}
