"use client";

import React from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import Image from "next/image";
import { useRef } from "react";
import ProductPhases from "@/components/landing/product-phases";
import ConversationalFeature from "@/components/landing/conversational-feature";
import FounderSection from "@/components/landing/founder-section";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

const Hero = ({ title, subtitle, children, className }: { title: React.ReactNode, subtitle?: string, children?: React.ReactNode, className?: string }) => (
  <section className={`py-20 text-center ${className || ''}`}>
    <h1 className="text-5xl font-bold">{title}</h1>
    {subtitle && <p className="text-xl mt-4">{subtitle}</p>}
    <div className="mt-8">{children}</div>
  </section>
);

const WaitlistForm = ({ buttonText, placeholder, className }: { buttonText: string, placeholder: string, className?: string, appName: string }) => (
  <div className={className}>
    <input type="email" placeholder={placeholder} className="p-2 border rounded w-full" />
    <button className="bg-blue-500 text-white p-2 rounded w-full mt-2">{buttonText}</button>
  </div>
);



export default function LandingPage() {
  const waitlistRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { user } = useAuth();
  
  const scrollToWaitlist = () => {
    waitlistRef.current?.scrollIntoView({ behavior: 'smooth' });
  };
  
  return (
    <main>
      <div className="relative">
        <div className="absolute inset-0 bg-palette-cream z-10"></div>
        <div className="absolute inset-0 bg-gradient-to-b from-palette-gold/10 to-palette-cream/90 z-10"></div>
        
        <Header
          onGetStarted={() => user ? router.push('/home') : router.push('/auth')}
          onSignIn={() => router.push('/auth')}
          onViewPricing={() => router.push('/pricing')}
          onBackToLanding={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          showPricing={true}
        />
        
        <Hero
          title={
            <div className="flex flex-col space-y-5">
              <h1 className="text-4xl md:text-6xl font-extrabold tracking-tight text-palette-navy animate-fadeIn">
                Launchpad
              </h1>
              <p className="text-lg md:text-xl text-palette-navy/90 max-w-3xl mx-auto animate-slideUp font-medium">
                Your complete platform for building, launching, and scaling SaaS applications
              </p>
            </div>
          }
          subtitle=""
          className="relative z-20 pt-24 pb-32 bg-transparent"
        >
          <div className="flex flex-col items-center gap-8 mt-8">
            <div className="grid grid-cols-8 gap-3 w-full max-w-4xl mx-auto">
              {[
                { name: "Plan", icon: "📋" },
                { name: "Build", icon: "🛠️" },
                { name: "Test", icon: "🧪" },
                { name: "Launch", icon: "🚀" },
                { name: "Grow", icon: "📈" },
                { name: "Scale", icon: "⚡" },
                { name: "Optimize", icon: "🎯" },
                { name: "Succeed", icon: "🏆" }
              ].map((phase, index) => (
                <div key={index} className="flex flex-col items-center">
                  <div className={`w-12 h-12 rounded-full flex items-center justify-center ${index === 0 ? 'bg-palette-gold' : 'bg-palette-blue/70'} text-white mb-2`}>
                    {phase.icon}
                  </div>
                  <p className="text-xs font-medium text-palette-navy text-center leading-tight">{phase.name}</p>
                  {index < 8 && (
                    <div className="h-0.5 w-full bg-palette-blue/30 mt-1 hidden md:block"></div>
                  )}
                </div>
              ))}
            </div>
            
            <div ref={waitlistRef} className="mt-6 max-w-md mx-auto w-full">
              <Card className="bg-white shadow-lg border-palette-gold/20">
                <CardHeader className="pb-2">
                  <CardTitle className="text-palette-navy text-xl">Launch Your SaaS</CardTitle>
                  <CardDescription>Join thousands of entrepreneurs using Launchpad to build successful SaaS applications</CardDescription>
                </CardHeader>
                <CardContent>
                  <WaitlistForm 
                    buttonText="Get Started Free"
                    placeholder="your@email.com"
                    className="mt-2"
                    appName="launchpad"
                  />
                </CardContent>
              </Card>
            </div>
          </div>
        </Hero>
      </div>

      <ProductPhases />

      <ConversationalFeature />

      <section className="py-16 bg-palette-cream">
        <Container>
          <div className="text-center mb-12 max-w-3xl mx-auto">
            <h2 className="text-3xl md:text-4xl font-extrabold text-palette-navy mb-4">
              <span className="underline decoration-palette-gold decoration-4 underline-offset-8">Why Choose Launchpad</span>
            </h2>
            <p className="mt-4 text-lg text-palette-navy/80">
              Launchpad provides the tools and insights you need to build, launch, and scale your SaaS business successfully.
            </p>
          </div>
          
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {/* AI-Powered Features */}
            <Card className="border-palette-gold/20 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="pb-2">
                <div className="w-10 h-10 rounded-full bg-palette-blue flex items-center justify-center mb-2">
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-white"><path d="m9 11-6 6v3h9l3-3"></path><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"></path></svg>
                </div>
                <CardTitle className="text-palette-navy">AI-Powered Features</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-palette-navy/70">Leverage artificial intelligence to automate tasks, generate insights, and enhance your productivity with smart recommendations.</p>
              </CardContent>
            </Card>
            
            {/* Smart Automation */}
            <Card className="border-palette-gold/20 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="pb-2">
                <div className="w-10 h-10 rounded-full bg-palette-blue flex items-center justify-center mb-2">
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-white"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"></path><circle cx="12" cy="12" r="4"></circle></svg>
                </div>
                <CardTitle className="text-palette-navy">Smart Automation</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-palette-navy/70">Automate repetitive tasks and workflows to save time and focus on what matters most - growing your business.</p>
              </CardContent>
            </Card>
            
            {/* Comprehensive Dashboard */}
            <Card className="border-palette-gold/20 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="pb-2">
                <div className="w-10 h-10 rounded-full bg-palette-blue flex items-center justify-center mb-2">
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-white"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"></path></svg>
                </div>
                <CardTitle className="text-palette-navy">Comprehensive Dashboard</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-palette-navy/70">Get a unified view of all your data, metrics, and activities in one powerful dashboard designed for efficiency and clarity.</p>
              </CardContent>
            </Card>
            
            {/* Analytics & Insights */}
            <Card className="border-palette-gold/20 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="pb-2">
                <div className="w-10 h-10 rounded-full bg-palette-blue flex items-center justify-center mb-2">
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-white"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M22 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>
                </div>
                <CardTitle className="text-palette-navy">Analytics & Insights</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-palette-navy/70">Make data-driven decisions with comprehensive analytics, performance metrics, and actionable insights to grow your business.</p>
              </CardContent>
            </Card>
            
            {/* Project Management */}
            <Card className="border-palette-gold/20 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="pb-2">
                <div className="w-10 h-10 rounded-full bg-palette-blue flex items-center justify-center mb-2">
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-white"><circle cx="12" cy="12" r="10"></circle><polyline points="16 12 12 8 8 12"></polyline><line x1="12" y1="16" x2="12" y2="8"></line></svg>
                </div>
                <CardTitle className="text-palette-navy">Project Management</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-palette-navy/70">Organize and track your projects with powerful management tools that help you stay on top of deadlines and deliverables.</p>
              </CardContent>
            </Card>
            
            {/* Customizable Workflows */}
            <Card className="border-palette-gold/20 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="pb-2">
                <div className="w-10 h-10 rounded-full bg-palette-blue flex items-center justify-center mb-2">
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-white"><path d="M3 3v18h18"></path><path d="m19 9-5 5-4-4-3 3"></path></svg>
                </div>
                <CardTitle className="text-palette-navy">Customizable Workflows</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-palette-navy/70">Adapt the platform to your specific needs with customizable workflows, templates, and configurations that grow with your business.</p>
              </CardContent>
            </Card>
          </div>
        </Container>
      </section>

      <FounderSection />

      <section className="py-20 bg-palette-navy relative overflow-hidden">
        <div className="absolute inset-0 animated-bg-gradient opacity-10"></div>
        <Container>
          <div className="max-w-4xl mx-auto text-center relative z-10">
            <h2 className="text-3xl md:text-5xl font-extrabold text-palette-cream mb-6">
              <span className="text-palette-gold">Ready to Launch Your SaaS?</span><br />Start Building Today.
            </h2>
            <p className="mt-4 text-xl text-palette-cream/80 mb-10 max-w-2xl mx-auto">
              Join thousands of entrepreneurs using Launchpad to build, launch, and scale their SaaS businesses with powerful tools and insights.
            </p>
            <Button 
              onClick={scrollToWaitlist}
              size="lg" 
              className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-semibold px-8 py-6 text-lg"
            >
              Get Started Free
            </Button>
          </div>
        </Container>
      </section>

      <Footer />
    </main>
  );
} 