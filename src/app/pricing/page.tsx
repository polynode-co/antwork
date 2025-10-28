"use client";

import React from "react";
import Image from 'next/image';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { PlanComparisonTable } from "@/components/pricing/plan-comparison-table";
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { UserCircle, Store, Briefcase, Users, Check } from 'lucide-react';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function PricingPage() {
  const router = useRouter();
  const { user } = useAuth();
  
  return (
    <main className="bg-palette-cream min-h-screen">
      <Header onSignIn={() => router.push('/login')} />
      
      {/* Add padding for fixed header */}
      <div className="pt-20">
        {/* Pricing Section */}
        <section className="py-20 lg:py-28 relative z-20">
          {/* Scattered Ants Decoration - Hidden on mobile */}
          <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
            <Image src="/logo.png" alt="" width={40} height={40} className="absolute top-[15%] left-[12%] opacity-20 transform -rotate-12" />
            <Image src="/logo.png" alt="" width={30} height={30} className="absolute top-[30%] right-[18%] opacity-15 transform rotate-45" />
            <Image src="/logo.png" alt="" width={35} height={35} className="absolute top-[50%] left-[8%] opacity-25 transform rotate-12" />
            <Image src="/logo.png" alt="" width={25} height={25} className="absolute top-[25%] right-[12%] opacity-20 transform -rotate-30" />
            <Image src="/logo.png" alt="" width={45} height={45} className="absolute top-[70%] right-[22%] opacity-15 transform rotate-20" />
            <Image src="/logo.png" alt="" width={28} height={28} className="absolute top-[65%] left-[20%] opacity-20 transform -rotate-15" />
            <Image src="/logo.png" alt="" width={32} height={32} className="absolute top-[20%] left-[6%] opacity-15 transform rotate-60" />
            <Image src="/logo.png" alt="" width={38} height={38} className="absolute top-[45%] right-[8%] opacity-25 transform -rotate-25" />
            <Image src="/logo.png" alt="" width={26} height={26} className="absolute top-[80%] left-[15%] opacity-20 transform rotate-35" />
            <Image src="/logo.png" alt="" width={34} height={34} className="absolute top-[40%] right-[25%] opacity-20 transform -rotate-40" />
          </div>

          <Container className="relative z-10">
            <div className="text-center mb-16">
              <div className="inline-block mb-4">
                <span className="bg-palette-gold/20 text-palette-navy px-4 py-2 rounded-full text-sm font-semibold">
                  Simple & Transparent
                </span>
              </div>
              <h1 className="text-4xl lg:text-5xl mb-6 font-black text-black">
                Choose Your Plan
              </h1>
              <p className="text-xl text-palette-navy/70 max-w-3xl mx-auto">
                Start your 7-day free trial - you can cancel anytime!
              </p>
            </div>

            {/* Pricing Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 max-w-7xl mx-auto mb-20">
              {/* Creator Plan */}
              <Card className="relative border-2 shadow-lg hover:shadow-xl transition-all duration-300 border-gray-200 bg-white flex flex-col">
                <CardHeader className="pb-4">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-12 h-12 rounded-lg bg-pink-100 flex items-center justify-center flex-shrink-0">
                      <UserCircle className="w-6 h-6 text-pink-600" />
                    </div>
                    <div>
                      <CardTitle className="text-lg font-bold text-palette-navy">Creator</CardTitle>
                      <p className="text-sm text-gray-500">Best for individual content creators</p>
                    </div>
                  </div>
                  <div className="text-3xl font-bold text-palette-navy mb-4">
                    €19 <span className="text-sm font-normal text-gray-500">/month</span>
                  </div>
                </CardHeader>
                <CardContent className="flex-1 flex flex-col">
                  <ul className="space-y-2 text-sm text-gray-600 mb-6 flex-1">
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-palette-gold flex-shrink-0" />
                      <span>4 social accounts</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-palette-gold flex-shrink-0" />
                      <span>Posting plan</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-palette-gold flex-shrink-0" />
                      <span>Analytics</span>
                    </li>
                  </ul>
                  <Button
                    onClick={() => user ? router.push('/home') : router.push('/login')}
                    className="w-full bg-palette-navy text-white hover:bg-palette-navy/90"
                  >
                    Choose plan
                  </Button>
                </CardContent>
              </Card>

              {/* Brand Plan */}
              <Card className="relative border-2 shadow-lg hover:shadow-xl transition-all duration-300 border-gray-200 bg-white flex flex-col">
                <CardHeader className="pb-4">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-12 h-12 rounded-lg bg-red-100 flex items-center justify-center flex-shrink-0">
                      <Store className="w-6 h-6 text-red-600" />
                    </div>
                    <div>
                      <CardTitle className="text-lg font-bold text-palette-navy">Brand</CardTitle>
                      <p className="text-sm text-gray-500">Best for startups and small brands</p>
                    </div>
                  </div>
                  <div className="text-3xl font-bold text-palette-navy mb-4">
                    €29 <span className="text-sm font-normal text-gray-500">/month</span>
                  </div>
                </CardHeader>
                <CardContent className="flex-1 flex flex-col">
                  <ul className="space-y-2 text-sm text-gray-600 mb-6 flex-1">
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-palette-gold flex-shrink-0" />
                      <span>10 social accounts</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-palette-gold flex-shrink-0" />
                      <span>5 workspaces</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-palette-gold flex-shrink-0" />
                      <span>AI content generation</span>
                    </li>
                  </ul>
                  <Button
                    onClick={() => user ? router.push('/home') : router.push('/login')}
                    className="w-full bg-palette-navy text-white hover:bg-palette-navy/90"
                  >
                    Choose plan
                  </Button>
                </CardContent>
              </Card>

              {/* Business Plan - Highlighted */}
              <Card className="relative border-2 shadow-xl transition-all duration-300 border-palette-blue bg-palette-blue flex flex-col">
                <div className="absolute -top-3 right-4 bg-palette-gold text-palette-navy text-xs font-bold px-3 py-1 rounded-full">
                  POPULAR
                </div>
                <CardHeader className="pb-4">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-12 h-12 rounded-lg bg-white flex items-center justify-center flex-shrink-0">
                      <Briefcase className="w-6 h-6 text-palette-blue" />
                    </div>
                    <div>
                      <CardTitle className="text-lg font-bold text-white">Business</CardTitle>
                      <p className="text-sm text-white/80">Best for businesses and organizations</p>
                    </div>
                  </div>
                  <div className="text-3xl font-bold mb-4 text-white">
                    €99 <span className="text-sm font-normal text-white/70">/month</span>
                  </div>
                </CardHeader>
                <CardContent className="flex-1 flex flex-col">
                  <ul className="space-y-2 text-sm text-white/90 mb-6 flex-1">
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-white flex-shrink-0" />
                      <span>100 social accounts</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-white flex-shrink-0" />
                      <span>50 workspaces</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-white flex-shrink-0" />
                      <span>Priority support</span>
                    </li>
                  </ul>
                  <Button
                    onClick={() => user ? router.push('/home') : router.push('/login')}
                    className="w-full bg-white text-palette-blue hover:bg-white/90 font-semibold"
                  >
                    Choose plan
                  </Button>
                </CardContent>
              </Card>

              {/* Agency Plan */}
              <Card className="relative border-2 shadow-lg hover:shadow-xl transition-all duration-300 border-gray-200 bg-white flex flex-col">
                <CardHeader className="pb-4">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-12 h-12 rounded-lg bg-green-100 flex items-center justify-center flex-shrink-0">
                      <Users className="w-6 h-6 text-green-600" />
                    </div>
                    <div>
                      <CardTitle className="text-lg font-bold text-palette-navy">Agency</CardTitle>
                      <p className="text-sm text-gray-500">Best for agencies with multiple clients</p>
                    </div>
                  </div>
                  <div className="text-3xl font-bold text-palette-navy mb-4">
                    €299 <span className="text-sm font-normal text-gray-500">/month</span>
                  </div>
                </CardHeader>
                <CardContent className="flex-1 flex flex-col">
                  <ul className="space-y-2 text-sm text-gray-600 mb-6 flex-1">
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-palette-gold flex-shrink-0" />
                      <span>∞ social accounts</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-palette-gold flex-shrink-0" />
                      <span>∞ workspaces</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-palette-gold flex-shrink-0" />
                      <span>White Label</span>
                    </li>
                  </ul>
                  <Button
                    onClick={() => user ? router.push('/home') : router.push('/login')}
                    className="w-full bg-palette-navy text-white hover:bg-palette-navy/90"
                  >
                    Choose plan
                  </Button>
                </CardContent>
              </Card>
            </div>

            {/* Plan Comparison Table */}
            <div className="mb-20">
              <PlanComparisonTable />
            </div>

            {/* Trust Indicators */}
            <div className="text-center">
              <div className="flex flex-wrap items-center justify-center gap-8 text-palette-navy/70">
                <div className="flex items-center gap-2">
                  <svg className="w-5 h-5 text-palette-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                  </svg>
                  <span className="font-medium">Secure & Private</span>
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
      </div>

      <Footer />
    </main>
  );
}

