"use client";

import React from "react";
import { Clock, Calendar, MessageSquare, TrendingUp } from 'lucide-react';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => {
  return (
    <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
  );
};

export default function BenefitsSection() {
  const benefits = [
    {
      problem: "Stop manually setting up brand profiles",
      solution: "Auto-extract Brand DNA from website",
      icon: Clock,
      before: "Hours of manual data entry",
      after: "Automatic extraction in minutes",
      outcome: "Setup new brands instantly"
    },
    {
      problem: "Stop guessing target audience",
      solution: "AI auto-detects from your website",
      icon: Calendar,
      before: "Manual research & guesswork",
      after: "Automatically extracted",
      outcome: "Accurate audience targeting"
    },
    {
      problem: "Stop inconsistent brand voice",
      solution: "Brand DNA ensures authenticity",
      icon: MessageSquare,
      before: "Generic AI content",
      after: "Authentic brand voice",
      outcome: "100% brand consistency"
    },
    {
      problem: "Stop managing multiple brands manually",
      solution: "Multi-brand workspaces for agencies & SaaS founders",
      icon: TrendingUp,
      before: "Separate tools per client/product",
      after: "One platform, unlimited brands",
      outcome: "Scale your agency or SaaS portfolio"
    }
  ];

  return (
    <section className="py-24 md:py-32 bg-palette-cream relative overflow-hidden">
      <Container className="relative z-10">
        <div className="text-center mb-20 md:mb-24 max-w-3xl mx-auto">
          <div className="inline-block mb-4">
            <span className="bg-palette-orange/10 text-palette-orange px-5 py-2.5 rounded-full text-sm font-bold border border-palette-orange/20">
              The Antwork Advantage
            </span>
          </div>
          <h2 className="text-4xl sm:text-5xl md:text-6xl font-black text-black mb-6 leading-tight">
            From Manual Work to Magic
          </h2>
          <p className="text-lg md:text-xl text-black/60">
            See how Antwork transforms your social media workflow
          </p>
        </div>

        <div className="max-w-7xl mx-auto space-y-16 md:space-y-20">
          {benefits.map((benefit, index) => {
            const Icon = benefit.icon;
            return (
              <div
                key={index}
                className="group relative"
              >
                {/* Icon */}
                <div className="flex justify-center mb-8">
                  <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-palette-orange/20 to-palette-orange/10 border border-palette-orange/20 flex items-center justify-center group-hover:scale-110 transition-transform duration-300">
                    <Icon className="w-8 h-8 text-palette-orange" />
                  </div>
                </div>

                {/* Before/After Columns */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12 items-center">
                  {/* Problem Column */}
                  <div className="relative">
                    <div className="flex items-center gap-3 mb-4">
                      <div className="w-8 h-8 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0">
                        <svg className="w-5 h-5 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </div>
                      <h3 className="text-xl md:text-2xl font-bold text-black">
                        {benefit.problem}
                      </h3>
                    </div>
                    <div className="pl-11">
                      <div className="bg-red-50 border-l-4 border-red-300 px-6 py-4 rounded-r-xl">
                        <p className="text-sm text-red-600 font-medium mb-2">Before:</p>
                        <p className="text-base text-red-900 font-semibold">{benefit.before}</p>
                      </div>
                    </div>
                  </div>

                  {/* Arrow - Desktop only */}
                  <div className="hidden lg:flex absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10">
                    <div className="w-16 h-16 rounded-full bg-white border-4 border-palette-orange/30 flex items-center justify-center shadow-lg">
                      <svg className="w-8 h-8 text-palette-orange" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                      </svg>
                    </div>
                  </div>

                  {/* Arrow - Mobile only */}
                  <div className="flex lg:hidden justify-center -my-4">
                    <div className="w-12 h-12 rounded-full bg-white border-4 border-palette-orange/30 flex items-center justify-center shadow-lg">
                      <svg className="w-6 h-6 text-palette-orange" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
                      </svg>
                    </div>
                  </div>

                  {/* Solution Column */}
                  <div className="relative">
                    <div className="flex items-center gap-3 mb-4">
                      <div className="w-8 h-8 rounded-full bg-green-100 flex items-center justify-center flex-shrink-0">
                        <svg className="w-5 h-5 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                      <h3 className="text-xl md:text-2xl font-bold text-black">
                        {benefit.solution}
                      </h3>
                    </div>
                    <div className="pl-11">
                      <div className="bg-green-50 border-l-4 border-green-400 px-6 py-4 rounded-r-xl mb-4">
                        <p className="text-sm text-green-600 font-medium mb-2">After:</p>
                        <p className="text-base text-green-900 font-semibold">{benefit.after}</p>
                      </div>
                      <div className="bg-gradient-to-r from-palette-orange/15 to-palette-orange/5 border-l-4 border-palette-orange px-6 py-4 rounded-r-xl">
                        <p className="text-base md:text-lg text-black font-bold">{benefit.outcome}</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Divider */}
                {index < benefits.length - 1 && (
                  <div className="mt-16 md:mt-20 border-t border-gray-200"></div>
                )}
              </div>
            );
          })}
        </div>
      </Container>
    </section>
  );
}

