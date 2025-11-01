"use client";

import React, { useState } from "react";
import Image from 'next/image';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { StructuredData } from '@/components/seo/structured-data';
import { organizationStructuredData, softwareApplicationStructuredData, faqStructuredData } from '@/lib/seo';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

const Hero = ({ title, subtitle, children, className }: { title: React.ReactNode, subtitle?: string, children?: React.ReactNode, className?: string }) => (
  <section className={`min-h-screen flex flex-col items-center justify-center text-center ${className || ''}`}>
    <div className="w-full flex flex-col items-center justify-center px-4">
      <div className="mb-4 md:mb-8">{title}</div>
    {subtitle && <p className="text-lg md:text-xl mt-4">{subtitle}</p>}
    <div className="mt-4 md:mt-8">{children}</div>
    </div>
  </section>
);



export default function LandingPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [openFAQ, setOpenFAQ] = useState<number | null>(null);
  
  const faqs = [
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
      question: "Is there a free plan?",
      answer: "Yes! Our free plan lets you connect up to 3 social accounts with automated scheduling, content calendar, and AI generated content. No credit card required to get started."
    }
  ];
  
  return (
    <main>
      <div className="relative bg-palette-cream">
        
        <Header
          onSignIn={() => router.push('/login')}
        />
        
        <Hero
          title={
            <div className="flex flex-col space-y-4 md:space-y-6" id="hero">
              {/* Scattered Ants Decoration - Hidden on mobile */}
              <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
                <Image src="/logo.svg" alt="" width={40} height={40} className="absolute top-[10%] left-[15%] opacity-20 transform -rotate-12" />
                <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-15 transform rotate-45" />
                <Image src="/logo.svg" alt="" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-25 transform rotate-12" />
                <Image src="/logo.svg" alt="" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-20 transform -rotate-30" />
                <Image src="/logo.svg" alt="" width={45} height={45} className="absolute bottom-[15%] right-[25%] opacity-15 transform rotate-20" />
                <Image src="/logo.svg" alt="" width={28} height={28} className="absolute top-[60%] left-[25%] opacity-20 transform -rotate-15" />
                <Image src="/logo.svg" alt="" width={32} height={32} className="absolute top-[15%] left-[8%] opacity-15 transform rotate-60" />
                <Image src="/logo.svg" alt="" width={38} height={38} className="absolute bottom-[40%] right-[10%] opacity-25 transform -rotate-25" />
              </div>
              
              {/* Private Beta Badge */}
              <div className="flex justify-center mb-2 md:mb-4">
                <div className="relative group">
                  {/* Left pulsing ball animation */}
                  <div className="absolute -left-3 top-1/2 -translate-y-1/2">
                    <div className="relative">
                      <div className="w-2 h-2 bg-palette-gold rounded-full animate-pulse"></div>
                      <div className="absolute inset-0 w-2 h-2 bg-palette-gold rounded-full animate-ping opacity-75"></div>
                    </div>
                  </div>
                  
                  {/* Right pulsing ball animation */}
                  <div className="absolute -right-3 top-1/2 -translate-y-1/2">
                    <div className="relative">
                      <div className="w-2 h-2 bg-palette-gold rounded-full animate-pulse"></div>
                      <div className="absolute inset-0 w-2 h-2 bg-palette-gold rounded-full animate-ping opacity-75"></div>
                    </div>
                  </div>
                  
                  {/* Badge */}
                  <div className="bg-gradient-to-r from-palette-gold to-palette-gold/80 text-palette-navy px-4 py-1.5 rounded-full text-xs font-semibold shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-105 cursor-default relative z-10">
                    <span className="relative z-10">Private Beta</span>
                    {/* Shine effect */}
                    <div className="absolute inset-0 rounded-full bg-gradient-to-r from-transparent via-white/20 to-transparent transform -skew-x-12 group-hover:translate-x-full transition-transform duration-700"></div>
                  </div>
                  
                  {/* Shadow effect underneath */}
                  <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-3/4 h-1 bg-palette-gold/20 blur-sm rounded-full"></div>
                </div>
              </div>

              <h1 className="text-4xl sm:text-5xl md:text-7xl font-black text-black leading-tight animate-fadeIn relative z-10 px-4">
                Your Social Media,
                <br />
                On Antopilot
                </h1>
              <p className="text-base sm:text-lg md:text-2xl text-black/70 max-w-3xl mx-auto leading-relaxed font-medium relative z-10 px-4">
                While you focus on your business, our AI workforce creates, 
                schedules, and posts viral content around the clock.
                <br className="hidden sm:block" />
                <span className="text-black font-semibold">Zero effort. Maximum impact.</span>
              </p>
            </div>
          }
          subtitle=""
          className="relative z-20 bg-transparent"
        >
          <div className="flex flex-col items-center gap-3 md:gap-10 mt-4 md:mt-12">
            
            {/* Key Benefits - Streamlined List - Hidden on mobile */}
            <div className="hidden md:flex flex-col md:flex-row items-start md:items-center justify-center gap-3 md:gap-12 max-w-5xl mx-auto w-full">
              <div className="flex items-center gap-3 w-full md:w-auto">
                <div className="w-12 h-12 rounded-full bg-palette-gold/20 flex items-center justify-center flex-shrink-0">
                  <svg className="w-6 h-6 text-palette-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                    </svg>
                  </div>
                <div>
                  <p className="text-palette-navy font-semibold text-base md:text-lg">AI-Powered Content</p>
                  <p className="text-palette-navy/60 text-sm">Learns your brand voice</p>
                  </div>
            </div>

              <div className="flex items-center gap-3 w-full md:w-auto">
                <div className="w-12 h-12 rounded-full bg-palette-gold/20 flex items-center justify-center flex-shrink-0">
                  <svg className="w-6 h-6 text-palette-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
                </svg>
              </div>
                <div>
                  <p className="text-palette-navy font-semibold text-base md:text-lg">Real-Time News</p>
                  <p className="text-palette-navy/60 text-sm">Always relevant & timely</p>
                </div>
              </div>
              
              <div className="flex items-center gap-3 w-full md:w-auto">
                <div className="w-12 h-12 rounded-full bg-palette-gold/20 flex items-center justify-center flex-shrink-0">
                  <svg className="w-6 h-6 text-palette-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
              </div>
                <div>
                  <p className="text-palette-navy font-semibold text-base md:text-lg">Smart Scheduling</p>
                  <p className="text-palette-navy/60 text-sm">Peak engagement times</p>
                </div>
              </div>
            </div>

            {/* Prominent CTA Section */}
            <div className="mt-4 md:mt-8 flex flex-col items-center gap-3 md:gap-6 w-full max-w-2xl mx-auto">
              <Button 
                onClick={() => user ? router.push('/home') : router.push('/login')}
                size="lg" 
                className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-bold px-8 md:px-12 py-6 md:py-7 text-lg md:text-xl shadow-2xl hover:shadow-3xl hover:scale-105 transition-all duration-300 rounded-xl w-full md:w-auto"
              >
                Get Started Free
                <svg className="w-5 h-5 md:w-6 md:h-6 ml-2 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                </svg>
              </Button>
              
              
              <button 
                onClick={() => router.push('/pricing')}
                className="text-palette-navy/80 hover:text-palette-navy font-medium underline underline-offset-4 decoration-palette-gold/50 hover:decoration-palette-gold transition-colors text-sm md:text-base"
              >
                View pricing plans
              </button>
            </div>

            {/* Social Media Platform Icons - Prominent */}
            <div className="flex flex-col items-center gap-2 md:gap-6 mt-3 md:mt-8 pb-4 md:pb-0">
              <p className="text-palette-navy font-semibold text-base md:text-lg tracking-wide">Works With Your Platforms</p>
              <div className="flex flex-wrap justify-center gap-4 md:gap-6">
                {[
                  { name: "LinkedIn", logo: "/linkedin-logo.svg", isImage: true },
                  { name: "X", logo: "/x-logo.svg", isImage: true },
                  { name: "YouTube", logo: "/youtube-logo.svg", isImage: true },
                  { name: "Facebook", logo: "/facebook-logo.svg", isImage: true },
                  { name: "Threads", logo: "/threads-logo.webp", isImage: true },
                  { name: "Instagram", logo: "/instagram-logo.png", isImage: true },
                  { name: "Reddit", logo: "/reddit-logo.svg", isImage: true },
                  { name: "TikTok", logo: "/tiktok-logo.svg", isImage: true },
                  { name: "Pinterest", logo: "/pinterest-logo.svg", isImage: true }
                ].map((platform, index) => (
                  <div key={index} className="group flex flex-col items-center gap-2">
                    <div className="w-10 h-10 md:w-12 md:h-12 flex items-center justify-center group-hover:scale-110 transition-all duration-200">
                      <Image 
                        src={platform.logo} 
                        alt={platform.name} 
                        width={32} 
                        height={32} 
                        className="object-contain w-full h-full" 
                      />
                    </div>
                    <span className="text-xs md:text-sm font-medium text-palette-navy/70 group-hover:text-palette-navy transition-colors duration-200">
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
              {faqs.map((faq, index) => (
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
      
      {/* Structured Data for SEO */}
      <StructuredData data={[
        organizationStructuredData,
        softwareApplicationStructuredData,
        faqStructuredData(faqs)
      ]} />
    </main>
  );
} 