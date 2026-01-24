"use client";

import { motion } from "framer-motion";
import Image from "next/image";
import { useState } from "react";
import { Monitor, Smartphone, Calendar, Sparkles } from "lucide-react";

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function FloatingProductShowcase() {
  const [hoveredCard, setHoveredCard] = useState<number | null>(null);

  const features = [
    {
      icon: Monitor,
      title: "Unified Dashboard",
      description: "Manage all platforms from one place",
      color: "#FF6D1F",
      gradient: "from-palette-orange/20 to-transparent",
    },
    {
      icon: Sparkles,
      title: "AI Content Generation",
      description: "Brand-aware content in seconds",
      color: "#D4AF37",
      gradient: "from-[#D4AF37]/20 to-transparent",
    },
    {
      icon: Calendar,
      title: "Smart Scheduling",
      description: "Optimal timing for each platform",
      color: "#2563EB",
      gradient: "from-blue-500/20 to-transparent",
    },
    {
      icon: Smartphone,
      title: "Multi-Platform Publishing",
      description: "8+ platforms, one click",
      color: "#FF6D1F",
      gradient: "from-palette-orange/20 to-transparent",
    },
  ];

  return (
    <section className="py-24 md:py-32 bg-gradient-to-b from-[#1a1a1a] to-palette-dark relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-20 right-10 w-96 h-96 bg-palette-orange/10 rounded-full blur-3xl animate-pulse" />
        <div className="absolute bottom-20 left-10 w-72 h-72 bg-palette-blue/10 rounded-full blur-3xl animate-pulse delay-1000" />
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
            Built to Actually{" "}
            <span className="text-palette-orange">Work</span>
          </motion.h2>
        </div>

        {/* Floating Dashboard Preview */}
        <div className="max-w-6xl mx-auto mb-20">
          <motion.div
            initial={{ opacity: 0, y: 50 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.8, type: "spring" }}
            className="relative"
          >
            {/* Main dashboard image container */}
            <div className="relative rounded-2xl overflow-hidden shadow-2xl border-4 border-palette-cream/10 bg-palette-dark-lighter">
              <motion.div
                className="relative aspect-video w-full"
                whileHover={{ scale: 1.02 }}
                transition={{ duration: 0.3 }}
              >
                <Image
                  src="/dashboard.png"
                  alt="Antwork Dashboard"
                  fill
                  className="object-cover"
                  priority
                  sizes="(max-width: 768px) 100vw, (max-width: 1200px) 80vw, 1200px"
                />
                
                {/* Overlay gradient for depth */}
                <div className="absolute inset-0 bg-gradient-to-t from-palette-dark/50 to-transparent pointer-events-none" />
              </motion.div>

              {/* Animated glow effect */}
              <motion.div
                className="absolute inset-0 rounded-2xl"
                animate={{
                  boxShadow: [
                    "0 0 20px rgba(255, 109, 31, 0.2)",
                    "0 0 60px rgba(255, 109, 31, 0.4)",
                    "0 0 20px rgba(255, 109, 31, 0.2)",
                  ],
                }}
                transition={{ duration: 3, repeat: Infinity }}
              />
            </div>

            {/* Floating feature cards around the dashboard */}
            {features.map((feature, index) => {
              const positions = [
                { top: "10%", left: "-8%", rotate: -5 }, // Top left
                { top: "10%", right: "-8%", rotate: 5 }, // Top right
                { bottom: "15%", left: "-8%", rotate: 5 }, // Bottom left
                { bottom: "15%", right: "-8%", rotate: -5 }, // Bottom right
              ];

              const position = positions[index];

              return (
                <motion.div
                  key={index}
                  className="hidden lg:block absolute"
                  style={{
                    ...position,
                  }}
                  initial={{ opacity: 0, scale: 0, rotate: 0 }}
                  whileInView={{ 
                    opacity: 1, 
                    scale: 1, 
                    rotate: position.rotate 
                  }}
                  viewport={{ once: true }}
                  transition={{ 
                    duration: 0.6, 
                    delay: 0.2 + index * 0.1,
                    type: "spring",
                    stiffness: 100
                  }}
                  whileHover={{ 
                    scale: 1.1, 
                    rotate: 0,
                    zIndex: 50
                  }}
                  onHoverStart={() => setHoveredCard(index)}
                  onHoverEnd={() => setHoveredCard(null)}
                >
                  <div className="relative">
                    <motion.div
                      className={`bg-palette-dark-lighter border border-palette-cream/20 rounded-2xl p-6 w-64 shadow-xl backdrop-blur-sm relative overflow-hidden`}
                      animate={hoveredCard === index ? {
                        boxShadow: `0 0 30px ${feature.color}40`
                      } : {}}
                    >
                      {/* Animated background gradient */}
                      <motion.div
                        className={`absolute inset-0 bg-gradient-to-br ${feature.gradient} opacity-0`}
                        animate={hoveredCard === index ? { opacity: 1 } : { opacity: 0 }}
                        transition={{ duration: 0.3 }}
                      />

                      <div className="relative z-10">
                        <motion.div
                          className="w-12 h-12 rounded-xl bg-[#1a1a1a] flex items-center justify-center mb-4"
                          animate={hoveredCard === index ? {
                            backgroundColor: feature.color,
                            scale: 1.1
                          } : {
                            backgroundColor: "#1a1a1a",
                            scale: 1
                          }}
                          transition={{ duration: 0.3 }}
                        >
                          <feature.icon 
                            className="w-6 h-6 transition-colors duration-300" 
                            style={{ 
                              color: hoveredCard === index ? "white" : feature.color 
                            }}
                          />
                        </motion.div>

                        <h3 className="text-lg font-bold text-palette-cream mb-2">
                          {feature.title}
                        </h3>
                        <p className="text-sm text-palette-cream/70">
                          {feature.description}
                        </p>
                      </div>

                      {/* Shimmer effect on hover */}
                      {hoveredCard === index && (
                        <motion.div
                          className="absolute inset-0 bg-gradient-to-r from-transparent via-white/10 to-transparent"
                          initial={{ x: "-100%" }}
                          animate={{ x: "100%" }}
                          transition={{ duration: 0.8, repeat: Infinity }}
                        />
                      )}
                    </motion.div>

                    {/* Floating connection line */}
                    <motion.div
                      className="absolute w-px h-8 bg-gradient-to-b from-palette-cream/30 to-transparent"
                      style={{
                        top: index < 2 ? "100%" : "auto",
                        bottom: index >= 2 ? "100%" : "auto",
                        left: "50%",
                        transform: "translateX(-50%)",
                      }}
                      initial={{ scaleY: 0 }}
                      whileInView={{ scaleY: 1 }}
                      viewport={{ once: true }}
                      transition={{ delay: 0.4 + index * 0.1 }}
                    />
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        </div>

        {/* Feature Grid for Mobile */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:hidden max-w-4xl mx-auto">
          {features.map((feature, index) => (
            <motion.div
              key={index}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: index * 0.1 }}
              className="bg-palette-dark-lighter border border-palette-cream/10 rounded-2xl p-6"
            >
              <div className="w-12 h-12 rounded-xl flex items-center justify-center mb-4"
                style={{ backgroundColor: `${feature.color}20` }}
              >
                <feature.icon className="w-6 h-6" style={{ color: feature.color }} />
              </div>
              <h3 className="text-lg font-bold text-palette-cream mb-2">
                {feature.title}
              </h3>
              <p className="text-sm text-palette-cream/70">
                {feature.description}
              </p>
            </motion.div>
          ))}
        </div>
      </Container>
    </section>
  );
}
