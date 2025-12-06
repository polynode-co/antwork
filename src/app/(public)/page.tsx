"use client";

import React, { useState } from "react";
import Image from 'next/image';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Sparkles, Calendar, Users, Shield, Globe, FileText } from 'lucide-react';
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { StructuredData } from '@/components/seo/structured-data';
import { organizationStructuredData, softwareApplicationStructuredData, faqStructuredData } from '@/lib/seo';
import FounderSection from '@/components/landing/founder-section';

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
  
  const handleSignInClick = () => {
    router.push('/login');
  };
  
  const faqs = [
    {
      question: "How does Antwork create content?",
      answer: "Antwork uses advanced AI to analyze your Brand DNA (mission, values, target audience, and tone of voice), along with real-time industry news and trends. It then generates engaging, contextually relevant posts that perfectly match your brand voice and resonate with your audience."
    },
    {
      question: "Can I review posts before they go live?",
      answer: "Absolutely! You have full control over your content. You can choose to auto-post or review every piece of content before it's published. Our review and approval workflow ensures you maintain complete control over your social media presence."
    },
    {
      question: "Which social media platforms are supported?",
      answer: "Antwork supports 9+ major platforms including LinkedIn, X (Twitter), YouTube, Facebook, Threads, Instagram, Reddit, TikTok, and Pinterest. All platforms can be managed from a single dashboard, making it easy to maintain a consistent presence across all your channels."
    },
    {
      question: "What is Brand DNA and why do I need it?",
      answer: "Brand DNA is your brand's unique identity profile that includes your mission, values, target audience, and tone of voice. By completing your Brand DNA, our AI learns your brand's personality and generates content that sounds authentically like you. It's the foundation that makes all AI-generated content personalized to your brand."
    },
    {
      question: "How does the AI auto-generation work?",
      answer: "Once you've set up your Brand DNA and connected your accounts, you can create campaigns with AI auto-generation enabled. Our AI analyzes your brand voice, current industry trends, and your audience preferences to automatically generate multiple post variations. You can then review, edit, and approve posts before they're scheduled and published."
    },
    {
      question: "What happens to my data and accounts?",
      answer: "Your data is encrypted and secure. We never share your information with third parties. You maintain full control—you can disconnect accounts, delete your data, or export your content anytime. We're committed to your privacy and data security."
    },
    {
      question: "Can I cancel my subscription anytime?",
      answer: "Yes! No long-term contracts or commitments. Cancel anytime from your account settings, and you'll retain access until the end of your billing period. We believe in flexibility and transparency."
    },
    {
      question: "Is there a free plan?",
      answer: "Yes! Our free plan lets you connect up to 3 social accounts with automated scheduling, content calendar, and AI-generated content. No credit card required to get started. Perfect for trying out Antwork and seeing how it can transform your social media workflow."
    },
    {
      question: "How does scheduling work?",
      answer: "Antwork uses smart scheduling to post your content at optimal times for maximum engagement. You can set your preferred posting times, or let our AI automatically schedule posts based on when your audience is most active. All posts are queued in your content calendar for easy review and management."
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
                  { name: "Pinterest", logo: "/pinterest-logo.svg", isImage: true },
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

            {/* Prominent CTA Section */}
            <div className="mt-4 md:mt-8 flex flex-col items-center gap-3 md:gap-6 w-full max-w-2xl mx-auto">
              <Button 
                onClick={() => {
                  if (user) {
                    router.push('/home');
                  } else {
                    router.push('/login');
                  }
                }}
                size="lg" 
                className="bg-palette-navy hover:bg-palette-navy/90 text-white font-bold px-8 md:px-12 py-6 md:py-7 text-lg md:text-xl shadow-2xl hover:shadow-3xl hover:scale-105 transition-all duration-300 rounded-xl w-full md:w-auto"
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
            
          </div>
        </Hero>
      </div>

      {/* How It Works Section */}
      <section id="how-it-works" className="py-24 md:py-32 bg-palette-cream relative overflow-hidden">
        {/* Enhanced Background decoration */}
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-20 left-10 w-72 h-72 bg-palette-gold/10 rounded-full blur-3xl animate-pulse"></div>
          <div className="absolute bottom-20 right-10 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl animate-pulse delay-1000"></div>
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-palette-gold/5 rounded-full blur-3xl"></div>
        </div>

        <Container>
          <div className="text-center mb-16 md:mb-24 max-w-3xl mx-auto relative z-10">
            <div className="inline-block mb-4 animate-fade-in-up">
              <span className="bg-gradient-to-r from-palette-gold/20 to-palette-gold/10 text-palette-navy px-5 py-2.5 rounded-full text-sm font-semibold border border-palette-gold/30 shadow-sm">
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
                      <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.4" />
                      <stop offset="50%" stopColor="#4A90E2" stopOpacity="0.6" />
                      <stop offset="100%" stopColor="#D4AF37" stopOpacity="0.4" />
                    </linearGradient>
                  </defs>
                </svg>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 lg:gap-6">
                {/* Step 1 */}
                <div className="group relative animate-fade-in-up">
                  <div className="bg-white border-2 border-palette-gold/20 rounded-3xl p-8 md:p-10 shadow-xl hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-3 hover:border-palette-gold/40 relative overflow-hidden">
                    {/* Glowing effect on hover */}
                    <div className="absolute inset-0 bg-gradient-to-br from-palette-gold/0 via-palette-gold/0 to-palette-gold/0 group-hover:from-palette-gold/5 group-hover:via-palette-gold/0 group-hover:to-palette-blue/5 transition-all duration-500 pointer-events-none"></div>
                    
                    {/* Icon Container */}
                    <div className="relative mb-6 z-10">
                      <div className="relative w-28 h-28 mx-auto">
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-blue via-palette-blue/90 to-palette-gold rounded-2xl shadow-2xl group-hover:scale-110 transition-transform duration-500 rotate-3 group-hover:rotate-6"></div>
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-blue/80 to-palette-gold rounded-2xl flex items-center justify-center">
                          <svg className="w-14 h-14 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                          </svg>
                        </div>
                        {/* Animated ring */}
                        <div className="absolute -inset-2 border-2 border-palette-gold/30 rounded-2xl group-hover:border-palette-gold/60 group-hover:scale-110 transition-all duration-500 animate-pulse"></div>
                      </div>
                      <div className="absolute -top-2 -right-2 w-12 h-12 bg-gradient-to-br from-palette-gold to-palette-gold/80 rounded-full flex items-center justify-center text-white font-bold text-xl shadow-xl ring-4 ring-white z-20 group-hover:scale-110 transition-transform duration-300">
                        1
                      </div>
                    </div>
                    
                    <h3 className="text-2xl md:text-3xl font-bold text-palette-navy mb-4 text-center z-10 relative">
                      Connect Your Accounts
                    </h3>
                    
                    <p className="text-palette-navy/70 leading-relaxed text-center mb-6 text-base md:text-lg z-10 relative">
                      Link your social media accounts in seconds. Support for LinkedIn, X, Facebook, Threads, YouTube, Instagram, Reddit, TikTok, and Pinterest—all in one place.
                    </p>

                    {/* Feature highlights */}
                    <div className="space-y-3 z-10 relative">
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-navy/80 group/item hover:text-palette-navy transition-colors">
                        <div className="w-2 h-2 bg-palette-gold rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>One-click OAuth integration</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-navy/80 group/item hover:text-palette-navy transition-colors">
                        <div className="w-2 h-2 bg-palette-gold rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>Secure & encrypted connections</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-navy/80 group/item hover:text-palette-navy transition-colors">
                        <div className="w-2 h-2 bg-palette-gold rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>9+ platforms supported</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Step 2 */}
                <div className="group relative lg:mt-12 animate-fade-in-up delay-200" style={{ animationDelay: '0.2s' }}>
                  <div className="bg-white border-2 border-palette-gold/20 rounded-3xl p-8 md:p-10 shadow-xl hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-3 hover:border-palette-gold/40 relative overflow-hidden">
                    {/* Glowing effect on hover */}
                    <div className="absolute inset-0 bg-gradient-to-br from-palette-gold/0 via-palette-blue/0 to-palette-gold/0 group-hover:from-palette-blue/5 group-hover:via-palette-gold/5 group-hover:to-palette-blue/5 transition-all duration-500 pointer-events-none"></div>
                    
                    {/* Icon Container */}
                    <div className="relative mb-6 z-10">
                      <div className="relative w-28 h-28 mx-auto">
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-gold via-palette-gold/90 to-palette-blue rounded-2xl shadow-2xl group-hover:scale-110 transition-transform duration-500 -rotate-3 group-hover:-rotate-6"></div>
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-gold/80 to-palette-blue rounded-2xl flex items-center justify-center">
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
                      Complete Your Brand DNA
                    </h3>
                    
                    <p className="text-palette-navy/70 leading-relaxed text-center mb-6 text-base md:text-lg z-10 relative">
                      Build your Brand DNA with mission, values, target audience, and tone of voice. Our AI learns your unique brand identity to generate personalized content.
                    </p>

                    {/* Feature highlights */}
                    <div className="space-y-3 z-10 relative">
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-navy/80 group/item hover:text-palette-navy transition-colors">
                        <div className="w-2 h-2 bg-palette-blue rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>Brand voice & personality</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-navy/80 group/item hover:text-palette-navy transition-colors">
                        <div className="w-2 h-2 bg-palette-blue rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>Audience & key messages</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-navy/80 group/item hover:text-palette-navy transition-colors">
                        <div className="w-2 h-2 bg-palette-blue rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>AI-powered RAG learning</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Step 3 */}
                <div className="group relative animate-fade-in-up delay-400" style={{ animationDelay: '0.4s' }}>
                  <div className="bg-white border-2 border-palette-gold/20 rounded-3xl p-8 md:p-10 shadow-xl hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-3 hover:border-palette-gold/40 relative overflow-hidden">
                    {/* Glowing effect on hover */}
                    <div className="absolute inset-0 bg-gradient-to-br from-palette-navy/0 via-palette-gold/0 to-palette-navy/0 group-hover:from-palette-navy/5 group-hover:via-palette-gold/5 group-hover:to-palette-navy/5 transition-all duration-500 pointer-events-none"></div>
                    
                    {/* Icon Container */}
                    <div className="relative mb-6 z-10">
                      <div className="relative w-28 h-28 mx-auto">
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-navy via-palette-navy/90 to-palette-gold rounded-2xl shadow-2xl group-hover:scale-110 transition-transform duration-500 rotate-3 group-hover:rotate-6"></div>
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-navy/80 to-palette-gold rounded-2xl flex items-center justify-center">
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
                      Create & Automate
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

            {/* Enhanced Bottom CTA */}
            <div className="mt-16 md:mt-20 text-center">
              <Button
                onClick={() => {
                  if (user) {
                    router.push('/home');
                  } else {
                    router.push('/login');
                  }
                }}
                className="inline-flex items-center gap-4 bg-white/90 backdrop-blur-md border-2 border-palette-gold/40 rounded-full px-8 py-5 shadow-xl hover:shadow-2xl hover:border-palette-gold/60 transition-all duration-300 hover:scale-105 group"
              >
                <div className="flex -space-x-2">
                  <div className="w-10 h-10 bg-gradient-to-br from-palette-gold to-palette-blue rounded-full border-2 border-white shadow-lg group-hover:scale-110 transition-transform"></div>
                  <div className="w-10 h-10 bg-gradient-to-br from-palette-blue to-palette-navy rounded-full border-2 border-white shadow-lg group-hover:scale-110 transition-transform delay-75"></div>
                  <div className="w-10 h-10 bg-gradient-to-br from-palette-navy to-palette-gold rounded-full border-2 border-white shadow-lg group-hover:scale-110 transition-transform delay-150"></div>
                </div>
                <p className="text-palette-navy font-bold text-base md:text-lg">
                  Join <span className="text-palette-gold">1,000+</span> users automating their social media
                </p>
                <svg className="w-5 h-5 text-palette-navy group-hover:translate-x-1 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                </svg>
              </Button>
            </div>
          </div>
        </Container>
      </section>

      {/* Features Section */}
      <section id="features" className="py-24 md:py-32 bg-palette-cream relative overflow-hidden">
        {/* Enhanced Background decoration */}
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-20 left-10 w-72 h-72 bg-palette-gold/10 rounded-full blur-3xl animate-pulse"></div>
          <div className="absolute bottom-20 right-10 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl animate-pulse delay-1000"></div>
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-palette-gold/5 rounded-full blur-3xl"></div>
        </div>

        <Container>
          <div className="text-center mb-16 md:mb-20 max-w-3xl mx-auto relative z-10">
            <div className="inline-block mb-4 animate-fade-in-up">
              <span className="bg-gradient-to-r from-palette-gold/20 to-palette-gold/10 text-palette-navy px-5 py-2.5 rounded-full text-sm font-semibold border border-palette-gold/30 shadow-sm">
                Powerful Features
              </span>
            </div>
            <h2 className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-navy mb-6 leading-tight animate-fade-in-up">
              Everything You Need to
              <br />
              <span className="text-palette-gold">Dominate Social Media</span>
            </h2>
            <p className="text-lg md:text-xl text-palette-navy/70 animate-fade-in-up">
              A complete toolkit for creating, scheduling, and managing your social media presence
            </p>
          </div>

          <div className="max-w-7xl mx-auto relative z-10">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {/* Feature 1: AI Content Generation */}
              <div className="group bg-white border-2 border-palette-gold/30 rounded-3xl p-8 shadow-xl hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-3 hover:border-palette-gold/50 relative overflow-hidden">
                {/* Glowing effect on hover */}
                <div className="absolute inset-0 bg-gradient-to-br from-palette-gold/0 via-palette-gold/0 to-palette-gold/0 group-hover:from-palette-gold/10 group-hover:via-palette-gold/5 group-hover:to-palette-gold/10 transition-all duration-500 pointer-events-none rounded-3xl"></div>
                <div className="relative w-20 h-20 mx-auto mb-6">
                  <div className="absolute inset-0 bg-gradient-to-br from-palette-gold via-palette-gold/90 to-palette-gold/70 rounded-2xl shadow-2xl group-hover:scale-110 transition-transform duration-500 rotate-3 group-hover:rotate-6"></div>
                  <div className="absolute inset-0 bg-gradient-to-br from-palette-gold/90 to-palette-gold rounded-2xl flex items-center justify-center">
                    <Sparkles className="w-10 h-10 text-white" />
                  </div>
                  {/* Animated ring */}
                  <div className="absolute -inset-2 border-2 border-palette-gold/30 rounded-2xl group-hover:border-palette-gold/60 group-hover:scale-110 transition-all duration-500 animate-pulse"></div>
                </div>
                <h3 className="text-2xl font-bold text-palette-navy mb-3 text-center relative z-10">AI-Powered Content</h3>
                <p className="text-palette-navy/70 leading-relaxed mb-6 text-center relative z-10">
                  Generate engaging posts that match your brand voice using advanced AI. Our system learns from your Brand DNA to create content that sounds authentically like you.
                </p>
                <ul className="space-y-3 text-sm text-palette-navy/70 relative z-10">
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-gold rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>Brand voice learning</span>
                  </li>
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-gold rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>Multiple post variations</span>
                  </li>
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-gold rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>Context-aware generation</span>
                  </li>
                </ul>
              </div>

              {/* Feature 2: Multi-Platform Management */}
              <div className="group bg-white border-2 border-palette-blue/30 rounded-3xl p-8 shadow-xl hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-3 hover:border-palette-blue/50 relative overflow-hidden">
                {/* Glowing effect on hover */}
                <div className="absolute inset-0 bg-gradient-to-br from-palette-blue/0 via-palette-blue/0 to-palette-blue/0 group-hover:from-palette-blue/10 group-hover:via-palette-blue/5 group-hover:to-palette-blue/10 transition-all duration-500 pointer-events-none rounded-3xl"></div>
                <div className="relative w-20 h-20 mx-auto mb-6">
                  <div className="absolute inset-0 bg-gradient-to-br from-palette-blue via-palette-blue/90 to-palette-blue/70 rounded-2xl shadow-2xl group-hover:scale-110 transition-transform duration-500 -rotate-3 group-hover:-rotate-6"></div>
                  <div className="absolute inset-0 bg-gradient-to-br from-palette-blue/90 to-palette-blue rounded-2xl flex items-center justify-center">
                    <Globe className="w-10 h-10 text-white" />
                  </div>
                  {/* Animated ring */}
                  <div className="absolute -inset-2 border-2 border-palette-blue/30 rounded-2xl group-hover:border-palette-blue/60 group-hover:scale-110 transition-all duration-500 animate-pulse"></div>
                </div>
                <h3 className="text-2xl font-bold text-palette-navy mb-3 text-center relative z-10">9+ Platforms</h3>
                <p className="text-palette-navy/70 leading-relaxed mb-6 text-center relative z-10">
                  Manage all your social media accounts from one unified dashboard. Connect LinkedIn, X, YouTube, Facebook, Threads, Instagram, Reddit, TikTok, and Pinterest.
                </p>
                <ul className="space-y-3 text-sm text-palette-navy/70 relative z-10">
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-blue rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>Personal & company pages</span>
                  </li>
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-blue rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>One-click OAuth integration</span>
                  </li>
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-blue rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>Unified content calendar</span>
                  </li>
                </ul>
              </div>

              {/* Feature 3: Smart Scheduling */}
              <div className="group bg-white border-2 border-palette-navy/30 rounded-3xl p-8 shadow-xl hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-3 hover:border-palette-navy/50 relative overflow-hidden">
                {/* Glowing effect on hover */}
                <div className="absolute inset-0 bg-gradient-to-br from-palette-navy/0 via-palette-navy/0 to-palette-navy/0 group-hover:from-palette-navy/10 group-hover:via-palette-navy/5 group-hover:to-palette-navy/10 transition-all duration-500 pointer-events-none rounded-3xl"></div>
                <div className="relative w-20 h-20 mx-auto mb-6">
                  <div className="absolute inset-0 bg-gradient-to-br from-palette-navy via-palette-navy/90 to-palette-navy/70 rounded-2xl shadow-2xl group-hover:scale-110 transition-transform duration-500 rotate-3 group-hover:rotate-6"></div>
                  <div className="absolute inset-0 bg-gradient-to-br from-palette-navy/90 to-palette-navy rounded-2xl flex items-center justify-center">
                    <Calendar className="w-10 h-10 text-white" />
                  </div>
                  {/* Animated ring */}
                  <div className="absolute -inset-2 border-2 border-palette-navy/30 rounded-2xl group-hover:border-palette-navy/60 group-hover:scale-110 transition-all duration-500 animate-pulse"></div>
                </div>
                <h3 className="text-2xl font-bold text-palette-navy mb-3 text-center relative z-10">Smart Scheduling</h3>
                <p className="text-palette-navy/70 leading-relaxed mb-6 text-center relative z-10">
                  Automatically schedule posts at optimal times for maximum engagement. Our AI learns when your audience is most active and schedules accordingly.
                </p>
                <ul className="space-y-3 text-sm text-palette-navy/70 relative z-10">
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-navy rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>Optimal timing detection</span>
                  </li>
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-navy rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>Visual calendar interface</span>
                  </li>
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-navy rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>Bulk scheduling support</span>
                  </li>
                </ul>
              </div>

              {/* Feature 4: Brand DNA */}
              <div className="group bg-white border-2 border-palette-gold/30 rounded-3xl p-8 shadow-xl hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-3 hover:border-palette-gold/50 relative overflow-hidden">
                {/* Glowing effect on hover */}
                <div className="absolute inset-0 bg-gradient-to-br from-palette-gold/0 via-palette-gold/0 to-palette-gold/0 group-hover:from-palette-gold/10 group-hover:via-palette-gold/5 group-hover:to-palette-gold/10 transition-all duration-500 pointer-events-none rounded-3xl"></div>
                <div className="relative w-20 h-20 mx-auto mb-6">
                  <div className="absolute inset-0 bg-gradient-to-br from-palette-gold via-palette-gold/90 to-palette-gold/70 rounded-2xl shadow-2xl group-hover:scale-110 transition-transform duration-500 -rotate-3 group-hover:-rotate-6"></div>
                  <div className="absolute inset-0 bg-gradient-to-br from-palette-gold/90 to-palette-gold rounded-2xl flex items-center justify-center">
                    <FileText className="w-10 h-10 text-white" />
                  </div>
                  {/* Animated ring */}
                  <div className="absolute -inset-2 border-2 border-palette-gold/30 rounded-2xl group-hover:border-palette-gold/60 group-hover:scale-110 transition-all duration-500 animate-pulse"></div>
                </div>
                <h3 className="text-2xl font-bold text-palette-navy mb-3 text-center relative z-10">Brand DNA</h3>
                <p className="text-palette-navy/70 leading-relaxed mb-6 text-center relative z-10">
                  Define your brand&apos;s unique identity—mission, values, target audience, and tone of voice. Our AI uses this to generate personalized content that resonates.
                </p>
                <ul className="space-y-3 text-sm text-palette-navy/70 relative z-10">
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-gold rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>Brand voice profiling</span>
                  </li>
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-gold rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>Audience targeting</span>
                  </li>
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-gold rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>AI-powered RAG learning</span>
                  </li>
                </ul>
              </div>

              {/* Feature 5: Review & Approval */}
              <div className="group bg-white border-2 border-palette-blue/30 rounded-3xl p-8 shadow-xl hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-3 hover:border-palette-blue/50 relative overflow-hidden">
                {/* Glowing effect on hover */}
                <div className="absolute inset-0 bg-gradient-to-br from-palette-blue/0 via-palette-blue/0 to-palette-blue/0 group-hover:from-palette-blue/10 group-hover:via-palette-blue/5 group-hover:to-palette-blue/10 transition-all duration-500 pointer-events-none rounded-3xl"></div>
                <div className="relative w-20 h-20 mx-auto mb-6">
                  <div className="absolute inset-0 bg-gradient-to-br from-palette-blue via-palette-blue/90 to-palette-blue/70 rounded-2xl shadow-2xl group-hover:scale-110 transition-transform duration-500 rotate-3 group-hover:rotate-6"></div>
                  <div className="absolute inset-0 bg-gradient-to-br from-palette-blue/90 to-palette-blue rounded-2xl flex items-center justify-center">
                    <Shield className="w-10 h-10 text-white" />
                  </div>
                  {/* Animated ring */}
                  <div className="absolute -inset-2 border-2 border-palette-blue/30 rounded-2xl group-hover:border-palette-blue/60 group-hover:scale-110 transition-all duration-500 animate-pulse"></div>
                </div>
                <h3 className="text-2xl font-bold text-palette-navy mb-3 text-center relative z-10">Review & Approval</h3>
                <p className="text-palette-navy/70 leading-relaxed mb-6 text-center relative z-10">
                  Maintain complete control over your content. Review, edit, or approve every post before it goes live. Choose between auto-posting or manual approval.
                </p>
                <ul className="space-y-3 text-sm text-palette-navy/70 relative z-10">
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-blue rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>Pre-publish review</span>
                  </li>
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-blue rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>Edit before publishing</span>
                  </li>
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-blue rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>Flexible workflow options</span>
                  </li>
                </ul>
              </div>

              {/* Feature 6: Team Workspaces */}
              <div className="group bg-white border-2 border-palette-navy/30 rounded-3xl p-8 shadow-xl hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-3 hover:border-palette-navy/50 relative overflow-hidden">
                {/* Glowing effect on hover */}
                <div className="absolute inset-0 bg-gradient-to-br from-palette-navy/0 via-palette-navy/0 to-palette-navy/0 group-hover:from-palette-navy/10 group-hover:via-palette-navy/5 group-hover:to-palette-navy/10 transition-all duration-500 pointer-events-none rounded-3xl"></div>
                <div className="relative w-20 h-20 mx-auto mb-6">
                  <div className="absolute inset-0 bg-gradient-to-br from-palette-navy via-palette-navy/90 to-palette-navy/70 rounded-2xl shadow-2xl group-hover:scale-110 transition-transform duration-500 -rotate-3 group-hover:-rotate-6"></div>
                  <div className="absolute inset-0 bg-gradient-to-br from-palette-navy/90 to-palette-navy rounded-2xl flex items-center justify-center">
                    <Users className="w-10 h-10 text-white" />
                  </div>
                  {/* Animated ring */}
                  <div className="absolute -inset-2 border-2 border-palette-navy/30 rounded-2xl group-hover:border-palette-navy/60 group-hover:scale-110 transition-all duration-500 animate-pulse"></div>
                </div>
                <h3 className="text-2xl font-bold text-palette-navy mb-3 text-center relative z-10">Team Workspaces</h3>
                <p className="text-palette-navy/70 leading-relaxed mb-6 text-center relative z-10">
                  Organize your content with a flexible hierarchy: Teams, Projects, and Campaigns. Perfect for managing multiple brands or products in one place.
                </p>
                <ul className="space-y-3 text-sm text-palette-navy/70 relative z-10">
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-navy rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>Multi-brand management</span>
                  </li>
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-navy rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>Campaign organization</span>
                  </li>
                  <li className="flex items-center gap-3 group/item hover:text-palette-navy transition-colors">
                    <div className="w-2 h-2 bg-palette-navy rounded-full group-hover/item:scale-150 transition-transform"></div>
                    <span>Account selection per project</span>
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
                className="bg-gradient-to-r from-palette-gold to-palette-gold/80 hover:from-palette-gold/90 hover:to-palette-gold/70 text-palette-navy font-bold px-8 py-6 text-lg shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 rounded-xl"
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

      {/* Founder Section */}
      <FounderSection />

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
              className="bg-palette-navy hover:bg-palette-navy/90 text-white font-semibold px-8 py-6 text-lg"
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