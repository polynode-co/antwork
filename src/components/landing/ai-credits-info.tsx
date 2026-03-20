"use client";

import React from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Sparkles, Zap, TrendingUp } from "lucide-react";
import { motion } from "framer-motion";

export function AICreditsInfo() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.5 }}
      className="max-w-5xl mx-auto mb-16"
    >
      <Card className="bg-gradient-to-br from-palette-orange/10 to-palette-blue/10 border-palette-orange/20 p-8 md:p-10">
        <div className="text-center mb-8">
          <Badge className="bg-palette-orange/20 text-palette-orange px-4 py-2 rounded-full text-sm font-semibold border border-palette-orange/30 mb-4">
            <Sparkles className="w-4 h-4 mr-2 inline" />
            Pricing Model
          </Badge>
          <h3 className="text-2xl md:text-3xl font-bold text-palette-cream mb-3">
            How AI Credits Work
          </h3>
          <p className="text-palette-cream/70 max-w-2xl mx-auto">
            1 credit = roughly 1 AI-generated post. You only pay for what you use.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-palette-dark-lighter rounded-xl p-6 border border-palette-cream/10">
            <div className="w-12 h-12 rounded-lg bg-palette-orange/20 flex items-center justify-center mb-4">
              <Sparkles className="w-6 h-6 text-palette-orange" />
            </div>
            <h4 className="text-lg font-bold text-palette-cream mb-2">Single Post</h4>
            <p className="text-sm text-palette-cream/70 mb-3">
              Generate one post with AI
            </p>
            <div className="text-2xl font-bold text-palette-orange">~1 credit</div>
          </div>

          <div className="bg-palette-dark-lighter rounded-xl p-6 border border-palette-cream/10">
            <div className="w-12 h-12 rounded-lg bg-palette-blue/20 flex items-center justify-center mb-4">
              <Zap className="w-6 h-6 text-palette-blue" />
            </div>
            <h4 className="text-lg font-bold text-palette-cream mb-2">Content Plan (30 posts)</h4>
            <p className="text-sm text-palette-cream/70 mb-3">
              Plan and generate 30 posts at once
            </p>
            <div className="text-2xl font-bold text-palette-blue">~30 credits</div>
          </div>

          <div className="bg-palette-dark-lighter rounded-xl p-6 border border-palette-cream/10">
            <div className="w-12 h-12 rounded-lg bg-palette-orange/20 flex items-center justify-center mb-4">
              <TrendingUp className="w-6 h-6 text-palette-orange" />
            </div>
            <h4 className="text-lg font-bold text-palette-cream mb-2">Buy More Credits</h4>
            <p className="text-sm text-palette-cream/70 mb-3">
              Add credits anytime
            </p>
            <div className="text-sm text-palette-cream/60">
              +1,000 for $15<br />
              +5,000 for $59
            </div>
          </div>
        </div>

        <div className="mt-6 pt-6 border-t border-palette-cream/10 text-center">
          <p className="text-sm text-palette-cream/60">
            Note: Credit usage depends on post complexity. Most posts use 1-2 credits.
          </p>
        </div>
      </Card>
    </motion.div>
  );
}
