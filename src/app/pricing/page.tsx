"use client";

import React from "react";
import Image from 'next/image';
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { PlanComparisonTable } from "@/components/pricing/plan-comparison-table";
import { PlanCard } from "@/components/pricing/plan-card";
import { PLANS } from "@/components/pricing/plan-data";
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';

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
            <Image src="/logo.svg" alt="" width={40} height={40} className="absolute top-[15%] left-[12%] opacity-20 transform -rotate-12" />
            <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[30%] right-[18%] opacity-15 transform rotate-45" />
            <Image src="/logo.svg" alt="" width={35} height={35} className="absolute top-[50%] left-[8%] opacity-25 transform rotate-12" />
            <Image src="/logo.svg" alt="" width={25} height={25} className="absolute top-[25%] right-[12%] opacity-20 transform -rotate-30" />
            <Image src="/logo.svg" alt="" width={45} height={45} className="absolute top-[70%] right-[22%] opacity-15 transform rotate-20" />
            <Image src="/logo.svg" alt="" width={28} height={28} className="absolute top-[65%] left-[20%] opacity-20 transform -rotate-15" />
            <Image src="/logo.svg" alt="" width={32} height={32} className="absolute top-[20%] left-[6%] opacity-15 transform rotate-60" />
            <Image src="/logo.svg" alt="" width={38} height={38} className="absolute top-[45%] right-[8%] opacity-25 transform -rotate-25" />
            <Image src="/logo.svg" alt="" width={26} height={26} className="absolute top-[80%] left-[15%] opacity-20 transform rotate-35" />
            <Image src="/logo.svg" alt="" width={34} height={34} className="absolute top-[40%] right-[25%] opacity-20 transform -rotate-40" />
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
              <PlanCard
                planId="starter"
                name={PLANS.starter.name}
                description={PLANS.starter.description}
                price={PLANS.starter.price}
                features={PLANS.starter.features}
                isPopular={PLANS.starter.isPopular}
                buttonText="Choose plan"
                buttonOnClick={() => user ? router.push('/home') : router.push('/login')}
              />
              <PlanCard
                planId="growth"
                name={PLANS.growth.name}
                description={PLANS.growth.description}
                price={PLANS.growth.price}
                features={PLANS.growth.features}
                isPopular={PLANS.growth.isPopular}
                buttonText="Choose plan"
                buttonOnClick={() => user ? router.push('/home') : router.push('/login')}
              />
              <PlanCard
                planId="business"
                name={PLANS.business.name}
                description={PLANS.business.description}
                price={PLANS.business.price}
                features={PLANS.business.features}
                isPopular={PLANS.business.isPopular}
                buttonText="Choose plan"
                buttonOnClick={() => user ? router.push('/home') : router.push('/login')}
              />
              <PlanCard
                planId="agency"
                name={PLANS.agency.name}
                description={PLANS.agency.description}
                price={PLANS.agency.price}
                features={PLANS.agency.features}
                isPopular={PLANS.agency.isPopular}
                buttonText="Choose plan"
                buttonOnClick={() => user ? router.push('/home') : router.push('/login')}
              />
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

