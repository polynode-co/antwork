"use client";

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  FileText, 
  Sparkles, 
  Eye, 
  CheckCircle, 
  Calendar,
  Zap,
  ArrowRight,
  MessageSquare,
  Bot,
  User,
  Send
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTranslations } from 'next-intl';

interface WorkflowStep {
  number: 1 | 2 | 3 | 4;
  icon: React.ElementType;
  color: string;
}

export function CampaignWorkflowDemo() {
  const [activeStep, setActiveStep] = useState<1 | 2 | 3 | 4>(1);
  const [reviewTab, setReviewTab] = useState<'posts' | 'ai'>('posts');
  const t = useTranslations('features.campaigns.workflow');

  const steps: WorkflowStep[] = [
    { number: 1, icon: FileText, color: '#3b82f6' },
    { number: 2, icon: Sparkles, color: '#8b5cf6' },
    { number: 3, icon: Eye, color: '#f59e0b' },
    { number: 4, icon: CheckCircle, color: '#10b981' },
  ];

  const stepDetails = {
    1: {
      inputs: [
        'Campaign name: "Summer Product Launch"',
        'Duration: June 1-30',
        'Frequency: 3 times per week',
        'Target: Tech enthusiasts, 25-45'
      ],
      outputs: ['Campaign created', 'Ready for AI generation']
    },
    2: {
      inputs: [
        'Brand DNA: Tech startup voice',
        'Campaign theme: Product features',
        'Connected platforms: 5'
      ],
      outputs: ['12 posts generated', 'All drafts ready', '~2 minutes']
    },
    3: {
      inputs: [
        '12 draft posts to review',
        'Edit content, dates, times',
        'Preview on each platform'
      ],
      outputs: ['8 posts approved', '3 edited', '1 deleted']
    },
    4: {
      inputs: [
        '11 approved posts',
        'Schedule across 5 platforms',
        'Automated publishing'
      ],
      outputs: ['55 total scheduled posts', 'Cloud tasks created', 'Auto-publish enabled']
    }
  };

  const examplePosts = [
    {
      platform: 'LinkedIn',
      content: 'Excited to unveil our new AI-powered analytics dashboard! 🚀 Track engagement across all your platforms...',
      date: 'Jun 3, 9:00 AM'
    },
    {
      platform: 'X',
      content: 'New feature alert 🎉 Our AI dashboard is here to revolutionize how you track social media...',
      date: 'Jun 3, 2:00 PM'
    },
    {
      platform: 'Instagram',
      content: '✨ Say hello to smarter analytics. Our new AI-powered dashboard gives you insights that actually...',
      date: 'Jun 5, 11:00 AM'
    }
  ];

  return (
    <div className="bg-palette-dark rounded-2xl border border-palette-cream/10 p-6 md:p-10">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="text-center mb-12">
          <h3 className="text-2xl md:text-3xl font-bold text-palette-cream mb-3">
            {t('title')}
          </h3>
          <p className="text-palette-cream/70">
            {t('subtitle')}
          </p>
        </div>

        {/* Workflow Steps */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          {steps.map((step) => {
            const Icon = step.icon;
            const isActive = activeStep === step.number;
            const isCompleted = activeStep > step.number;

            return (
              <motion.button
                key={step.number}
                onClick={() => setActiveStep(step.number)}
                className={`relative p-4 md:p-6 rounded-xl border-2 transition-all text-left ${
                  isActive
                    ? 'bg-palette-orange/10 border-palette-orange shadow-lg'
                    : isCompleted
                    ? 'bg-green-500/10 border-green-500/30'
                    : 'bg-[#1a1a1a] border-palette-cream/10 hover:border-palette-cream/30'
                }`}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
              >
                <div className="flex items-start gap-2 md:gap-3 mb-3">
                  <div className={`w-8 h-8 md:w-10 md:h-10 rounded-full flex items-center justify-center flex-shrink-0 ${
                    isActive
                      ? 'bg-palette-orange'
                      : isCompleted
                      ? 'bg-green-500'
                      : 'bg-palette-cream/10'
                  }`}>
                    {isCompleted ? (
                      <CheckCircle className="w-4 h-4 md:w-5 md:h-5 text-white" />
                    ) : (
                      <span className="text-base md:text-lg font-bold text-white">{step.number}</span>
                    )}
                  </div>
                  <div className={`w-8 h-8 md:w-10 md:h-10 rounded-lg flex items-center justify-center flex-shrink-0 ${
                    isActive ? 'bg-palette-orange/20' : 'bg-palette-cream/5'
                  }`}>
                    <Icon className={`w-4 h-4 md:w-5 md:h-5 ${
                      isActive ? 'text-palette-orange' : 'text-palette-cream/50'
                    }`} />
                  </div>
                </div>
                <h4 className={`font-bold text-xs md:text-sm mb-1 ${
                  isActive ? 'text-palette-cream' : 'text-palette-cream/70'
                }`}>
                  {t(`step${step.number}.title`)}
                </h4>
                <p className="text-[10px] md:text-xs text-palette-cream/50 leading-snug">
                  {t(`step${step.number}.description`)}
                </p>
              </motion.button>
            );
          })}
        </div>

        {/* Step Details Panel */}
        <AnimatePresence mode="wait">
          <motion.div
            key={activeStep}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.3 }}
            className="bg-[#1a1a1a] rounded-xl border border-palette-cream/10 p-6 md:p-8"
          >
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              {/* Left: Details */}
              <div className="space-y-6">
                <div>
                  <h4 className="text-lg font-semibold text-palette-cream mb-3">
                    {t(`step${activeStep}.details`)}
                  </h4>
                </div>

                {/* Inputs */}
                <div>
                  <div className="flex items-center gap-2 mb-3">
                    <ArrowRight className="w-4 h-4 text-palette-orange" />
                    <span className="text-sm font-semibold text-palette-cream/70">Inputs</span>
                  </div>
                  <div className="space-y-2">
                    {stepDetails[activeStep].inputs.map((input, index) => (
                      <motion.div
                        key={index}
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: index * 0.1 }}
                        className="flex items-start gap-2 text-sm text-palette-cream/60"
                      >
                        <span className="text-palette-orange mt-1">•</span>
                        <span>{input}</span>
                      </motion.div>
                    ))}
                  </div>
                </div>

                {/* Outputs */}
                <div>
                  <div className="flex items-center gap-2 mb-3">
                    <CheckCircle className="w-4 h-4 text-green-500" />
                    <span className="text-sm font-semibold text-palette-cream/70">Outputs</span>
                  </div>
                  <div className="space-y-2">
                    {stepDetails[activeStep].outputs.map((output, index) => (
                      <motion.div
                        key={index}
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: index * 0.1 + 0.2 }}
                        className="flex items-start gap-2 text-sm text-green-400"
                      >
                        <CheckCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                        <span>{output}</span>
                      </motion.div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right: Visual Representation */}
              <div className="space-y-4">
                {activeStep === 1 && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="bg-palette-dark-lighter rounded-lg border border-palette-cream/5 p-6 space-y-4"
                  >
                    <div className="flex items-center gap-3 mb-4">
                      <Calendar className="w-5 h-5 text-palette-orange" />
                      <h5 className="font-semibold text-palette-cream">Campaign Setup</h5>
                    </div>
                    <div className="space-y-3 text-sm">
                      <div className="flex justify-between items-center p-3 bg-palette-dark rounded">
                        <span className="text-palette-cream/60">Name</span>
                        <span className="text-palette-cream font-medium">Summer Product Launch</span>
                      </div>
                      <div className="flex justify-between items-center p-3 bg-palette-dark rounded">
                        <span className="text-palette-cream/60">Duration</span>
                        <span className="text-palette-cream font-medium">30 days</span>
                      </div>
                      <div className="flex justify-between items-center p-3 bg-palette-dark rounded">
                        <span className="text-palette-cream/60">Frequency</span>
                        <span className="text-palette-cream font-medium">3x per week</span>
                      </div>
                      <div className="flex justify-between items-center p-3 bg-palette-dark rounded">
                        <span className="text-palette-cream/60">Est. Posts</span>
                        <span className="text-green-400 font-bold">12 posts</span>
                      </div>
                    </div>
                  </motion.div>
                )}

                {activeStep === 2 && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="space-y-3"
                  >
                    <div className="flex items-center gap-2 mb-4">
                      <Sparkles className="w-5 h-5 text-palette-orange" />
                      <h5 className="font-semibold text-palette-cream">AI Generating Posts</h5>
                    </div>
                    {[1, 2, 3, 4].map((post, index) => (
                      <motion.div
                        key={post}
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: index * 0.15 }}
                        className="bg-palette-dark-lighter rounded-lg border border-palette-cream/5 p-4"
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs text-palette-cream/50">Post {post} of 12</span>
                          <motion.div
                            animate={{ rotate: 360 }}
                            transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                          >
                            <Sparkles className="w-4 h-4 text-palette-orange" />
                          </motion.div>
                        </div>
                        <div className="h-2 bg-palette-dark rounded-full overflow-hidden">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: '100%' }}
                            transition={{ duration: 0.8, delay: index * 0.15 }}
                            className="h-full bg-palette-orange"
                          />
                        </div>
                      </motion.div>
                    ))}
                  </motion.div>
                )}

                {activeStep === 3 && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="flex flex-col h-full"
                  >
                    {/* Tab Navigation */}
                    <div className="flex items-center gap-2 mb-4 border-b border-palette-cream/10 pb-3">
                      <button
                        onClick={() => setReviewTab('posts')}
                        className={`flex items-center gap-2 px-4 py-2 rounded-lg transition-colors ${
                          reviewTab === 'posts'
                            ? 'bg-palette-orange/20 text-palette-orange'
                            : 'bg-palette-dark-lighter text-palette-cream/50 hover:text-palette-cream/70'
                        }`}
                      >
                        <Eye className="w-4 h-4" />
                        <span className="text-sm font-medium">Review Posts</span>
                      </button>
                      <button
                        onClick={() => setReviewTab('ai')}
                        className={`flex items-center gap-2 px-4 py-2 rounded-lg transition-colors ${
                          reviewTab === 'ai'
                            ? 'bg-palette-orange/20 text-palette-orange'
                            : 'bg-palette-dark-lighter text-palette-cream/50 hover:text-palette-cream/70'
                        }`}
                      >
                        <MessageSquare className="w-4 h-4" />
                        <span className="text-sm font-medium">AI Refine</span>
                      </button>
                    </div>

                    {/* Tab Content */}
                    <div className="flex-1 overflow-y-auto">
                      {reviewTab === 'posts' ? (
                        <div className="space-y-3">
                          {examplePosts.slice(0, 3).map((post, index) => (
                            <motion.div
                              key={index}
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: index * 0.1 }}
                              className="bg-palette-dark-lighter rounded-lg border border-yellow-500/20 p-4"
                            >
                              <div className="flex items-center justify-between mb-3">
                                <div className="flex items-center gap-2">
                                  <div className="w-6 h-6 rounded bg-palette-orange/20 flex items-center justify-center">
                                    <span className="text-xs font-bold text-palette-orange">{post.platform[0]}</span>
                                  </div>
                                  <span className="text-xs font-medium text-palette-cream">{post.platform}</span>
                                </div>
                                <span className="text-xs text-palette-cream/50">{post.date}</span>
                              </div>
                              <p className="text-sm text-palette-cream/70 line-clamp-2">
                                {post.content}
                              </p>
                              <div className="flex gap-2 mt-3">
                                <Button 
                                  size="sm" 
                                  variant="outline" 
                                  onClick={() => setReviewTab('ai')}
                                  className="text-xs h-7 border-palette-cream/20 text-palette-cream/70 hover:border-palette-orange hover:text-palette-orange"
                                >
                                  AI Edit
                                </Button>
                                <Button size="sm" className="text-xs h-7 bg-green-500/20 text-green-400 hover:bg-green-500/30">
                                  Approve
                                </Button>
                              </div>
                            </motion.div>
                          ))}
                        </div>
                      ) : (
                        <div className="bg-palette-dark-lighter rounded-lg border border-palette-cream/10 p-4 h-full flex flex-col">
                          {/* AI Chat Interface */}
                          <div className="flex-1 space-y-3 mb-4 overflow-y-auto">
                            {/* User Message */}
                            <div className="flex gap-3">
                              <div className="w-8 h-8 rounded-full bg-palette-orange/20 flex items-center justify-center flex-shrink-0">
                                <User className="w-4 h-4 text-palette-orange" />
                              </div>
                              <div className="flex-1">
                                <div className="bg-palette-dark rounded-lg p-3 border border-palette-cream/5">
                                  <p className="text-sm text-palette-cream/80">
                                    Make this post more engaging and add a call to action
                                  </p>
                                </div>
                                <span className="text-xs text-palette-cream/40 mt-1 block">2:34 PM</span>
                              </div>
                            </div>

                            {/* AI Response */}
                            <div className="flex gap-3">
                              <div className="w-8 h-8 rounded-full bg-purple-500/20 flex items-center justify-center flex-shrink-0">
                                <Bot className="w-4 h-4 text-purple-400" />
                              </div>
                              <div className="flex-1">
                                <div className="bg-purple-500/10 rounded-lg p-3 border border-purple-500/20">
                                  <p className="text-sm text-palette-cream/80 mb-2">
                                    I&apos;ve enhanced your post with:
                                  </p>
                                  <ul className="text-xs text-palette-cream/70 space-y-1">
                                    <li className="flex items-start gap-2">
                                      <CheckCircle className="w-3 h-3 text-green-400 mt-0.5 flex-shrink-0" />
                                      <span>Added emotional hook at the beginning</span>
                                    </li>
                                    <li className="flex items-start gap-2">
                                      <CheckCircle className="w-3 h-3 text-green-400 mt-0.5 flex-shrink-0" />
                                      <span>Included clear call-to-action at the end</span>
                                    </li>
                                    <li className="flex items-start gap-2">
                                      <CheckCircle className="w-3 h-3 text-green-400 mt-0.5 flex-shrink-0" />
                                      <span>Optimized hashtags for better reach</span>
                                    </li>
                                  </ul>
                                  <div className="mt-3 pt-3 border-t border-purple-500/20">
                                    <p className="text-xs font-medium text-palette-cream/60 mb-2">Updated Post:</p>
                                    <p className="text-sm text-palette-cream/90 leading-relaxed">
                                      🚀 Exciting news! Our AI-powered analytics dashboard is here to revolutionize how you track social media. 
                                      Get real-time insights across all platforms and make data-driven decisions faster.
                                      <br /><br />
                                      👉 Try it free for 14 days - link in bio!
                                    </p>
                                  </div>
                                </div>
                                <span className="text-xs text-palette-cream/40 mt-1 block">2:35 PM</span>
                              </div>
                            </div>

                            {/* User Follow-up */}
                            <div className="flex gap-3">
                              <div className="w-8 h-8 rounded-full bg-palette-orange/20 flex items-center justify-center flex-shrink-0">
                                <User className="w-4 h-4 text-palette-orange" />
                              </div>
                              <div className="flex-1">
                                <div className="bg-palette-dark rounded-lg p-3 border border-palette-cream/5">
                                  <p className="text-sm text-palette-cream/80">
                                    Perfect! Apply this to all posts in the campaign
                                  </p>
                                </div>
                                <span className="text-xs text-palette-cream/40 mt-1 block">2:36 PM</span>
                              </div>
                            </div>
                          </div>

                          {/* Chat Input */}
                          <div className="border-t border-palette-cream/10 pt-3">
                            <div className="flex gap-2">
                              <input
                                type="text"
                                placeholder="Ask AI to refine this post..."
                                className="flex-1 bg-palette-dark border border-palette-cream/10 rounded-lg px-4 py-2 text-sm text-palette-cream placeholder:text-palette-cream/40 focus:outline-none focus:border-palette-orange/50"
                              />
                              <button className="bg-palette-orange hover:bg-palette-orange/90 text-white p-2 rounded-lg transition-colors">
                                <Send className="w-4 h-4" />
                              </button>
                            </div>
                            <p className="text-xs text-palette-cream/40 mt-2">
                              AI can help you adjust tone, add CTAs, optimize hashtags, and more
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}

                {activeStep === 4 && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="bg-palette-dark-lighter rounded-lg border border-green-500/20 p-6 space-y-4"
                  >
                    <div className="flex items-center gap-2 mb-4">
                      <CheckCircle className="w-5 h-5 text-green-500" />
                      <h5 className="font-semibold text-palette-cream">Campaign Scheduled</h5>
                    </div>
                    
                    <div className="grid grid-cols-2 gap-4">
                      <div className="bg-palette-dark rounded-lg p-4 text-center">
                        <div className="text-3xl font-bold text-green-400 mb-1">11</div>
                        <div className="text-xs text-palette-cream/60">Posts Approved</div>
                      </div>
                      <div className="bg-palette-dark rounded-lg p-4 text-center">
                        <div className="text-3xl font-bold text-palette-orange mb-1">55</div>
                        <div className="text-xs text-palette-cream/60">Total Scheduled</div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between p-3 bg-palette-dark rounded">
                        <span className="text-sm text-palette-cream/60">LinkedIn</span>
                        <span className="text-sm text-green-400 font-medium">11 posts</span>
                      </div>
                      <div className="flex items-center justify-between p-3 bg-palette-dark rounded">
                        <span className="text-sm text-palette-cream/60">X (Twitter)</span>
                        <span className="text-sm text-green-400 font-medium">11 posts</span>
                      </div>
                      <div className="flex items-center justify-between p-3 bg-palette-dark rounded">
                        <span className="text-sm text-palette-cream/60">Facebook</span>
                        <span className="text-sm text-green-400 font-medium">11 posts</span>
                      </div>
                      <div className="flex items-center justify-between p-3 bg-palette-dark rounded">
                        <span className="text-sm text-palette-cream/60">Instagram</span>
                        <span className="text-sm text-green-400 font-medium">11 posts</span>
                      </div>
                      <div className="flex items-center justify-between p-3 bg-palette-dark rounded">
                        <span className="text-sm text-palette-cream/60">Threads</span>
                        <span className="text-sm text-green-400 font-medium">11 posts</span>
                      </div>
                    </div>

                    <div className="pt-4 border-t border-palette-cream/10 flex items-center gap-2 text-xs text-green-400">
                      <Zap className="w-4 h-4" />
                      <span>Auto-publishing enabled for all posts</span>
                    </div>
                  </motion.div>
                )}
              </div>
            </div>

            {/* Progress Indicator */}
            <div className="mt-8 flex items-center justify-center gap-3">
              {steps.map((step) => (
                <button
                  key={step.number}
                  onClick={() => setActiveStep(step.number)}
                  className={`h-2 rounded-full transition-all ${
                    activeStep === step.number
                      ? 'w-12 bg-palette-orange'
                      : activeStep > step.number
                      ? 'w-8 bg-green-500'
                      : 'w-8 bg-palette-cream/20'
                  }`}
                  aria-label={`Go to step ${step.number}`}
                />
              ))}
            </div>

            {/* Navigation Buttons */}
            <div className="mt-6 flex items-center justify-between gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setActiveStep(Math.max(1, activeStep - 1) as 1 | 2 | 3 | 4)}
                disabled={activeStep === 1}
                className="border-palette-cream/20 text-palette-cream/70 text-xs md:text-sm"
              >
                <span className="hidden sm:inline">Previous Step</span>
                <span className="sm:hidden">Previous</span>
              </Button>
              <Button
                size="sm"
                onClick={() => setActiveStep(Math.min(4, activeStep + 1) as 1 | 2 | 3 | 4)}
                disabled={activeStep === 4}
                className="bg-palette-orange text-white hover:bg-palette-orange/90 text-xs md:text-sm"
              >
                <span className="hidden sm:inline">Next Step</span>
                <span className="sm:hidden">Next</span>
                <ArrowRight className="w-3 h-3 md:w-4 md:h-4 ml-1 md:ml-2" />
              </Button>
            </div>
          </motion.div>
        </AnimatePresence>

        {/* Timeline Visual */}
        <div className="mt-8 relative overflow-hidden">
          <div className="absolute top-6 left-0 right-0 h-1 bg-palette-cream/10 hidden md:block" />
          <div className="grid grid-cols-4 gap-2 md:gap-4 relative">
            {steps.map((step, index) => (
              <div key={step.number} className="flex flex-col items-center relative">
                <div className={`w-10 h-10 md:w-12 md:h-12 rounded-full flex items-center justify-center mb-2 relative z-10 ${
                  activeStep >= step.number
                    ? 'bg-palette-orange'
                    : 'bg-[#1a1a1a] border-2 border-palette-cream/20'
                }`}>
                  {activeStep > step.number ? (
                    <CheckCircle className="w-5 h-5 md:w-6 md:h-6 text-white" />
                  ) : (
                    <span className="text-base md:text-lg font-bold text-white">{step.number}</span>
                  )}
                </div>
                {index < steps.length - 1 && (
                  <motion.div
                    className="hidden md:block absolute top-6 left-1/2 h-1 bg-palette-orange z-0"
                    initial={{ width: 0 }}
                    animate={{ 
                      width: activeStep > step.number ? 'calc(100% + 1rem)' : 0 
                    }}
                    transition={{ duration: 0.5 }}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
