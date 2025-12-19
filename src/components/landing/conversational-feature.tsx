"use client";

import React from 'react';
import { Card, CardContent } from "@/components/ui/card";
import { motion } from 'framer-motion';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function ConversationalFeature() {
  return (
    <section className="py-16 bg-[#222222]">
      <Container>
        <div className="text-center mb-12 max-w-3xl mx-auto">
          <h2 className="text-3xl md:text-4xl font-extrabold text-palette-cream mb-4">
            <span className="underline decoration-[#ff6d1f] decoration-4 underline-offset-8">Simply Have a Conversation</span>
          </h2>
          <p className="mt-4 text-lg text-palette-cream/80">
            Launchpad&apos;s intuitive platform is powered by Gemini 2.5 Pro, guiding you through each phase with natural conversation that adapts to your expertise and vision.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-center">
          {/* Conversation Mockup */}
          <Card className="shadow-xl border-[#ff6d1f]/20 overflow-hidden">
            <CardContent className="p-6">
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-full bg-palette-blue flex items-center justify-center flex-shrink-0">
                    <span className="text-white font-semibold">S</span>
                  </div>
                  <div className="bg-palette-cream/40 rounded-2xl rounded-tl-none p-4 max-w-[85%]">
                    <p className="text-palette-cream/90">Let&apos;s validate demand for your creator income dashboard. I&apos;ll research relevant subreddits to see if this is a real pain point.</p>
                  </div>
                </div>

                <div className="flex items-start gap-3 justify-end">
                  <div className="bg-[#ff6d1f]/10 rounded-2xl rounded-tr-none p-4 max-w-[85%]">
                    <p className="text-palette-cream/90">Great! I&apos;d like to know if creators are actively looking for solutions to track their income across platforms.</p>
                  </div>
                  <div className="h-10 w-10 rounded-full bg-palette-navy flex items-center justify-center flex-shrink-0">
                    <span className="text-white font-semibold">U</span>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-full bg-palette-blue flex items-center justify-center flex-shrink-0">
                    <span className="text-white font-semibold">S</span>
                  </div>
                  <div className="bg-palette-cream/40 rounded-2xl rounded-tl-none p-4 max-w-[85%]">
                    <p className="text-palette-cream/90">I&apos;ve completed an in-depth analysis of creator-focused subreddits. Here&apos;s what I found:</p>
                    <div className="bg-[#2a2a2a]/50 rounded p-3 mt-2 text-sm border border-palette-cream/10">
                      <p className="font-semibold text-palette-cream mb-1">Demand Validation Report: Creator Income Tracking</p>
                      <ul className="list-disc pl-5 space-y-1 text-palette-cream/80">
                        <li><span className="font-medium">r/YouTubers (358k members)</span>: 47 threads in the past 3 months discussing income tracking challenges</li>
                        <li><span className="font-medium">r/PatreonCreators (52k members)</span>: Multiple weekly posts about cross-platform income management</li>
                        <li><span className="font-medium">r/CreatorEconomy (78k members)</span>: &quot;Income tracking&quot; is the 3rd most common pain point mentioned</li>
                      </ul>
                      <p className="mt-2 text-xs text-palette-cream/70">Common phrases: &quot;tax nightmare,&quot; &quot;spend hours tracking,&quot; &quot;wish there was one dashboard&quot;</p>
                    </div>
                    <p className="mt-2 text-palette-cream/90">This data strongly suggests there&apos;s genuine demand. Would you like me to analyze pricing expectations based on these discussions?</p>
                  </div>
                </div>

                <div className="flex items-start gap-3 justify-end">
                  <div className="bg-[#ff6d1f]/10 rounded-2xl rounded-tr-none p-4 max-w-[85%]">
                    <p className="text-palette-cream/90">Yes, that would be really helpful! I want to make sure creators are willing to pay for this solution.</p>
                  </div>
                  <div className="h-10 w-10 rounded-full bg-palette-navy flex items-center justify-center flex-shrink-0">
                    <span className="text-white font-semibold">U</span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Feature highlights */}
          <div className="space-y-6">
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
              viewport={{ once: true }}
              className="flex gap-4 items-start"
            >
              <div className="h-12 w-12 rounded-lg bg-gradient-to-br from-palette-blue to-cyan-500 flex items-center justify-center flex-shrink-0 text-white text-xl shadow-md">
                🧠
              </div>
              <div>
                <h3 className="text-xl font-bold text-palette-cream mb-1">Powered by Gemini Pro</h3>
                <p className="text-palette-cream/70">
                  Launchpad leverages Google&apos;s most advanced AI to research real market demand, analyze niche communities like subreddits, and validate that people will pay for your solution before you build it.
                </p>
              </div>
            </motion.div>

            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.1 }}
              viewport={{ once: true }}
              className="flex gap-4 items-start"
            >
              <div className="h-12 w-12 rounded-lg bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center flex-shrink-0 text-white text-xl shadow-md">
                💬
              </div>
              <div>
                <h3 className="text-xl font-bold text-palette-cream mb-1">Natural Conversations</h3>
                <p className="text-palette-cream/70">
                  No complex interfaces to learn—simply chat with Launchpad as you would with a co-founder, sharing your ideas and getting expert guidance in return.
                </p>
              </div>
            </motion.div>

            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.2 }}
              viewport={{ once: true }}
              className="flex gap-4 items-start"
            >
              <div className="h-12 w-12 rounded-lg bg-gradient-to-br from-amber-500 to-orange-500 flex items-center justify-center flex-shrink-0 text-white text-xl shadow-md">
                🔄
              </div>
              <div>
                <h3 className="text-xl font-bold text-palette-cream mb-1">Progressive Refinement</h3>
                <p className="text-palette-cream/70">
                  Each conversation builds on previous discussions, helping you refine your product at every phase while maintaining a coherent vision throughout.
                </p>
              </div>
            </motion.div>

            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.3 }}
              viewport={{ once: true }}
              className="flex gap-4 items-start"
            >
              <div className="h-12 w-12 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-500 flex items-center justify-center flex-shrink-0 text-white text-xl shadow-md">
                📋
              </div>
              <div>
                <h3 className="text-xl font-bold text-palette-cream mb-1">Guided Expertise</h3>
                <p className="text-palette-cream/70">
                  Launchpad combines your domain knowledge with its market intelligence to guide you through decisions, helping avoid common pitfalls in the SaaS journey.
                </p>
              </div>
            </motion.div>
          </div>
        </div>
      </Container>
    </section>
  );
}
