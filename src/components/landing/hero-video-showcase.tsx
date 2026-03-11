"use client";

import React from "react";
import Image from "next/image";
import { motion } from "framer-motion";
import { Heart, ThumbsUp, MessageCircle, Bookmark } from "lucide-react";
import { getConfig } from "@/lib/config";

const bucket = getConfig().firebase.storageBucket;
const composerUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/landing%2Fcomposer.mp4?alt=media`;

const floatingIcons = [
  { type: "logo" as const, src: "/instagram-logo.svg", size: "w-12 h-12 md:w-16 md:h-16", position: "-left-8 md:-left-14 top-6 md:top-10", delay: 0.6, rotate: -10, float: { y: [-3, 3], duration: 4 } },
  { type: "logo" as const, src: "/tiktok-logo.svg", size: "w-9 h-9 md:w-12 md:h-12", position: "-left-5 md:-left-10 bottom-20 md:bottom-28", delay: 0.9, rotate: 6, float: { y: [-4, 4], duration: 3.5 } },
  { type: "logo" as const, src: "/youtube-logo.svg", size: "w-10 h-10 md:w-14 md:h-14", position: "-right-6 md:-right-12 top-2 md:top-6", delay: 0.5, rotate: 8, float: { y: [-3, 5], duration: 4.2 } },
  { type: "logo" as const, src: "/linkedin-logo.svg", size: "w-8 h-8 md:w-11 md:h-11", position: "-right-4 md:-right-8 bottom-24 md:bottom-36", delay: 1.0, rotate: -6, float: { y: [-5, 3], duration: 3.8 } },
  { type: "logo" as const, src: "/x-logo.svg", size: "w-7 h-7 md:w-10 md:h-10", position: "-left-2 md:-left-4 top-1/2 -mt-16", delay: 1.2, rotate: 12, float: { y: [-2, 4], duration: 5 } },
  { type: "reaction" as const, icon: "heart" as const, color: "text-red-500", size: "w-10 h-10 md:w-13 md:h-13", position: "-right-8 md:-right-14 top-[30%]", delay: 0.7, float: { y: [-4, 4], duration: 3.2 } },
  { type: "reaction" as const, icon: "thumbsup" as const, color: "text-blue-500", size: "w-9 h-9 md:w-12 md:h-12", position: "-right-5 md:-right-10 top-[55%]", delay: 0.85, float: { y: [-3, 5], duration: 3.6 } },
  { type: "reaction" as const, icon: "comment" as const, color: "text-emerald-400", size: "w-8 h-8 md:w-11 md:h-11", position: "-left-6 md:-left-12 top-[38%]", delay: 1.05, float: { y: [-5, 3], duration: 4.4 } },
  { type: "reaction" as const, icon: "bookmark" as const, color: "text-amber-400", size: "w-7 h-7 md:w-10 md:h-10", position: "-right-3 md:-right-6 bottom-12 md:bottom-16", delay: 1.15, float: { y: [-3, 4], duration: 3.9 } },
];

const reactionIconMap = {
  heart: Heart,
  thumbsup: ThumbsUp,
  comment: MessageCircle,
  bookmark: Bookmark,
};

export default function HeroVideoShowcase() {
  return (
    <div className="relative pt-6 md:pt-10 pb-32 md:pb-48 overflow-visible">
      <div className="container mx-auto px-4">
        <div className="max-w-5xl mx-auto" style={{ perspective: "1200px" }}>
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.8, delay: 0.1, ease: [0.25, 0.46, 0.45, 0.94] }}
          >
            <div className="relative">
              {/* Floating decorations - desktop only */}
              <div className="hidden lg:block">
                {floatingIcons.map((item, i) => (
                  <motion.div
                    key={i}
                    initial={{ opacity: 0, scale: 0, y: 20 }}
                    whileInView={{ opacity: 1, scale: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.5, delay: item.delay, type: "spring", stiffness: 180, damping: 14 }}
                    className={`absolute ${item.position} z-20`}
                  >
                    <motion.div
                      animate={{
                        y: [item.float.y[0], item.float.y[1], item.float.y[0]],
                        rotate: [0, i % 2 === 0 ? 3 : -3, 0],
                      }}
                      transition={{ duration: item.float.duration, repeat: Infinity, ease: "easeInOut" }}
                    >
                      {item.type === "logo" ? (
                        <div className="rounded-2xl bg-white/[0.06] backdrop-blur-md p-2.5 shadow-lg shadow-black/30 border border-white/[0.08]">
                          <Image
                            src={item.src!}
                            alt=""
                            width={64}
                            height={64}
                            className={`${item.size} object-contain brightness-0 invert opacity-80`}
                            style={{ transform: `rotate(${item.rotate}deg)` }}
                            loading="lazy"
                          />
                        </div>
                      ) : (
                        <div className={`${item.size} rounded-full bg-white/90 shadow-lg shadow-black/20 flex items-center justify-center`}>
                          {(() => {
                            const Icon = reactionIconMap[item.icon!];
                            return <Icon className={`w-1/2 h-1/2 ${item.color} fill-current`} />;
                          })()}
                        </div>
                      )}
                    </motion.div>
                  </motion.div>
                ))}
              </div>

              {/* Browser frame with subtle tilt */}
              <motion.div
                animate={{
                  rotateY: [0, 1, 0, -1, 0],
                  rotateX: [0, 0.5, 0, -0.5, 0],
                }}
                transition={{
                  duration: 14,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
                style={{ transformStyle: "preserve-3d" }}
                className="relative z-10"
              >
                <div className="rounded-2xl overflow-hidden border border-white/[0.08] bg-[#161616] shadow-2xl shadow-black/60">
                  {/* Browser chrome bar */}
                  <div className="flex items-center px-4 py-3 bg-[#1c1c1c] border-b border-white/[0.06]">
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full bg-[#ff5f57]" />
                      <div className="w-3 h-3 rounded-full bg-[#febc2e]" />
                      <div className="w-3 h-3 rounded-full bg-[#28c840]" />
                    </div>
                  </div>

                  {/* Video */}
                  <video
                    className="w-full block"
                    autoPlay
                    loop
                    muted
                    playsInline
                  >
                    <source src={composerUrl} type="video/mp4" />
                  </video>
                </div>
              </motion.div>
            </div>
          </motion.div>
        </div>
      </div>

      {/* Bottom fade */}
      <div className="absolute bottom-0 left-0 right-0 h-40 bg-gradient-to-t from-palette-dark to-transparent z-30 pointer-events-none" />
    </div>
  );
}
