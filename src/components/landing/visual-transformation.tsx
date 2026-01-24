"use client";

import { motion } from "framer-motion";
import { ArrowRight, Clock, Zap, Users, Calendar, Brain, Target, CheckCircle2, XCircle } from "lucide-react";

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function VisualTransformation() {
  const beforeTasks = [
    { icon: Users, label: "Manual brand research", time: "2-3 hours", status: "slow" },
    { icon: Brain, label: "Content ideation meetings", time: "1-2 hours", status: "slow" },
    { icon: Target, label: "Platform-specific writing", time: "30 min each", status: "slow" },
    { icon: Calendar, label: "Manual scheduling", time: "15-20 min", status: "slow" },
  ];

  const afterTasks = [
    { icon: Zap, label: "AI brand DNA extraction", time: "30 seconds", status: "fast" },
    { icon: Zap, label: "AI campaign generation", time: "2 minutes", status: "fast" },
    { icon: Zap, label: "Auto-adapted for 8+ platforms", time: "Instant", status: "fast" },
    { icon: Zap, label: "Smart bulk scheduling", time: "1 click", status: "fast" },
  ];

  return (
    <section className="py-24 md:py-32 bg-palette-dark relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-20 left-10 w-96 h-96 bg-red-500/5 rounded-full blur-3xl" />
        <div className="absolute bottom-20 right-10 w-96 h-96 bg-palette-orange/10 rounded-full blur-3xl" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-palette-blue/5 rounded-full blur-3xl" />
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
            Stop Wasting{" "}
            <span className="text-palette-orange">Hours</span>
          </motion.h2>

          <motion.p
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="text-lg md:text-xl text-palette-cream/70"
          >
            Here&apos;s what changes when you stop doing this manually
          </motion.p>
        </div>

        {/* Visual Comparison */}
        <div className="max-w-7xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12 items-center">
            {/* Before - Traditional Way */}
            <motion.div
              initial={{ opacity: 0, x: -50 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
              className="relative"
            >
              <div className="bg-palette-dark-lighter border border-red-500/20 rounded-3xl p-8 md:p-10 relative overflow-hidden">
                {/* Dull background */}
                <div className="absolute inset-0 bg-gradient-to-br from-red-500/5 to-transparent" />

                <div className="relative z-10">
                  <div className="flex items-center gap-3 mb-8">
                    <div className="w-12 h-12 rounded-full bg-red-500/10 flex items-center justify-center">
                      <XCircle className="w-6 h-6 text-red-500" />
                    </div>
                    <div>
                      <h3 className="text-2xl font-bold text-palette-cream">The Old Way</h3>
                      <p className="text-sm text-palette-cream/50">Painful & Slow</p>
                    </div>
                  </div>

                  {/* Timeline of tasks */}
                  <div className="space-y-4">
                    {beforeTasks.map((task, index) => (
                      <motion.div
                        key={index}
                        initial={{ opacity: 0, y: 20 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true }}
                        transition={{ delay: index * 0.1 }}
                        className="relative"
                      >
                        <div className="bg-[#1a1a1a] border border-red-500/10 rounded-xl p-4 flex items-start gap-4">
                          <div className="w-10 h-10 rounded-lg bg-red-500/10 flex items-center justify-center flex-shrink-0 mt-1">
                            <task.icon className="w-5 h-5 text-red-400" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-palette-cream font-medium mb-1">{task.label}</p>
                            <div className="flex items-center gap-2 text-xs text-red-400">
                              <Clock className="w-3 h-3" />
                              <span>{task.time}</span>
                            </div>
                          </div>
                        </div>

                        {/* Connecting line */}
                        {index < beforeTasks.length - 1 && (
                          <div className="absolute left-[2.5rem] top-full w-px h-4 bg-red-500/20" />
                        )}
                      </motion.div>
                    ))}
                  </div>

                  {/* Total time */}
                  <motion.div
                    initial={{ opacity: 0 }}
                    whileInView={{ opacity: 1 }}
                    viewport={{ once: true }}
                    transition={{ delay: 0.5 }}
                    className="mt-8 pt-6 border-t border-palette-cream/10"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-palette-cream/70">Total Time:</span>
                      <span className="text-2xl font-bold text-red-400">~5-7 hours</span>
                    </div>
                  </motion.div>
                </div>
              </div>
            </motion.div>

            {/* Arrow indicator */}
            <motion.div
              initial={{ opacity: 0, scale: 0 }}
              whileInView={{ opacity: 1, scale: 1 }}
              viewport={{ once: true }}
              transition={{ delay: 0.3, type: "spring" }}
              className="hidden lg:flex absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20"
            >
              <div className="bg-palette-orange w-16 h-16 rounded-full flex items-center justify-center shadow-2xl">
                <motion.div
                  animate={{ x: [0, 5, 0] }}
                  transition={{ duration: 1.5, repeat: Infinity }}
                >
                  <ArrowRight className="w-8 h-8 text-white" />
                </motion.div>
              </div>
            </motion.div>

            {/* Mobile arrow */}
            <motion.div
              initial={{ opacity: 0, scale: 0 }}
              whileInView={{ opacity: 1, scale: 1 }}
              viewport={{ once: true }}
              transition={{ delay: 0.3, type: "spring" }}
              className="flex lg:hidden justify-center -my-4"
            >
              <div className="bg-palette-orange w-12 h-12 rounded-full flex items-center justify-center shadow-2xl">
                <motion.div
                  animate={{ y: [0, 5, 0] }}
                  transition={{ duration: 1.5, repeat: Infinity }}
                  className="rotate-90"
                >
                  <ArrowRight className="w-6 h-6 text-white" />
                </motion.div>
              </div>
            </motion.div>

            {/* After - Antwork Way */}
            <motion.div
              initial={{ opacity: 0, x: 50 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
              className="relative"
            >
              <div className="bg-palette-dark-lighter border border-palette-orange/30 rounded-3xl p-8 md:p-10 relative overflow-hidden">
                {/* Vibrant background */}
                <motion.div 
                  className="absolute inset-0 bg-gradient-to-br from-palette-orange/10 to-transparent"
                  animate={{ 
                    opacity: [0.3, 0.5, 0.3],
                  }}
                  transition={{ duration: 3, repeat: Infinity }}
                />

                <div className="relative z-10">
                  <div className="flex items-center gap-3 mb-8">
                    <motion.div 
                      className="w-12 h-12 rounded-full bg-palette-orange/20 flex items-center justify-center"
                      animate={{ 
                        boxShadow: [
                          "0 0 0px rgba(255, 109, 31, 0.5)",
                          "0 0 20px rgba(255, 109, 31, 0.5)",
                          "0 0 0px rgba(255, 109, 31, 0.5)",
                        ]
                      }}
                      transition={{ duration: 2, repeat: Infinity }}
                    >
                      <CheckCircle2 className="w-6 h-6 text-palette-orange" />
                    </motion.div>
                    <div>
                      <h3 className="text-2xl font-bold text-palette-cream">With This</h3>
                      <p className="text-sm text-palette-orange">Fast & Actually Good</p>
                    </div>
                  </div>

                  {/* Timeline of tasks */}
                  <div className="space-y-4">
                    {afterTasks.map((task, index) => (
                      <motion.div
                        key={index}
                        initial={{ opacity: 0, y: 20 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true }}
                        transition={{ delay: index * 0.1 }}
                        className="relative"
                      >
                        <div className="bg-[#1a1a1a] border border-palette-orange/20 rounded-xl p-4 flex items-start gap-4 relative overflow-hidden">
                          {/* Shimmer effect */}
                          <motion.div
                            className="absolute inset-0 bg-gradient-to-r from-transparent via-palette-orange/10 to-transparent"
                            animate={{ x: ["-100%", "100%"] }}
                            transition={{ 
                              duration: 2,
                              delay: index * 0.5,
                              repeat: Infinity,
                              repeatDelay: 3
                            }}
                          />

                          <motion.div 
                            className="w-10 h-10 rounded-lg bg-palette-orange/20 flex items-center justify-center flex-shrink-0 mt-1 relative z-10"
                            animate={{ 
                              scale: [1, 1.1, 1],
                            }}
                            transition={{ 
                              duration: 1,
                              delay: index * 0.2,
                              repeat: Infinity,
                              repeatDelay: 2
                            }}
                          >
                            <task.icon className="w-5 h-5 text-palette-orange" />
                          </motion.div>
                          <div className="flex-1 min-w-0 relative z-10">
                            <p className="text-palette-cream font-medium mb-1">{task.label}</p>
                            <div className="flex items-center gap-2 text-xs text-palette-orange">
                              <Zap className="w-3 h-3" />
                              <span>{task.time}</span>
                            </div>
                          </div>
                        </div>

                        {/* Connecting line */}
                        {index < afterTasks.length - 1 && (
                          <motion.div 
                            className="absolute left-[2.5rem] top-full w-px h-4 bg-palette-orange/30"
                            animate={{ opacity: [0.3, 1, 0.3] }}
                            transition={{ duration: 1.5, repeat: Infinity }}
                          />
                        )}
                      </motion.div>
                    ))}
                  </div>

                  {/* Total time */}
                  <motion.div
                    initial={{ opacity: 0 }}
                    whileInView={{ opacity: 1 }}
                    viewport={{ once: true }}
                    transition={{ delay: 0.5 }}
                    className="mt-8 pt-6 border-t border-palette-cream/10"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-palette-cream/70">Total Time:</span>
                      <motion.span 
                        className="text-2xl font-bold text-palette-orange"
                        animate={{ 
                          scale: [1, 1.1, 1],
                        }}
                        transition={{ duration: 2, repeat: Infinity }}
                      >
                        ~3 minutes
                      </motion.span>
                    </div>
                    <motion.p 
                      className="text-right text-sm text-palette-orange/70 mt-2"
                      initial={{ opacity: 0 }}
                      whileInView={{ opacity: 1 }}
                      viewport={{ once: true }}
                      transition={{ delay: 0.7 }}
                    >
                      95% time savings
                    </motion.p>
                  </motion.div>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </Container>
    </section>
  );
}
