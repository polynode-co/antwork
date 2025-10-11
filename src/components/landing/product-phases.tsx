"use client";

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

interface Phase {
  title: string;
  icon: string;
  description: string;
  details: string[];
  color: string;
}

const phases: Phase[] = [
  {
    title: "Ideate",
    icon: "🧠",
    description: "Launchpad helps you discover promising problems while your insights guide the process",
    details: [
      "Research market gaps and pain points",
      "Analyze existing solutions and their shortcomings",
      "Identify potential opportunities for innovation",
      "Validate problem severity and frequency",
      "Determine if the problem has market potential",
      "Prioritize ideas based on feasibility and impact"
    ],
    color: "from-blue-500 to-cyan-500"
  },
  {
    title: "Define",
    icon: "🔎",
    description: "Launchpad structures your solution concept while your vision sets the direction",
    details: [
      "Define core features and functionality",
      "Create product specifications",
      "Determine technical requirements",
      "Design user experience flows",
      "Establish product roadmap",
      "Identify key differentiators from competitors"
    ],
    color: "from-violet-500 to-purple-500"
  },
  {
    title: "Target",
    icon: "🎯",
    description: "Launchpad finds your ideal customers using your business goals and constraints",
    details: [
      "Create detailed user personas",
      "Research target market demographics",
      "Analyze customer behavior patterns",
      "Identify customer acquisition channels",
      "Determine audience size and growth potential",
      "Map customer pain points to your solution"
    ],
    color: "from-green-500 to-emerald-500"
  },
  {
    title: "Validate",
    icon: "✅",
    description: "Launchpad confirms market demand while your criteria define success metrics",
    details: [
      "Conduct customer interviews",
      "Create and test landing pages",
      "Analyze search volume and trends",
      "Assess willingness to pay",
      "Gather pre-launch commitments",
      "Refine product based on validation feedback"
    ],
    color: "from-cyan-500 to-teal-500"
  },
  {
    title: "Strategize",
    icon: "📈",
    description: "Launchpad builds your growth strategy based on your business requirements",
    details: [
      "Develop pricing models",
      "Create revenue projections",
      "Establish customer acquisition strategy",
      "Define growth metrics and KPIs",
      "Plan resource allocation",
      "Design scalable business operations"
    ],
    color: "from-orange-500 to-amber-500"
  },
  {
    title: "Brand",
    icon: "🏷️",
    description: "Launchpad crafts your brand identity guided by your values and preferences",
    details: [
      "Develop brand positioning",
      "Create visual identity and design system",
      "Craft messaging and value propositions",
      "Establish brand voice and tone",
      "Build brand assets and guidelines",
      "Design customer-centric brand experiences"
    ],
    color: "from-pink-500 to-rose-500"
  },
  {
    title: "Build",
    icon: "🛠️",
    description: "Launchpad helps you define a clear MVP blueprint",
    details: [
      "Create technical requirements documents",
      "Define minimum viable product (MVP) scope",
      "Establish development priorities and phases",
      "Plan architecture and system design",
      "Prepare detailed feature specifications",
      "Create user flow diagrams for implementation"
    ],
    color: "from-red-500 to-rose-600"
  },
  {
    title: "Launch",
    icon: "🚀",
    description: "Launchpad prepares your MVP handoff plan and go-to-market strategy for successful implementation",
    details: [
      "Create developer handoff documentation",
      "Develop go-to-market strategy",
      "Define success metrics and KPIs",
      "Plan user onboarding processes",
      "Create feedback collection framework",
      "Outline post-launch iteration strategy"
    ],
    color: "from-rose-600 to-purple-600"
  }
];

export default function ProductPhases() {
  const [activePhase, setActivePhase] = useState(0);

  return (
    <section className="w-full bg-palette-cream py-16">
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-12">
          <h2 className="text-3xl font-bold mb-4 text-palette-navy">From Idea to Profitable Product</h2>
          <p className="text-palette-navy/80">Launchpad guides you through each phase to build products people will actually pay for</p>
        </div>

        {/* Phase Timeline */}
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-6 mb-12 max-w-5xl mx-auto">
          {phases.map((phase, index) => (
            <div key={index} className="flex flex-col items-center relative">
              <button
                onClick={() => setActivePhase(index)}
                className={`
                  relative w-16 h-16 rounded-full flex items-center justify-center transition-all duration-300
                  ${activePhase === index 
                    ? 'text-white bg-gradient-to-r ' + phase.color + ' shadow-lg scale-110' 
                    : 'text-palette-navy hover:text-palette-gold bg-white/50 border border-palette-gold/20 hover:scale-105'}
                `}
                aria-label={`Select ${phase.title} phase`}
              >
                <span className="text-2xl">{phase.icon}</span>
                {activePhase === index && (
                  <motion.div
                    layoutId="activePhase"
                    className="absolute inset-0 bg-gradient-to-r rounded-full -z-10"
                    initial={false}
                  />
                )}
              </button>
              <p className="text-xs font-medium text-palette-navy mt-2 text-center">
                {phase.title}
              </p>
              {index < phases.length - 1 && (
                <div className="hidden md:block absolute top-8 left-[calc(100%-10px)] w-[calc(100%+20px)] h-0.5 bg-gradient-to-r from-palette-gold/40 to-palette-gold/40 z-0"></div>
              )}
            </div>
          ))}
        </div>

        {/* Phase Content */}
        <AnimatePresence mode="wait">
          <motion.div
            key={activePhase}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.3 }}
            className="bg-white rounded-2xl p-8 shadow-md border border-palette-gold/20"
          >
            <div className="flex items-center gap-4 mb-6">
              <div className={`p-3 rounded-lg bg-gradient-to-r ${phases[activePhase].color} text-2xl flex items-center justify-center`}>
                {phases[activePhase].icon}
              </div>
              <div>
                <h3 className="text-2xl font-bold mb-1 text-palette-navy">{phases[activePhase].title}</h3>
                <p className="text-palette-navy/70">{phases[activePhase].description}</p>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-6">
              {phases[activePhase].details.map((detail, index) => (
                <motion.div
                  key={detail}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.3, delay: index * 0.1 }}
                  className="flex items-center gap-3"
                >
                  <div className={`w-2 h-2 rounded-full bg-gradient-to-r ${phases[activePhase].color}`} />
                  <span className="text-palette-navy/80">{detail}</span>
                </motion.div>
              ))}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}
