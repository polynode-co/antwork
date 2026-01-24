"use client";

import React from 'react';
import { motion } from 'framer-motion';
import Image from 'next/image';
import { MessageSquare, Sparkles, CheckCircle } from 'lucide-react';

export function AIContentDemo() {
  return (
    <div className="bg-palette-dark rounded-2xl border border-palette-cream/10 p-8 md:p-12">
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Demo Header */}
        <div className="text-center space-y-4">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-palette-orange/10 border border-palette-orange/20">
            <Sparkles className="w-4 h-4 text-palette-orange" />
            <span className="text-sm font-semibold text-palette-cream">Live Demo</span>
          </div>
          <p className="text-palette-cream/70">
            See how AI generates platform-optimized content with your Brand DNA
          </p>
        </div>

        {/* Prompt Input */}
        <div className="bg-[#1a1a1a] rounded-xl p-6 border border-palette-cream/5">
          <div className="flex items-start gap-3">
            <MessageSquare className="w-5 h-5 text-palette-orange flex-shrink-0 mt-1" />
            <div className="flex-1">
              <p className="text-sm font-medium text-palette-cream/50 mb-2">Your Prompt</p>
              <p className="text-palette-cream">
                &ldquo;Write a LinkedIn post about how AI is transforming social media management for modern teams&rdquo;
              </p>
            </div>
          </div>
        </div>

        {/* Platform Tabs Visual */}
        <div className="flex flex-wrap gap-2 justify-center">
          {['LinkedIn', 'X', 'Instagram', 'Facebook'].map((platform, index) => (
            <motion.div
              key={platform}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.1 }}
              className={`px-4 py-2 rounded-lg border ${
                platform === 'LinkedIn'
                  ? 'bg-palette-orange/10 border-palette-orange text-palette-orange'
                  : 'bg-[#1a1a1a] border-palette-cream/10 text-palette-cream/50'
              } font-medium text-sm`}
            >
              {platform}
            </motion.div>
          ))}
        </div>

        {/* Generated Content Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* LinkedIn Version */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.3 }}
            className="bg-[#1a1a1a] rounded-xl p-6 border border-palette-orange/20"
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="w-8 h-8 rounded bg-[#0077B5] flex items-center justify-center">
                <Image src="/linkedin-logo.svg" alt="LinkedIn" width={16} height={16} className="brightness-0 invert" />
              </div>
              <span className="font-semibold text-palette-cream">LinkedIn</span>
              <CheckCircle className="w-4 h-4 text-green-500 ml-auto" />
            </div>
            <p className="text-palette-cream/80 text-sm leading-relaxed mb-4">
              AI is revolutionizing how teams manage social media. Here&apos;s what we&apos;re seeing:
              
              • 70% faster content creation
              • Perfect brand consistency
              • Data-backed insights
              
              The future of social media management is here. 🚀
            </p>
            <div className="flex items-center gap-2 text-xs text-palette-cream/40">
              <span>327 characters</span>
            </div>
          </motion.div>

          {/* X Version */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.4 }}
            className="bg-[#1a1a1a] rounded-xl p-6 border border-palette-cream/10"
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="w-8 h-8 rounded bg-black flex items-center justify-center">
                <Image src="/x-logo.svg" alt="X" width={16} height={16} className="brightness-0 invert" />
              </div>
              <span className="font-semibold text-palette-cream">X (Twitter)</span>
              <CheckCircle className="w-4 h-4 text-green-500 ml-auto" />
            </div>
            <p className="text-palette-cream/80 text-sm leading-relaxed mb-4">
              AI-powered social media management is here 🤖
              
              Teams are creating content 70% faster while maintaining perfect brand consistency across all platforms.
              
              The future is automated yet authentic.
            </p>
            <div className="flex items-center gap-2 text-xs text-palette-cream/40">
              <span>With hashtags</span>
              <span>•</span>
              <span>241 characters</span>
            </div>
          </motion.div>
        </div>

        {/* Features callout */}
        <div className="flex flex-wrap gap-4 justify-center pt-4">
          <div className="flex items-center gap-2 text-sm text-palette-cream/60">
            <CheckCircle className="w-4 h-4 text-green-500" />
            <span>Platform optimized</span>
          </div>
          <div className="flex items-center gap-2 text-sm text-palette-cream/60">
            <CheckCircle className="w-4 h-4 text-green-500" />
            <span>Brand voice matched</span>
          </div>
          <div className="flex items-center gap-2 text-sm text-palette-cream/60">
            <CheckCircle className="w-4 h-4 text-green-500" />
            <span>Context-aware content</span>
          </div>
        </div>
      </div>
    </div>
  );
}
