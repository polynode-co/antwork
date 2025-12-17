"use client";

import React, { useState } from "react";
import Image from 'next/image';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { StructuredData } from '@/components/seo/structured-data';
import { organizationStructuredData, softwareApplicationStructuredData, faqStructuredData } from '@/lib/seo';
import FounderSection from '@/components/landing/founder-section';
import ProductDemoSection from '@/components/landing/product-demo-section';
import SocialProofSection from '@/components/landing/social-proof-section';
import BenefitsSection from '@/components/landing/benefits-section';
import ComparisonSection from '@/components/landing/comparison-section';
import WebsiteInputCta from '@/components/landing/website-input-cta';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

const Hero = ({ title, subtitle, children, className }: { title: React.ReactNode, subtitle?: string, children?: React.ReactNode, className?: string }) => (
  <section className={`min-h-screen flex flex-col items-center justify-start text-center pt-32 md:pt-40 ${className || ''}`}>
    <div className="w-full flex flex-col items-center justify-center px-4">
      <div className="mb-3 md:mb-4">{title}</div>
    {subtitle && <p className="text-lg md:text-xl mt-4">{subtitle}</p>}
    <div className="mt-2 md:mt-4">{children}</div>
    </div>
  </section>
);



export default function LandingPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [openFAQ, setOpenFAQ] = useState<number | null>(null);
  
  const handleSignInClick = () => {
    router.push('/login');
  };
  
  const faqs = [
    // Risk/Objection FAQs First
    {
      question: "Will this actually sound like my brand?",
      answer: "Yes! Our AI learns your brand voice from your website—your mission, values, tone, and writing style. It then generates posts that match your authentic voice, not generic AI content. You can review and edit every post before it goes live to ensure it sounds exactly like you.",
      popular: true
    },
    {
      question: "Can I edit posts before they're published?",
      answer: "Absolutely! You have full control over your content. You can choose to auto-post or review every piece of content before it's published. Our review and approval workflow ensures you maintain complete control over your social media presence. Edit, approve, or reject any post with one click.",
      popular: true
    },
    {
      question: "What if my website isn't content-heavy?",
      answer: "No problem! Our AI works with any website—even simple landing pages. It extracts your brand identity, mission, and values from whatever content you have. You can also manually add brand information, and our AI will learn from your existing social posts if you connect accounts.",
      popular: true
    },
    {
      question: "Do I need to connect accounts immediately?",
      answer: "No! You can start by just entering your website URL. We'll extract your Brand DNA and show you sample posts. Connect your social accounts when you're ready to publish. You can even test the platform fully before connecting any accounts.",
    },
    {
      question: "Is there a free trial?",
      answer: "Yes! All users get 7 days of free trial when signing up. During your trial, you can access all features including connecting multiple social accounts, automated scheduling, content calendar, and AI-generated content. No credit card required to start.",
      popular: true
    },
    {
      question: "Can I cancel my subscription anytime?",
      answer: "Yes! No long-term contracts or commitments. Cancel anytime from your account settings, and you'll retain access until the end of your billing period. We believe in flexibility and transparency.",
      popular: true
    },
    // How it works FAQs
    {
      question: "How does automatic Brand DNA extraction work?",
      answer: "Simply provide your website URL, and our AI automatically extracts your brand identity (mission, values, tone of voice), target audience demographics, and builds a knowledge base from your website content. No manual data entry required—perfect for brands, agencies managing multiple clients, and startups running multiple SaaS products.",
    },
    {
      question: "Which social media platforms are supported?",
      answer: "Antwork supports 8+ major platforms including LinkedIn, X (Twitter), YouTube, Facebook, Threads, Instagram, TikTok, and Pinterest. All platforms can be managed from a single dashboard, making it easy to maintain a consistent presence across all your channels."
    },
    {
      question: "Is Antwork suitable for agencies managing multiple clients or startups running multiple SaaS products?",
      answer: "Absolutely! Antwork is built specifically for agencies and SaaS founders managing multiple products. You can manage unlimited brands in separate workspaces, automatically extract each brand's DNA from their website, and organize campaigns by brand. Perfect for scaling your agency's social media operations or managing social media for all your SaaS products from one platform."
    }
  ];
  
  return (
    <main>
      <div className="relative bg-palette-cream">
        
        <Header
          onSignIn={handleSignInClick}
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
              
              <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-black text-black leading-tight animate-fadeIn relative z-10 px-4 max-w-4xl mx-auto">
                Automatically turn your website into on-brand social content.
                </h1>
              <p className="text-base sm:text-lg md:text-2xl text-black/70 max-w-2xl mx-auto leading-relaxed font-medium relative z-10 px-4 mt-3 md:mt-4">
                Our AI learns your brand from your website, then generates and publishes authentic posts across every major platform — automatically.
              </p>
            </div>
          }
          subtitle=""
          className="relative z-20 bg-transparent"
        >
          <div className="flex flex-col items-center gap-2 md:gap-3 mt-1 md:mt-2">
            
            {/* Social Media Platform Icons - De-emphasized */}
            <div className="flex flex-col items-center gap-2 md:gap-3 mb-4 md:mb-6">
              <p className="text-palette-navy/70 font-normal text-xs md:text-sm tracking-wide">One brand voice. All major platforms</p>
              <div className="flex flex-wrap justify-center gap-3 md:gap-4">
                {[
                  { name: "LinkedIn", logo: "/linkedin-logo.svg", isImage: true },
                  { name: "X", logo: "/x-logo.svg", isImage: true },
                  { name: "YouTube", logo: "/youtube-logo.svg", isImage: true },
                  { name: "Facebook", logo: "/facebook-logo.svg", isImage: true },
                  { name: "Threads", logo: "/threads-logo.webp", isImage: true },
                  { name: "Instagram", logo: "/instagram-logo.png", isImage: true },
                  { name: "TikTok", logo: "/tiktok-logo.svg", isImage: true },
                  { name: "Pinterest", logo: "/pinterest-logo.svg", isImage: true },
                ].map((platform, index) => (
                  <div key={index} className="group flex flex-col items-center gap-1">
                    <div className="w-10 h-10 md:w-12 md:h-12 flex items-center justify-center group-hover:scale-110 transition-all duration-200">
                      <Image 
                        src={platform.logo} 
                        alt={platform.name} 
                        width={40} 
                        height={40} 
                        className="object-contain w-full h-full transition-all duration-200" 
                      />
                    </div>
                    <span className="text-xs font-normal text-palette-navy/70 transition-colors duration-200">
                      {platform.name}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Website Input Section - Primary CTA */}
            <WebsiteInputCta />

            {/* Secondary CTA Section */}
            <div className="mt-6 md:mt-8 flex flex-col items-center gap-2 w-full max-w-2xl mx-auto">
              <Button
                onClick={() => {
                  const element = document.getElementById('product-demo');
                  if (element) {
                    element.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }
                }}
                variant="ghost"
                className="text-palette-navy/70 hover:text-palette-navy font-medium text-sm md:text-base underline underline-offset-4 decoration-palette-navy/30 hover:decoration-palette-navy transition-colors"
              >
                Watch 60-Second Demo
                <svg className="w-4 h-4 ml-2 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
              </Button>
            </div>
            
          </div>
        </Hero>
      </div>

      {/* Product Demo Section */}
      <ProductDemoSection />

      {/* Social Proof Section */}
      <SocialProofSection />

      {/* How It Works Section */}
      <section id="how-it-works" className="py-24 md:py-32 bg-palette-cream relative overflow-hidden">
        {/* Enhanced Background decoration */}
        <div className="absolute inset-0 pointer-events-none">
                <div className="absolute top-20 left-10 w-72 h-72 bg-palette-blue/10 rounded-full blur-3xl animate-pulse"></div>
                <div className="absolute bottom-20 right-10 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl animate-pulse delay-1000"></div>
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-palette-blue/5 rounded-full blur-3xl"></div>
        </div>

        <Container>
          <div className="text-center mb-16 md:mb-24 max-w-3xl mx-auto relative z-10">
            <div className="inline-block mb-4 animate-fade-in-up">
              <span className="bg-gradient-to-r from-palette-blue/20 to-palette-blue/10 text-palette-navy px-5 py-2.5 rounded-full text-sm font-semibold border border-palette-blue/30 shadow-sm">
                Simple & Powerful
              </span>
            </div>
            <h2 className="text-4xl sm:text-5xl md:text-6xl font-black text-black mb-6 leading-tight animate-fade-in-up">
              How It Works
            </h2>
            <p className="text-lg md:text-xl text-palette-navy/70 animate-fade-in-up">
              From setup to automation in <span className="text-black font-bold">three simple steps</span>
            </p>
          </div>
          
          <div className="max-w-7xl mx-auto relative z-10">
            {/* Steps Container */}
            <div className="relative">
              {/* Enhanced Flowing connector path - desktop only */}
              <div className="hidden lg:block absolute top-1/3 left-0 right-0 h-24 pointer-events-none">
                <svg className="w-full h-full" viewBox="0 0 1200 100" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none">
                  <path 
                    d="M0 50 Q 300 20, 600 50 T 1200 50" 
                    stroke="url(#flowGradient)" 
                    strokeWidth="4" 
                    strokeDasharray="12 8"
                    className="animate-dash"
                    style={{ filter: 'drop-shadow(0 0 8px rgba(212, 175, 55, 0.3))' }}
                  />
                  <defs>
                    <linearGradient id="flowGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#FF6D1F" stopOpacity="0.4" />
                      <stop offset="50%" stopColor="#F5E7C6" stopOpacity="0.6" />
                      <stop offset="100%" stopColor="#FF6D1F" stopOpacity="0.4" />
                    </linearGradient>
                  </defs>
                </svg>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 lg:gap-6">
                {/* Step 1 */}
                <div className="group relative animate-fade-in-up">
                  <div className="bg-white border-2 border-palette-blue/20 rounded-3xl p-8 md:p-10 shadow-xl hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-3 hover:border-palette-blue/40 relative overflow-hidden">
                    {/* Glowing effect on hover */}
                    <div className="absolute inset-0 bg-gradient-to-br from-palette-blue/0 via-palette-blue/0 to-palette-blue/0 group-hover:from-palette-blue/5 group-hover:via-palette-blue/0 group-hover:to-palette-navy/5 transition-all duration-500 pointer-events-none"></div>
                    
                    {/* Icon Container */}
                    <div className="relative mb-6 z-10">
                      <div className="relative w-28 h-28 mx-auto">
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-blue via-palette-blue/90 to-palette-blue rounded-2xl shadow-2xl group-hover:scale-110 transition-transform duration-500 rotate-3 group-hover:rotate-6"></div>
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-blue/80 to-palette-blue rounded-2xl flex items-center justify-center">
                          <svg className="w-14 h-14 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                          </svg>
                        </div>
                        {/* Animated ring */}
                        <div className="absolute -inset-2 border-2 border-palette-blue/30 rounded-2xl group-hover:border-palette-blue/60 group-hover:scale-110 transition-all duration-500 animate-pulse"></div>
                      </div>
                      <div className="absolute -top-2 -right-2 w-12 h-12 bg-gradient-to-br from-palette-blue to-palette-blue/80 rounded-full flex items-center justify-center text-white font-bold text-xl shadow-xl ring-4 ring-white z-20 group-hover:scale-110 transition-transform duration-300">
                        1
                      </div>
                    </div>
                    
                    <h3 className="text-2xl md:text-3xl font-bold text-palette-navy mb-4 text-center z-10 relative">
                      Publish Everywhere Automatically
                    </h3>
                    
                    <p className="text-palette-navy/70 leading-relaxed text-center mb-6 text-base md:text-lg z-10 relative">
                      Link your social media accounts in seconds. Support for LinkedIn, X, Facebook, Threads, YouTube, Instagram, TikTok, and Pinterest—all in one place.
                    </p>

                    {/* Feature highlights */}
                    <div className="space-y-3 z-10 relative">
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-navy/80 group/item hover:text-palette-navy transition-colors">
                        <div className="w-2 h-2 bg-palette-navy rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>One-click OAuth integration</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-navy/80 group/item hover:text-palette-navy transition-colors">
                        <div className="w-2 h-2 bg-palette-navy rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>Secure & encrypted connections</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-navy/80 group/item hover:text-palette-navy transition-colors">
                        <div className="w-2 h-2 bg-palette-navy rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>8+ platforms supported</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Step 2 */}
                <div className="group relative lg:mt-12 animate-fade-in-up delay-200" style={{ animationDelay: '0.2s' }}>
                  <div className="bg-white border-2 border-palette-blue/20 rounded-3xl p-8 md:p-10 shadow-xl hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-3 hover:border-palette-blue/40 relative overflow-hidden">
                    {/* Glowing effect on hover */}
                    <div className="absolute inset-0 bg-gradient-to-br from-palette-blue/0 via-palette-blue/0 to-palette-blue/0 group-hover:from-palette-blue/5 group-hover:via-palette-blue/5 group-hover:to-palette-blue/5 transition-all duration-500 pointer-events-none"></div>
                    
                    {/* Icon Container */}
                    <div className="relative mb-6 z-10">
                      <div className="relative w-28 h-28 mx-auto">
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-blue via-palette-blue/90 to-palette-blue rounded-2xl shadow-2xl group-hover:scale-110 transition-transform duration-500 -rotate-3 group-hover:-rotate-6"></div>
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-blue/80 to-palette-blue rounded-2xl flex items-center justify-center">
                          <svg className="w-14 h-14 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                          </svg>
                        </div>
                        {/* Animated ring */}
                        <div className="absolute -inset-2 border-2 border-palette-blue/30 rounded-2xl group-hover:border-palette-blue/60 group-hover:scale-110 transition-all duration-500 animate-pulse"></div>
                      </div>
                      <div className="absolute -top-2 -right-2 w-12 h-12 bg-gradient-to-br from-palette-blue to-palette-blue/80 rounded-full flex items-center justify-center text-white font-bold text-xl shadow-xl ring-4 ring-white z-20 group-hover:scale-110 transition-transform duration-300">
                        2
                      </div>
                    </div>
                    
                    <h3 className="text-2xl md:text-3xl font-bold text-palette-navy mb-4 text-center z-10 relative">
                      Sound Like Your Brand Instantly
                    </h3>
                    
                    <p className="text-palette-navy/70 leading-relaxed text-center mb-6 text-base md:text-lg z-10 relative">
                      Simply provide your website URL. Our AI automatically extracts your brand identity, target audience, and knowledge base—no manual data entry required. Perfect for brands, agencies managing multiple clients, and startups running multiple SaaS products.
                    </p>

                    {/* Feature highlights */}
                    <div className="space-y-3 z-10 relative">
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-navy/80 group/item hover:text-palette-navy transition-colors">
                        <div className="w-2 h-2 bg-palette-navy rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>Automatic brand identity extraction</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-navy/80 group/item hover:text-palette-navy transition-colors">
                        <div className="w-2 h-2 bg-palette-navy rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>Target audience auto-detection</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-navy/80 group/item hover:text-palette-navy transition-colors">
                        <div className="w-2 h-2 bg-palette-navy rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>Knowledge base from website content</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Step 3 */}
                <div className="group relative animate-fade-in-up delay-400" style={{ animationDelay: '0.4s' }}>
                  <div className="bg-white border-2 border-palette-blue/20 rounded-3xl p-8 md:p-10 shadow-xl hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-3 hover:border-palette-blue/40 relative overflow-hidden">
                    {/* Glowing effect on hover */}
                    <div className="absolute inset-0 bg-gradient-to-br from-palette-navy/0 via-palette-blue/0 to-palette-navy/0 group-hover:from-palette-navy/5 group-hover:via-palette-blue/5 group-hover:to-palette-navy/5 transition-all duration-500 pointer-events-none"></div>
                    
                    {/* Icon Container */}
                    <div className="relative mb-6 z-10">
                      <div className="relative w-28 h-28 mx-auto">
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-navy via-palette-navy/90 to-palette-blue rounded-2xl shadow-2xl group-hover:scale-110 transition-transform duration-500 rotate-3 group-hover:rotate-6"></div>
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-navy/80 to-palette-blue rounded-2xl flex items-center justify-center">
                          <svg className="w-14 h-14 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M13 10V3L4 14h7v7l9-11h-7z" />
                          </svg>
                        </div>
                        {/* Animated ring */}
                        <div className="absolute -inset-2 border-2 border-palette-navy/30 rounded-2xl group-hover:border-palette-navy/60 group-hover:scale-110 transition-all duration-500 animate-pulse"></div>
                      </div>
                      <div className="absolute -top-2 -right-2 w-12 h-12 bg-gradient-to-br from-palette-navy to-palette-navy/80 rounded-full flex items-center justify-center text-white font-bold text-xl shadow-xl ring-4 ring-white z-20 group-hover:scale-110 transition-transform duration-300">
                        3
                      </div>
                    </div>
                    
                    <h3 className="text-2xl md:text-3xl font-bold text-palette-navy mb-4 text-center z-10 relative">
                      Daily Posts Without Writing
                    </h3>
                    
                    <p className="text-palette-navy/70 leading-relaxed text-center mb-6 text-base md:text-lg z-10 relative">
                      Create campaigns with AI auto-generation. Our AI creates personalized posts based on your Brand DNA, schedules them automatically, and lets you review before publishing.
                    </p>

                    {/* Feature highlights */}
                    <div className="space-y-3 z-10 relative">
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-navy/80 group/item hover:text-palette-navy transition-colors">
                        <div className="w-2 h-2 bg-palette-navy rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>AI auto-generation</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-navy/80 group/item hover:text-palette-navy transition-colors">
                        <div className="w-2 h-2 bg-palette-navy rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>Review & approve workflow</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-navy/80 group/item hover:text-palette-navy transition-colors">
                        <div className="w-2 h-2 bg-palette-navy rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>Smart scheduling & publishing</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

          </div>
        </Container>
      </section>

      {/* Features Section - Audience Segmented */}
      <section id="features" className="py-24 md:py-32 bg-palette-cream relative overflow-hidden">
        {/* Enhanced Background decoration */}
        <div className="absolute inset-0 pointer-events-none">
                <div className="absolute top-20 left-10 w-72 h-72 bg-palette-blue/10 rounded-full blur-3xl animate-pulse"></div>
                <div className="absolute bottom-20 right-10 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl animate-pulse delay-1000"></div>
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-palette-blue/5 rounded-full blur-3xl"></div>
        </div>

        <Container>
          <div className="text-center mb-16 md:mb-20 max-w-3xl mx-auto relative z-10">
            <div className="inline-block mb-4 animate-fade-in-up">
              <span className="bg-gradient-to-r from-palette-blue/20 to-palette-blue/10 text-palette-navy px-5 py-2.5 rounded-full text-sm font-semibold border border-palette-blue/30 shadow-sm">
                Built for You
              </span>
            </div>
            <h2 className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-navy mb-6 leading-tight animate-fade-in-up">
              Scale Your Social Media
            </h2>
            <p className="text-lg md:text-xl text-palette-navy/70 animate-fade-in-up">
              Automatically extract brand DNA from websites. Manage multiple brands and SaaS products. Create authentic content at scale.
            </p>
          </div>

          <div className="max-w-6xl mx-auto relative z-10">
            <Tabs defaultValue="brands" className="w-full">
              <TabsList className="grid w-full grid-cols-3 mb-12 bg-white/60 backdrop-blur-sm p-1 rounded-xl border border-palette-blue/20 shadow-lg">
                <TabsTrigger value="brands" className="data-[state=active]:bg-palette-orange data-[state=active]:text-white text-palette-navy font-semibold rounded-lg transition-all">
                  For Brands
                </TabsTrigger>
                <TabsTrigger value="agencies" className="data-[state=active]:bg-palette-orange data-[state=active]:text-white text-palette-navy font-semibold rounded-lg transition-all">
                  For Agencies
                </TabsTrigger>
                <TabsTrigger value="saas" className="data-[state=active]:bg-palette-orange data-[state=active]:text-white text-palette-navy font-semibold rounded-lg transition-all">
                  For SaaS Founders
                </TabsTrigger>
              </TabsList>

              <TabsContent value="brands" className="mt-8">
                <div className="bg-white rounded-3xl p-8 md:p-12 shadow-xl border-2 border-palette-blue/20">
                  <div className="text-center mb-8">
                    <h3 className="text-3xl md:text-4xl font-bold text-palette-navy mb-4">
                      Stay consistent without hiring a social team
                    </h3>
                    <p className="text-lg text-palette-navy/70 mb-6">
                      Automatically generate daily posts that sound exactly like your brand
                    </p>
                    <div className="inline-flex items-center gap-2 bg-palette-orange/10 text-palette-navy px-4 py-2 rounded-full text-sm font-semibold">
                      <span className="text-2xl font-bold text-palette-orange">6-10 hours</span>
                      <span>saved per week</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div className="text-center p-6 bg-palette-cream/50 rounded-2xl">
                      <div className="text-3xl font-bold text-palette-orange mb-2">100%</div>
                      <div className="text-palette-navy font-medium">Brand Consistency</div>
                    </div>
                    <div className="text-center p-6 bg-palette-cream/50 rounded-2xl">
                      <div className="text-3xl font-bold text-palette-orange mb-2">5 min</div>
                      <div className="text-palette-navy font-medium">Setup Time</div>
                    </div>
                    <div className="text-center p-6 bg-palette-cream/50 rounded-2xl">
                      <div className="text-3xl font-bold text-palette-orange mb-2">Daily</div>
                      <div className="text-palette-navy font-medium">Auto-Posts</div>
                    </div>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="agencies" className="mt-8">
                <div className="bg-white rounded-3xl p-8 md:p-12 shadow-xl border-2 border-palette-blue/20">
                  <div className="text-center mb-8">
                    <h3 className="text-3xl md:text-4xl font-bold text-palette-navy mb-4">
                      Manage 10–50 clients without hiring more writers
                    </h3>
                    <p className="text-lg text-palette-navy/70 mb-6">
                      Auto-extract each client&apos;s brand DNA and scale your operations
                    </p>
                    <div className="inline-flex items-center gap-2 bg-palette-orange/10 text-palette-navy px-4 py-2 rounded-full text-sm font-semibold">
                      <span className="text-2xl font-bold text-palette-orange">6-10 hours</span>
                      <span>saved per client per week</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div className="text-center p-6 bg-palette-cream/50 rounded-2xl">
                      <div className="text-3xl font-bold text-palette-orange mb-2">Unlimited</div>
                      <div className="text-palette-navy font-medium">Brands/Clients</div>
                    </div>
                    <div className="text-center p-6 bg-palette-cream/50 rounded-2xl">
                      <div className="text-3xl font-bold text-palette-orange mb-2">Auto</div>
                      <div className="text-palette-navy font-medium">Brand DNA Extraction</div>
                    </div>
                    <div className="text-center p-6 bg-palette-cream/50 rounded-2xl">
                      <div className="text-3xl font-bold text-palette-orange mb-2">1 Platform</div>
                      <div className="text-palette-navy font-medium">All Clients</div>
                    </div>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="saas" className="mt-8">
                <div className="bg-white rounded-3xl p-8 md:p-12 shadow-xl border-2 border-palette-blue/20">
                  <div className="text-center mb-8">
                    <h3 className="text-3xl md:text-4xl font-bold text-palette-navy mb-4">
                      Turn product docs & blog posts into daily content
                    </h3>
                    <p className="text-lg text-palette-navy/70 mb-6">
                      Manage social media for all your SaaS products from one dashboard
                    </p>
                    <div className="inline-flex items-center gap-2 bg-palette-orange/10 text-palette-navy px-4 py-2 rounded-full text-sm font-semibold">
                      <span className="text-2xl font-bold text-palette-orange">Multi-Product</span>
                      <span>management</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div className="text-center p-6 bg-palette-cream/50 rounded-2xl">
                      <div className="text-3xl font-bold text-palette-orange mb-2">All Products</div>
                      <div className="text-palette-navy font-medium">One Dashboard</div>
                    </div>
                    <div className="text-center p-6 bg-palette-cream/50 rounded-2xl">
                      <div className="text-3xl font-bold text-palette-orange mb-2">Auto</div>
                      <div className="text-palette-navy font-medium">Content from Docs</div>
                    </div>
                    <div className="text-center p-6 bg-palette-cream/50 rounded-2xl">
                      <div className="text-3xl font-bold text-palette-orange mb-2">Consistent</div>
                      <div className="text-palette-navy font-medium">Brand Voice</div>
                    </div>
                  </div>
                </div>
              </TabsContent>
            </Tabs>

            {/* Outcome Clusters */}
            <div className="mt-16 grid grid-cols-1 md:grid-cols-3 gap-8">
              {/* Consistency Cluster */}
              <div className="bg-white rounded-2xl p-8 border-2 border-palette-blue/20 shadow-lg">
                <h3 className="text-2xl font-bold text-palette-navy mb-4 text-center">Consistency</h3>
                <ul className="space-y-3 text-palette-navy/70">
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>Brand voice learning</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>Auto-extract Brand DNA</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>Platform-specific formatting</span>
                  </li>
                </ul>
              </div>

              {/* Speed Cluster */}
              <div className="bg-white rounded-2xl p-8 border-2 border-palette-blue/20 shadow-lg">
                <h3 className="text-2xl font-bold text-palette-navy mb-4 text-center">Speed</h3>
                <ul className="space-y-3 text-palette-navy/70">
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>5-minute setup</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>AI auto-generation</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>Smart scheduling</span>
                  </li>
                </ul>
              </div>

              {/* Control Cluster */}
              <div className="bg-white rounded-2xl p-8 border-2 border-palette-blue/20 shadow-lg">
                <h3 className="text-2xl font-bold text-palette-navy mb-4 text-center">Control</h3>
                <ul className="space-y-3 text-palette-navy/70">
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>Review & approval</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>Edit before publishing</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>Multi-brand workspaces</span>
                  </li>
                </ul>
              </div>
            </div>

            {/* CTA at bottom of features */}
            <div className="mt-16 text-center">
              <Button
                onClick={() => {
                  if (user) {
                    router.push('/home');
                  } else {
                    router.push('/login');
                  }
                }}
                size="lg"
                className="bg-gradient-to-r from-palette-blue to-palette-blue/80 hover:from-palette-blue/90 hover:to-palette-blue/70 text-white font-bold px-8 py-6 text-lg shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 rounded-xl"
              >
                Start Using All Features Free
                <svg className="w-5 h-5 ml-2 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                </svg>
              </Button>
            </div>
          </div>
        </Container>
      </section>

      {/* Benefits Section */}
      <BenefitsSection />

      {/* Comparison Section */}
      <ComparisonSection />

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
                <Card 
                  key={index} 
                  data-faq-card
                  data-faq-open={openFAQ === index ? 'true' : 'false'}
                  className={`bg-white border ${faq.popular ? 'border-palette-blue/40 shadow-md' : 'border-palette-blue/20 shadow-sm'} hover:shadow-lg transition-all duration-200`}
                >
                  <CardHeader 
                    className="cursor-pointer hover:bg-palette-blue/5 transition-colors duration-200"
                    onClick={() => setOpenFAQ(openFAQ === index ? null : index)}
                  >
                    <CardTitle className="text-xl font-bold text-palette-navy flex items-center justify-between">
                      <div className="flex items-start gap-3 flex-1">
                        <span className="text-palette-blue shrink-0">Q.</span>
                        <div className="flex items-center gap-2 flex-1">
                          <span>{faq.question}</span>
                          {faq.popular && (
                            <span className="bg-palette-blue/20 text-palette-navy px-2 py-0.5 rounded-full text-xs font-semibold">
                              Popular
                            </span>
                          )}
                        </div>
                      </div>
                      <svg 
                        className={`w-5 h-5 text-palette-blue transition-transform duration-200 flex-shrink-0 ${openFAQ === index ? 'rotate-180' : ''}`}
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

      {/* Founder Section */}
      {/* Final CTA
      <section id="get-started" className="py-20 bg-palette-navy relative overflow-hidden">
        <div className="absolute inset-0 animated-bg-gradient opacity-10"></div>
        <Container>
          <div className="max-w-4xl mx-auto text-center relative z-10">
            <h2 className="text-3xl md:text-5xl font-extrabold text-palette-cream mb-6">
              <span className="text-palette-blue">Ready to Transform Your Social Media?</span><br />Start Posting Smarter Today.
            </h2>
            <p className="mt-4 text-xl text-palette-cream/80 mb-10 max-w-2xl mx-auto">
              Join thousands of creators and businesses using Antwork to automate their social media with AI-powered content that engages and converts.
            </p>
            <Button 
              onClick={() => user ? router.push('/home') : router.push('/auth')}
              size="lg" 
              className="bg-palette-navy hover:bg-palette-navy/90 text-white font-semibold px-8 py-6 text-lg"
            >
              Start Free Trial
            </Button>
          </div>
        </Container>
      </section> */}

      {/* Founder Section */}
      <FounderSection />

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