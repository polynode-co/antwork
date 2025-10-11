"use client";

import React, { useState } from "react";
import Image from 'next/image';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

const Hero = ({ title, subtitle, children, className }: { title: React.ReactNode, subtitle?: string, children?: React.ReactNode, className?: string }) => (
  <section className={`min-h-screen flex flex-col items-center justify-center text-center ${className || ''}`}>
    <div className="w-full">
      <div className="mb-12">{title}</div>
    {subtitle && <p className="text-xl mt-4">{subtitle}</p>}
    <div className="mt-8">{children}</div>
    </div>
  </section>
);



export default function LandingPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [openFAQ, setOpenFAQ] = useState<number | null>(null);
  
  return (
    <main>
      <div className="relative bg-palette-cream">
        
        <Header
          onSignIn={() => router.push('/auth')}
        />
        
        <Hero
          title={
            <div className="flex flex-col space-y-6" id="hero">
              {/* Scattered Ants Decoration */}
              <div className="absolute inset-0 pointer-events-none overflow-hidden">
                <Image src="/logo.png" alt="" width={40} height={40} className="absolute top-[10%] left-[15%] opacity-20 transform -rotate-12" />
                <Image src="/logo.png" alt="" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-15 transform rotate-45" />
                <Image src="/logo.png" alt="" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-25 transform rotate-12" />
                <Image src="/logo.png" alt="" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-20 transform -rotate-30" />
                <Image src="/logo.png" alt="" width={45} height={45} className="absolute bottom-[15%] right-[25%] opacity-15 transform rotate-20" />
                <Image src="/logo.png" alt="" width={28} height={28} className="absolute top-[60%] left-[25%] opacity-20 transform -rotate-15" />
                <Image src="/logo.png" alt="" width={32} height={32} className="absolute top-[15%] left-[8%] opacity-15 transform rotate-60" />
                <Image src="/logo.png" alt="" width={38} height={38} className="absolute bottom-[40%] right-[10%] opacity-25 transform -rotate-25" />
              </div>
              
              <h1 className="text-5xl md:text-7xl font-black text-black leading-tight animate-fadeIn relative z-10">
                Your Social Media,
                <br />
                On Antopilot
                </h1>
              <p className="text-xl md:text-2xl text-black/70 max-w-3xl mx-auto leading-relaxed font-medium relative z-10">
                While you focus on your business, our AI workforce creates, 
                schedules, and posts viral content around the clock.
                <br />
                <span className="text-black font-semibold">Zero effort. Maximum impact.</span>
              </p>
            </div>
          }
          subtitle=""
          className="relative z-20 bg-transparent"
        >
          <div className="flex flex-col items-center gap-10 mt-12">
            
            {/* Key Benefits - Streamlined List */}
            <div className="flex flex-col md:flex-row items-center justify-center gap-8 md:gap-12 max-w-5xl mx-auto">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-palette-gold/20 flex items-center justify-center flex-shrink-0">
                  <svg className="w-6 h-6 text-palette-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                    </svg>
                  </div>
                <div>
                  <p className="text-palette-navy font-semibold text-lg">AI-Powered Content</p>
                  <p className="text-palette-navy/60 text-sm">Learns your brand voice</p>
                  </div>
            </div>

              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-palette-gold/20 flex items-center justify-center flex-shrink-0">
                  <svg className="w-6 h-6 text-palette-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
                </svg>
              </div>
                <div>
                  <p className="text-palette-navy font-semibold text-lg">Real-Time News</p>
                  <p className="text-palette-navy/60 text-sm">Always relevant & timely</p>
                </div>
              </div>
              
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-palette-gold/20 flex items-center justify-center flex-shrink-0">
                  <svg className="w-6 h-6 text-palette-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
              </div>
                <div>
                  <p className="text-palette-navy font-semibold text-lg">Smart Scheduling</p>
                  <p className="text-palette-navy/60 text-sm">Peak engagement times</p>
                </div>
              </div>
            </div>

            {/* Prominent CTA Section */}
            <div className="mt-8 flex flex-col items-center gap-6 w-full max-w-2xl mx-auto">
              <Button 
                onClick={() => user ? router.push('/home') : router.push('/auth')}
                size="lg" 
                className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-bold px-12 py-7 text-xl shadow-2xl hover:shadow-3xl hover:scale-105 transition-all duration-300 rounded-xl w-full md:w-auto"
              >
                Start Your Free Trial
                <svg className="w-6 h-6 ml-2 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                </svg>
              </Button>
              
              <p className="text-palette-navy/70 text-sm">
                No credit card required • 14-day free trial • Cancel anytime
              </p>
              
              <button 
                onClick={() => {
                  const pricingSection = document.getElementById('pricing');
                  if (pricingSection) {
                    pricingSection.scrollIntoView({ behavior: 'smooth' });
                  }
                }}
                className="text-palette-navy/80 hover:text-palette-navy font-medium underline underline-offset-4 decoration-palette-gold/50 hover:decoration-palette-gold transition-colors text-base"
              >
                View pricing plans
              </button>
            </div>

            {/* Social Media Platform Icons - Prominent */}
            <div className="flex flex-col items-center gap-6 mt-8">
              <p className="text-palette-navy font-semibold text-lg tracking-wide">Works With Your Platforms</p>
              <div className="flex flex-wrap justify-center gap-6">
                {[
                  { name: "X", icon: "𝕏", color: "bg-black", isImage: false },
                  { name: "LinkedIn", icon: "in", color: "bg-blue-600", isImage: false },
                  { name: "Facebook", icon: "f", color: "bg-blue-500", isImage: false },
                  { name: "Threads", icon: "/threads.webp", color: "bg-black", isImage: true }
                ].map((platform, index) => (
                  <div key={index} className="group flex flex-col items-center gap-2">
                    <div className={`w-16 h-16 rounded-2xl ${platform.color} flex items-center justify-center text-white font-bold text-2xl shadow-lg group-hover:scale-110 group-hover:shadow-xl transition-all duration-200`}>
                      {platform.isImage ? (
                        <Image src={platform.icon} alt={platform.name} width={36} height={36} className="object-contain" />
                      ) : (
                        platform.icon
                      )}
                    </div>
                    <span className="text-sm font-medium text-palette-navy/70 group-hover:text-palette-navy transition-colors duration-200">
                      {platform.name}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            
          </div>
        </Hero>
      </div>

      {/* How It Works Section */}
      <section id="how-it-works" className="py-24 bg-palette-cream relative overflow-hidden">
        {/* Background decoration */}
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-20 left-10 w-72 h-72 bg-palette-gold/10 rounded-full blur-3xl"></div>
          <div className="absolute bottom-20 right-10 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl"></div>
        </div>

        <Container>
          <div className="text-center mb-20 max-w-3xl mx-auto relative z-10">
            <div className="inline-block mb-4">
              <span className="bg-palette-gold/20 text-palette-navy px-4 py-2 rounded-full text-sm font-semibold">
                Simple & Powerful
              </span>
            </div>
            <h2 className="text-5xl md:text-6xl font-black text-black mb-6 leading-tight">
              How It Works
            </h2>
            <p className="text-xl text-palette-navy/70">
              From setup to automation in <span className="text-black font-bold">three simple steps</span>
            </p>
          </div>
          
          <div className="max-w-7xl mx-auto relative z-10">
            {/* Steps Container */}
            <div className="relative">
              {/* Flowing connector path - desktop only */}
              <div className="hidden lg:block absolute top-1/3 left-0 right-0 h-1">
                <svg className="w-full h-24" viewBox="0 0 1200 100" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path 
                    d="M0 50 Q 300 20, 600 50 T 1200 50" 
                    stroke="url(#gradient)" 
                    strokeWidth="3" 
                    strokeDasharray="8 8"
                    className="animate-pulse"
                  />
                  <defs>
                    <linearGradient id="gradient" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.3" />
                      <stop offset="50%" stopColor="#4A90E2" stopOpacity="0.5" />
                      <stop offset="100%" stopColor="#D4AF37" stopOpacity="0.3" />
                    </linearGradient>
                  </defs>
                </svg>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-12 lg:gap-8">
                {/* Step 1 */}
                <div className="group relative">
                  <div className="bg-white border border-palette-gold/20 rounded-3xl p-8 shadow-lg hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-2">
                    {/* Icon Container */}
                    <div className="relative mb-6">
                      <div className="w-24 h-24 mx-auto bg-gradient-to-br from-palette-blue to-palette-gold rounded-2xl flex items-center justify-center shadow-xl group-hover:scale-110 transition-transform duration-300 rotate-3 group-hover:rotate-6">
                        <svg className="w-12 h-12 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                        </svg>
                      </div>
                      <div className="absolute -top-2 -right-2 w-10 h-10 bg-palette-gold rounded-full flex items-center justify-center text-white font-bold text-lg shadow-lg">
                        1
                      </div>
                    </div>
                    
                    <h3 className="text-2xl font-bold text-palette-navy mb-4 text-center">
                      Connect Your Accounts
                    </h3>
                    
                    <p className="text-palette-navy/70 leading-relaxed text-center mb-6">
                      Link your social media accounts in seconds. X, LinkedIn, Facebook, and Threads—all in one place.
                    </p>

                    {/* Feature highlights */}
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-sm text-palette-navy/80">
                        <div className="w-1.5 h-1.5 bg-palette-gold rounded-full"></div>
                        <span>One-click integration</span>
                      </div>
                      <div className="flex items-center gap-2 text-sm text-palette-navy/80">
                        <div className="w-1.5 h-1.5 bg-palette-gold rounded-full"></div>
                        <span>Secure OAuth connection</span>
                      </div>
                      <div className="flex items-center gap-2 text-sm text-palette-navy/80">
                        <div className="w-1.5 h-1.5 bg-palette-gold rounded-full"></div>
                        <span>Multiple platforms</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Step 2 */}
                <div className="group relative lg:mt-8">
                  <div className="bg-white border border-palette-gold/20 rounded-3xl p-8 shadow-lg hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-2">
                    {/* Icon Container */}
                    <div className="relative mb-6">
                      <div className="w-24 h-24 mx-auto bg-gradient-to-br from-palette-gold to-palette-blue rounded-2xl flex items-center justify-center shadow-xl group-hover:scale-110 transition-transform duration-300 -rotate-3 group-hover:-rotate-6">
                        <svg className="w-12 h-12 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                        </svg>
                      </div>
                      <div className="absolute -top-2 -right-2 w-10 h-10 bg-palette-blue rounded-full flex items-center justify-center text-white font-bold text-lg shadow-lg">
                        2
                      </div>
                    </div>
                    
                    <h3 className="text-2xl font-bold text-palette-navy mb-4 text-center">
                      Train Your AI
                    </h3>
                    
                    <p className="text-palette-navy/70 leading-relaxed text-center mb-6">
                      Tell us about your brand, audience, and interests. Our AI learns your unique voice and what matters to your followers.
                    </p>

                    {/* Feature highlights */}
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-sm text-palette-navy/80">
                        <div className="w-1.5 h-1.5 bg-palette-blue rounded-full"></div>
                        <span>Brand voice analysis</span>
                      </div>
                      <div className="flex items-center gap-2 text-sm text-palette-navy/80">
                        <div className="w-1.5 h-1.5 bg-palette-blue rounded-full"></div>
                        <span>Audience insights</span>
                      </div>
                      <div className="flex items-center gap-2 text-sm text-palette-navy/80">
                        <div className="w-1.5 h-1.5 bg-palette-blue rounded-full"></div>
                        <span>Custom preferences</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Step 3 */}
                <div className="group relative">
                  <div className="bg-white border border-palette-gold/20 rounded-3xl p-8 shadow-lg hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-2">
                    {/* Icon Container */}
                    <div className="relative mb-6">
                      <div className="w-24 h-24 mx-auto bg-gradient-to-br from-palette-navy to-palette-gold rounded-2xl flex items-center justify-center shadow-xl group-hover:scale-110 transition-transform duration-300 rotate-3 group-hover:rotate-6">
                        <svg className="w-12 h-12 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                      </div>
                      <div className="absolute -top-2 -right-2 w-10 h-10 bg-palette-navy rounded-full flex items-center justify-center text-white font-bold text-lg shadow-lg">
                        3
                      </div>
                    </div>
                    
                    <h3 className="text-2xl font-bold text-palette-navy mb-4 text-center">
                      Sit Back & Relax
                    </h3>
                    
                    <p className="text-palette-navy/70 leading-relaxed text-center mb-6">
                      Watch as Antwork creates, schedules, and posts engaging content automatically. Review, edit, or let it run on autopilot.
                    </p>

                    {/* Feature highlights */}
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-sm text-palette-navy/80">
                        <div className="w-1.5 h-1.5 bg-palette-navy rounded-full"></div>
                        <span>Auto-scheduling</span>
                      </div>
                      <div className="flex items-center gap-2 text-sm text-palette-navy/80">
                        <div className="w-1.5 h-1.5 bg-palette-navy rounded-full"></div>
                        <span>Review & approve</span>
                      </div>
                      <div className="flex items-center gap-2 text-sm text-palette-navy/80">
                        <div className="w-1.5 h-1.5 bg-palette-navy rounded-full"></div>
                        <span>Autopilot mode</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom CTA */}
            <div className="mt-16 text-center">
              <div className="inline-flex items-center gap-3 bg-white/80 backdrop-blur-sm border border-palette-gold/30 rounded-full px-8 py-4 shadow-lg">
                <div className="flex -space-x-2">
                  <div className="w-8 h-8 bg-gradient-to-br from-palette-gold to-palette-blue rounded-full border-2 border-white"></div>
                  <div className="w-8 h-8 bg-gradient-to-br from-palette-blue to-palette-navy rounded-full border-2 border-white"></div>
                  <div className="w-8 h-8 bg-gradient-to-br from-palette-navy to-palette-gold rounded-full border-2 border-white"></div>
                </div>
                <p className="text-palette-navy font-semibold">
                  Join <span className="text-palette-gold">1,000+</span> users automating their social media
                </p>
              </div>
            </div>
          </div>
        </Container>
      </section>

      {/* Pricing Section */}
      <section id="pricing" className="py-20 lg:py-28 bg-palette-cream relative z-20">
        <Container>
          <div className="text-center mb-16">
            <div className="inline-block mb-4">
              <span className="bg-palette-gold/20 text-palette-navy px-4 py-2 rounded-full text-sm font-semibold">
                Simple & Transparent
              </span>
            </div>
            <h2 className="text-4xl lg:text-5xl mb-6 font-black text-black">
              Start Growing Your Audience Today
            </h2>
          </div>

          {/* Pricing Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 max-w-7xl mx-auto mb-20">
            {/* Free Plan */}
            <Card className="relative border-2 shadow-xl hover:shadow-2xl transition-all duration-300 transform hover:scale-105 border-palette-gold/20 bg-white/90 backdrop-blur-sm">
              <CardHeader className="text-center pb-6">
                <div className="w-16 h-16 bg-gradient-to-r from-palette-gold to-palette-gold/80 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                  <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
                  </svg>
                </div>
                
                <CardTitle className="text-2xl font-bold text-palette-navy mb-2">
                  Starter
                </CardTitle>
                
                <p className="text-palette-navy/70 mb-6 leading-relaxed">
                  Perfect for getting started
                </p>
                
                <div className="mb-6">
                  <div className="flex items-baseline justify-center gap-2">
                    <span className="text-4xl font-black text-palette-navy">
                      Free
                    </span>
                  </div>
                  <p className="text-sm text-palette-navy/60 mt-2">
                    No credit card required
                  </p>
                </div>
                
                <Button 
                  onClick={() => user ? router.push('/home') : router.push('/auth')}
                  className="w-full text-lg py-6 bg-gradient-to-r from-palette-gold to-palette-gold/80 hover:opacity-90 text-white shadow-lg transform hover:scale-105 transition-all duration-200"
                >
                  <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  Get Started
                </Button>
              </CardHeader>
              
              <CardContent>
                <div className="space-y-4 mb-6">
                  <div className="flex items-center gap-3 text-sm text-palette-navy/80">
                    <div className="w-5 h-5 bg-gradient-to-r from-palette-gold to-palette-gold/80 rounded-full flex items-center justify-center shrink-0">
                      <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    Perfect for getting started
                  </div>
                  <div className="flex items-center gap-3 text-sm text-palette-navy/80">
                    <div className="w-5 h-5 bg-gradient-to-r from-palette-gold to-palette-gold/80 rounded-full flex items-center justify-center shrink-0">
                      <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    AI-powered content creation
                  </div>
                  <div className="flex items-center gap-3 text-sm text-palette-navy/80">
                    <div className="w-5 h-5 bg-gradient-to-r from-palette-gold to-palette-gold/80 rounded-full flex items-center justify-center shrink-0">
                      <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    Start your journey today
                  </div>
                </div>
                
                <div className="space-y-3">
                  <h4 className="font-semibold text-palette-navy text-sm">Features included:</h4>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span className="text-palette-navy/80">2 connected accounts</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span className="text-palette-navy/80">10 AI posts per month</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span className="text-palette-navy/80">Basic scheduling</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span className="text-palette-navy/80">Community support</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-navy/40 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                    <span className="text-palette-navy/40">Advanced analytics</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-navy/40 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                    <span className="text-palette-navy/40">Priority support</span>
                  </div>
                </div>
              </CardContent>
            </Card>
            
            {/* Pro Plan */}
            <Card className="relative border-2 shadow-xl hover:shadow-2xl transition-all duration-300 transform hover:scale-105 border-palette-gold/30 bg-gradient-to-b from-palette-gold/10 to-white">
              <div className="absolute -top-4 left-1/2 transform -translate-x-1/2">
                <span className="bg-palette-gold text-palette-navy px-4 py-1 rounded-full text-sm font-bold shadow-lg">
                  <svg className="w-4 h-4 mr-1 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
                  </svg>
                  Most Popular
                </span>
              </div>
              
              <CardHeader className="text-center pb-6">
                <div className="w-16 h-16 bg-gradient-to-r from-palette-blue to-palette-blue/80 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                  <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z" />
                  </svg>
                </div>
                
                <CardTitle className="text-2xl font-bold text-palette-navy mb-2">
                  Pro
                </CardTitle>
                
                <p className="text-palette-navy/70 mb-6 leading-relaxed">
                  Perfect for growing businesses
                </p>
                
                <div className="mb-6">
                  <div className="flex items-baseline justify-center gap-2">
                    <span className="text-4xl font-black text-palette-navy">
                      $29
                    </span>
                    <span className="text-palette-navy/70">
                      /month
                    </span>
                  </div>
                  <p className="text-sm text-palette-navy/60 mt-2">
                    14-day free trial included
                  </p>
                </div>
                
                <Button 
                  onClick={() => user ? router.push('/home') : router.push('/auth')}
                  className="w-full text-lg py-6 bg-gradient-to-r from-palette-blue to-palette-blue/80 hover:opacity-90 text-white shadow-lg transform hover:scale-105 transition-all duration-200"
                >
                  Start Free Trial
                  <svg className="w-5 h-5 ml-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                  </svg>
                </Button>
              </CardHeader>
              
              <CardContent>
                <div className="space-y-4 mb-6">
                  <div className="flex items-center gap-3 text-sm text-palette-navy/80">
                    <div className="w-5 h-5 bg-gradient-to-r from-palette-blue to-palette-blue/80 rounded-full flex items-center justify-center shrink-0">
                      <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    Perfect for growing businesses
                  </div>
                  <div className="flex items-center gap-3 text-sm text-palette-navy/80">
                    <div className="w-5 h-5 bg-gradient-to-r from-palette-blue to-palette-blue/80 rounded-full flex items-center justify-center shrink-0">
                      <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    AI-powered automation
                  </div>
                  <div className="flex items-center gap-3 text-sm text-palette-navy/80">
                    <div className="w-5 h-5 bg-gradient-to-r from-palette-blue to-palette-blue/80 rounded-full flex items-center justify-center shrink-0">
                      <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    Advanced project management
                  </div>
                </div>
                
                <div className="space-y-3">
                  <h4 className="font-semibold text-palette-navy text-sm">Features included:</h4>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span className="text-palette-navy/80">5 connected accounts</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span className="text-palette-navy/80">Unlimited AI posts</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span className="text-palette-navy/80">Smart scheduling & analytics</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span className="text-palette-navy/80">Priority support</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span className="text-palette-navy/80">Custom brand voice training</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-navy/40 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                    <span className="text-palette-navy/40">Team collaboration</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-navy/40 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                    <span className="text-palette-navy/40">White-label options</span>
                  </div>
                </div>
              </CardContent>
            </Card>
            
            {/* Enterprise Plan */}
            <Card className="relative border-2 shadow-xl hover:shadow-2xl transition-all duration-300 transform hover:scale-105 border-palette-gold/20 bg-white/90 backdrop-blur-sm">
              <CardHeader className="text-center pb-6">
                <div className="w-16 h-16 bg-gradient-to-r from-palette-navy to-palette-navy/80 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                  <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                </div>
                
                <CardTitle className="text-2xl font-bold text-palette-navy mb-2">
                  Enterprise
                </CardTitle>
                
                <p className="text-palette-navy/70 mb-6 leading-relaxed">
                  Ideal for enterprises and teams
                </p>
                
                <div className="mb-6">
                  <div className="flex items-baseline justify-center gap-2">
                    <span className="text-4xl font-black text-palette-navy">
                      $99
                    </span>
                    <span className="text-palette-navy/70">
                      /month
                    </span>
                  </div>
                  <p className="text-sm text-palette-navy/60 mt-2">
                    14-day free trial included
                  </p>
                </div>
                
                <Button 
                  onClick={() => user ? router.push('/home') : router.push('/auth')}
                  className="w-full text-lg py-6 bg-gradient-to-r from-palette-navy to-palette-navy/80 hover:opacity-90 text-white shadow-lg transform hover:scale-105 transition-all duration-200"
                >
                  Contact Sales
                  <svg className="w-5 h-5 ml-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                  </svg>
                </Button>
              </CardHeader>
              
              <CardContent>
                <div className="space-y-4 mb-6">
                  <div className="flex items-center gap-3 text-sm text-palette-navy/80">
                    <div className="w-5 h-5 bg-gradient-to-r from-palette-navy to-palette-navy/80 rounded-full flex items-center justify-center shrink-0">
                      <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    Scale unlimited projects
                  </div>
                  <div className="flex items-center gap-3 text-sm text-palette-navy/80">
                    <div className="w-5 h-5 bg-gradient-to-r from-palette-navy to-palette-navy/80 rounded-full flex items-center justify-center shrink-0">
                      <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    Advanced AI features
                  </div>
                  <div className="flex items-center gap-3 text-sm text-palette-navy/80">
                    <div className="w-5 h-5 bg-gradient-to-r from-palette-navy to-palette-navy/80 rounded-full flex items-center justify-center shrink-0">
                      <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    Team collaboration & workflows
                  </div>
                </div>
                
                <div className="space-y-3">
                  <h4 className="font-semibold text-palette-navy text-sm">Features included:</h4>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span className="text-palette-navy/80">Unlimited accounts</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span className="text-palette-navy/80">Unlimited AI posts</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span className="text-palette-navy/80">Advanced analytics & reporting</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span className="text-palette-navy/80">Team collaboration tools</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span className="text-palette-navy/80">Dedicated account manager</span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span className="text-palette-navy/80">API access</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Trust Indicators */}
          <div className="text-center mb-20">
            <div className="flex flex-wrap items-center justify-center gap-8 text-palette-navy/70">
              <div className="flex items-center gap-2">
                <svg className="w-5 h-5 text-palette-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
                <span className="font-medium">30-day money-back guarantee</span>
              </div>
              <div className="flex items-center gap-2">
                <svg className="w-5 h-5 text-palette-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                <span className="font-medium">No setup fees</span>
              </div>
              <div className="flex items-center gap-2">
                <svg className="w-5 h-5 text-palette-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
                <span className="font-medium">Cancel anytime</span>
              </div>
            </div>
          </div>
        </Container>
      </section>

      {/* FAQ Section */}
      <section id="faq" className="py-20 bg-palette-cream relative">
        <Container>
          <div className="text-center mb-16 max-w-3xl mx-auto">
            <h2 className="text-4xl md:text-5xl font-extrabold text-palette-navy mb-4">
              Frequently Asked Questions
            </h2>
            <p className="mt-4 text-lg text-palette-navy/70">
              Everything you need to know about Antwork
            </p>
                </div>

          <div className="max-w-4xl mx-auto">
            <div className="space-y-4">
              {[
                {
                  question: "How does Antwork create content?",
                  answer: "Antwork uses advanced AI to analyze your brand voice, audience preferences, and trending news in your industry. It then generates engaging, contextually relevant posts that sound like you wrote them."
                },
                {
                  question: "Can I review posts before they go live?",
                  answer: "Absolutely! You can choose to auto-post or review every piece of content before it's published. You have full control over your social media presence."
                },
                {
                  question: "Which social media platforms are supported?",
                  answer: "Antwork currently supports X, LinkedIn, Facebook, and Threads. We're constantly adding more platforms based on user feedback."
                },
                {
                  question: "What happens to my data and accounts?",
                  answer: "Your data is encrypted and secure. We never share your information with third parties. You can disconnect accounts and delete your data anytime."
                },
                {
                  question: "Can I cancel my subscription anytime?",
                  answer: "Yes! No long-term contracts or commitments. Cancel anytime from your account settings, and you'll retain access until the end of your billing period."
                },
                {
                  question: "Do you offer a free trial?",
                  answer: "Yes! All paid plans come with a 14-day free trial. No credit card required to start with the free Starter plan."
                }
              ].map((faq, index) => (
                <Card key={index} className="bg-white border border-palette-gold/20 shadow-sm hover:shadow-md transition-all duration-200">
                  <CardHeader 
                    className="cursor-pointer hover:bg-palette-gold/5 transition-colors duration-200"
                    onClick={() => setOpenFAQ(openFAQ === index ? null : index)}
                  >
                    <CardTitle className="text-xl font-bold text-palette-navy flex items-center justify-between">
                      <div className="flex items-start gap-3">
                        <span className="text-palette-gold shrink-0">Q.</span>
                        <span>{faq.question}</span>
                      </div>
                      <svg 
                        className={`w-5 h-5 text-palette-gold transition-transform duration-200 ${openFAQ === index ? 'rotate-180' : ''}`}
                        fill="none" 
                        stroke="currentColor" 
                        viewBox="0 0 24 24"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </CardTitle>
              </CardHeader>
                  {openFAQ === index && (
                    <CardContent className="pt-0">
                      <p className="text-palette-navy/70 leading-relaxed pl-8">
                        {faq.answer}
                      </p>
              </CardContent>
                  )}
            </Card>
              ))}
            </div>
          </div>
        </Container>
      </section>

      {/* Final CTA
      <section id="get-started" className="py-20 bg-palette-navy relative overflow-hidden">
        <div className="absolute inset-0 animated-bg-gradient opacity-10"></div>
        <Container>
          <div className="max-w-4xl mx-auto text-center relative z-10">
            <h2 className="text-3xl md:text-5xl font-extrabold text-palette-cream mb-6">
              <span className="text-palette-gold">Ready to Transform Your Social Media?</span><br />Start Posting Smarter Today.
            </h2>
            <p className="mt-4 text-xl text-palette-cream/80 mb-10 max-w-2xl mx-auto">
              Join thousands of creators and businesses using Antwork to automate their social media with AI-powered content that engages and converts.
            </p>
            <Button 
              onClick={() => user ? router.push('/home') : router.push('/auth')}
              size="lg" 
              className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-semibold px-8 py-6 text-lg"
            >
              Start Free Trial
            </Button>
          </div>
        </Container>
      </section> */}

      <Footer />
    </main>
  );
} 