"use client";

import { motion, useInView, useMotionValue, useSpring } from "framer-motion";
import { useEffect, useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { TrendingUp, Clock, Zap, Users } from "lucide-react";

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

interface AnimatedNumberProps {
  value: number;
  suffix?: string;
  prefix?: string;
  decimals?: number;
}

function AnimatedNumber({ value, suffix = "", prefix = "", decimals = 0 }: AnimatedNumberProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const motionValue = useMotionValue(0);
  const springValue = useSpring(motionValue, {
    damping: 60,
    stiffness: 100,
  });
  const isInView = useInView(ref, { once: true, margin: "-100px" });

  useEffect(() => {
    if (isInView) {
      motionValue.set(value);
    }
  }, [motionValue, isInView, value]);

  useEffect(() => {
    springValue.on("change", (latest) => {
      if (ref.current) {
        ref.current.textContent = `${prefix}${Intl.NumberFormat("en-US", {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        }).format(latest)}${suffix}`;
      }
    });
  }, [springValue, decimals, prefix, suffix]);

  return <span ref={ref} />;
}

export default function AnimatedStats() {
  const stats = [
    {
      icon: TrendingUp,
      value: 95,
      suffix: "%",
      label: "Time Saved",
      description: "Compared to manual workflow",
      color: "#ff6d1f",
      gradient: "from-palette-orange/20 to-transparent",
    },
    {
      icon: Clock,
      value: 3,
      label: "Minutes",
      description: "To create a full campaign",
      color: "#D4AF37",
      gradient: "from-[#D4AF37]/20 to-transparent",
    },
    {
      icon: Zap,
      value: 30,
      label: "Posts per Day",
      description: "Across all platforms",
      color: "#2563EB",
      gradient: "from-blue-500/20 to-transparent",
    },
    {
      icon: Users,
      value: 8,
      suffix: "+",
      label: "Platforms",
      description: "All from one dashboard",
      color: "#ff6d1f",
      gradient: "from-palette-orange/20 to-transparent",
    },
  ];

  return (
    <section className="py-16 md:py-20 bg-palette-dark relative overflow-hidden">
      {/* Animated background */}
      <div className="absolute inset-0 pointer-events-none">
        <motion.div
          className="absolute top-1/2 left-1/4 w-96 h-96 bg-palette-orange/10 rounded-full blur-3xl"
          animate={{
            scale: [1, 1.2, 1],
            opacity: [0.3, 0.5, 0.3],
          }}
          transition={{
            duration: 8,
            repeat: Infinity,
            ease: "easeInOut",
          }}
        />
        <motion.div
          className="absolute top-1/2 right-1/4 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl"
          animate={{
            scale: [1.2, 1, 1.2],
            opacity: [0.3, 0.5, 0.3],
          }}
          transition={{
            duration: 8,
            repeat: Infinity,
            ease: "easeInOut",
            delay: 1,
          }}
        />
      </div>

      <Container className="relative z-10">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="text-center mb-12"
          >
            <Badge className="bg-palette-orange/10 text-palette-orange px-5 py-2.5 rounded-full text-sm font-semibold border border-palette-orange/20 mb-4">
              The Real Numbers
            </Badge>
            <h2 className="text-3xl md:text-4xl font-black text-palette-cream">
              What You Actually Get
            </h2>
          </motion.div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 max-w-6xl mx-auto">
          {stats.map((stat, index) => (
            <motion.div
              key={index}
              initial={{ opacity: 0, y: 50 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{
                duration: 0.6,
                delay: index * 0.1,
                type: "spring",
                stiffness: 100,
              }}
              whileHover={{ y: -10, scale: 1.02 }}
              className="relative group"
            >
              <div className="bg-palette-dark-lighter border border-palette-cream/10 rounded-2xl p-6 h-full relative overflow-hidden">
                {/* Animated gradient background */}
                <motion.div
                  className={`absolute inset-0 bg-gradient-to-br ${stat.gradient} opacity-0 group-hover:opacity-100 transition-opacity duration-500`}
                />

                {/* Rotating background effect */}
                <motion.div
                  className="absolute -inset-20 opacity-20"
                  style={{
                    background: `conic-gradient(from 0deg at 50% 50%, transparent 0deg, ${stat.color} 60deg, transparent 120deg)`,
                  }}
                  animate={{
                    rotate: 360,
                  }}
                  transition={{
                    duration: 8,
                    repeat: Infinity,
                    ease: "linear",
                  }}
                />

                <div className="relative z-10">
                  {/* Icon with pulse effect */}
                  <motion.div
                    className="w-14 h-14 rounded-xl flex items-center justify-center mb-4 relative"
                    style={{ backgroundColor: `${stat.color}20` }}
                    animate={{
                      boxShadow: [
                        `0 0 0 0 ${stat.color}40`,
                        `0 0 0 10px ${stat.color}00`,
                      ],
                    }}
                    transition={{
                      duration: 2,
                      repeat: Infinity,
                      delay: index * 0.3,
                    }}
                  >
                    <stat.icon
                      className="w-7 h-7"
                      style={{ color: stat.color }}
                    />
                  </motion.div>

                  {/* Animated number */}
                  <div className="mb-2">
                    <motion.div
                      className="text-5xl font-black text-palette-cream"
                      initial={{ scale: 0 }}
                      whileInView={{ scale: 1 }}
                      viewport={{ once: true }}
                      transition={{
                        type: "spring",
                        stiffness: 200,
                        delay: index * 0.1 + 0.2,
                      }}
                    >
                      <AnimatedNumber
                        value={stat.value}
                        suffix={stat.suffix}
                      />
                    </motion.div>
                  </div>

                  {/* Label */}
                  <motion.div
                    initial={{ opacity: 0 }}
                    whileInView={{ opacity: 1 }}
                    viewport={{ once: true }}
                    transition={{ delay: index * 0.1 + 0.4 }}
                  >
                    <h3
                      className="text-lg font-bold mb-1"
                      style={{ color: stat.color }}
                    >
                      {stat.label}
                    </h3>
                    <p className="text-sm text-palette-cream/60">
                      {stat.description}
                    </p>
                  </motion.div>
                </div>

                {/* Bottom accent bar */}
                <motion.div
                  className="absolute bottom-0 left-0 right-0 h-1"
                  style={{ backgroundColor: stat.color }}
                  initial={{ scaleX: 0 }}
                  whileInView={{ scaleX: 1 }}
                  viewport={{ once: true }}
                  transition={{ delay: index * 0.1 + 0.3, duration: 0.8 }}
                />

                {/* Shimmer effect on hover */}
                <motion.div
                  className="absolute inset-0 bg-gradient-to-r from-transparent via-white/5 to-transparent"
                  initial={{ x: "-100%" }}
                  whileHover={{ x: "100%" }}
                  transition={{ duration: 0.6 }}
                />
              </div>
            </motion.div>
          ))}
        </div>

        {/* Visual separator */}
        <motion.div
          className="mt-12 flex items-center justify-center gap-2"
          initial={{ opacity: 0, scale: 0 }}
          whileInView={{ opacity: 1, scale: 1 }}
          viewport={{ once: true }}
          transition={{ delay: 0.5 }}
        >
          {[...Array(3)].map((_, i) => (
            <motion.div
              key={i}
              className="w-2 h-2 rounded-full bg-palette-orange"
              animate={{
                scale: [1, 1.5, 1],
                opacity: [0.3, 1, 0.3],
              }}
              transition={{
                duration: 2,
                repeat: Infinity,
                delay: i * 0.2,
              }}
            />
          ))}
        </motion.div>
      </Container>
    </section>
  );
}
