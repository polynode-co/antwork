"use client";

import React from 'react';
import Image from 'next/image';
import { Cpu, Target, Search, Users } from 'lucide-react';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function FounderSection() {
  return (
    <section className="py-20 bg-palette-navy text-palette-cream">
      <Container>
        <div className="text-center mb-14 max-w-3xl mx-auto">
          <h2 className="text-3xl md:text-4xl font-extrabold mb-4 text-palette-cream">
            <span className="text-palette-gold">Meet the Founder</span>
          </h2>
          <p className="text-lg text-palette-cream/70">
            Antwork is built by a cloud architect who bridges business and technology, bringing unique perspective to social media automation.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          {/* Founder Image */}
          <div className="lg:col-span-4 flex flex-col items-center">
            <div className="relative w-64 h-64 md:w-80 md:h-80 mb-6 overflow-hidden rounded-2xl shadow-xl bg-gradient-to-br from-palette-blue to-blue-900 flex items-center justify-center">
              <Image 
                src="/profile.jpg" 
                alt="Iker - Founder of Antwork" 
                fill
                className="object-cover"
                priority
              />
            </div>
            <h3 className="text-2xl font-bold mb-1 text-palette-cream">Iker</h3>
            <p className="text-palette-gold font-medium mb-4">Founder & CEO</p>
            
            <div className="flex space-x-3 items-center">
              <a href="https://www.linkedin.com/in/ikgonzal/" target="_blank" rel="noopener noreferrer" 
                className="bg-palette-gold/10 hover:bg-palette-gold/20 p-2 rounded-full transition-colors text-palette-cream">
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.454C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.225 0z" />
                </svg>
              </a>
              <a href="https://github.com/iker-gonzalez" target="_blank" rel="noopener noreferrer"
                className="bg-palette-gold/10 hover:bg-palette-gold/20 p-2 rounded-full transition-colors text-palette-cream">
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path fillRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" clipRule="evenodd" />
                </svg>
              </a>
            </div>
          </div>

          {/* Founder Info */}
          <div className="lg:col-span-8">
            <div className="bg-palette-navy/50 border border-palette-gold/20 rounded-2xl p-8 shadow-lg">
              <p className="text-lg mb-6 leading-relaxed text-palette-cream/90">
                With over 6 years in Cloud Architecture and entrepreneurship, I&apos;ve witnessed firsthand the challenges founders face. Antwork was born from seeing businesses struggle with the fundamental challenge of maintaining consistent, engaging social media presence while focusing on their core business.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
                <div className="flex items-start gap-3">
                  <Search className="w-6 h-6 text-palette-gold flex-shrink-0 mt-1" />
                  <div>
                    <h4 className="font-bold mb-1 text-palette-cream">Google Cloud Certified</h4>
                    <p className="text-palette-cream/70 text-sm">Professional Cloud Architect & Data Engineer</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Users className="w-6 h-6 text-palette-gold flex-shrink-0 mt-1" />
                  <div>
                    <h4 className="font-bold mb-1 text-palette-cream">Cloud Architecture</h4>
                    <p className="text-palette-cream/70 text-sm">Designing scalable, cost-efficient systems</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Target className="w-6 h-6 text-palette-gold flex-shrink-0 mt-1" />
                  <div>
                    <h4 className="font-bold mb-1 text-palette-cream">DevOps & Automation</h4>
                    <p className="text-palette-cream/70 text-sm">Streamlining development workflows</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Cpu className="w-6 h-6 text-palette-gold flex-shrink-0 mt-1" />
                  <div>
                    <h4 className="font-bold mb-1 text-palette-cream">AI & Data Engineering</h4>
                    <p className="text-palette-cream/70 text-sm">Building intelligent data platforms</p>
                  </div>
                </div>
              </div>

              <div className="border-t border-palette-cream/10 pt-6">
                <h4 className="font-bold mb-3 text-palette-gold">Professional Background</h4>
                <div className="space-y-3">
                  <div className="flex items-start gap-2">
                    <span className="text-palette-gold font-medium">•</span>
                    <p className="text-palette-cream/80">Cloud Architect at T-Systems Iberia connecting business needs with technical solutions</p>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-palette-gold font-medium">•</span>
                    <p className="text-palette-cream/80">Freelance Cloud Architect for startups building future-proof digital products</p>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-palette-gold font-medium">•</span>
                    <p className="text-palette-cream/80">Software Engineer at Reprise Digital developing data pipelines and AI solutions</p>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-palette-gold font-medium">•</span>
                    <p className="text-palette-cream/80">Co-Founder & CTO of Example Advisors building digital systems for advisory services</p>
                  </div>
                </div>
              </div>

              <div className="mt-8">
                <p className="text-palette-cream/80 italic">
                  &quot;I built Antwork to solve the biggest social media challenge: creating consistent, engaging content that resonates with your audience. Most businesses struggle not from lack of ideas, but from the time and effort required to maintain a strong social media presence. Antwork automates content creation, scheduling, and posting so you can focus on what matters most—your business.&quot;
                </p>
              </div>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
