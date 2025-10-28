"use client";

import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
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
          <Container>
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
                Start with our free plan or upgrade for more powerful features
              </p>
            </div>

            {/* Pricing Cards */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 max-w-5xl mx-auto mb-20">
              {/* Free Plan */}
              <Card className="relative border-2 shadow-xl hover:shadow-2xl transition-all duration-300 transform hover:scale-105 border-palette-gold/20 bg-white/90 backdrop-blur-sm">
                <CardHeader className="text-center pb-6">
                  <div className="w-16 h-16 bg-gradient-to-r from-palette-gold to-palette-gold/80 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                    <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
                    </svg>
                  </div>
                  
                  <CardTitle className="text-3xl font-bold text-palette-navy mb-2">
                    Free
                  </CardTitle>
                  
                  <p className="text-palette-navy/70 mb-6 leading-relaxed">
                    Perfect for getting started
                  </p>
                  
                  <div className="mb-6">
                    <div className="flex items-baseline justify-center gap-2">
                      <span className="text-5xl font-black text-palette-navy">
                        $0
                      </span>
                      <span className="text-palette-navy/70">
                        /month
                      </span>
                    </div>
                    <p className="text-sm text-palette-navy/60 mt-2">
                      No credit card required
                    </p>
                  </div>
                  
                  <Button 
                    onClick={() => user ? router.push('/home') : router.push('/login')}
                    className="w-full text-lg py-6 bg-gradient-to-r from-palette-gold to-palette-gold/80 hover:opacity-90 text-white shadow-lg transform hover:scale-105 transition-all duration-200"
                  >
                    <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                    </svg>
                    Get Started
                  </Button>
                </CardHeader>
                
                <CardContent>
                  <div className="space-y-3">
                    <h4 className="font-semibold text-palette-navy text-sm mb-4">Features included:</h4>
                    <div className="flex items-center gap-3 text-sm">
                      <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                      <span className="text-palette-navy/80">Connect up to 3 social accounts</span>
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                      <span className="text-palette-navy/80">Automated scheduling</span>
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                      <span className="text-palette-navy/80">Content calendar</span>
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      <svg className="w-4 h-4 text-palette-gold shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                      <span className="text-palette-navy/80">AI generated content</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
              
              {/* Pro Plan */}
              <Card className="relative border-2 shadow-xl hover:shadow-2xl transition-all duration-300 transform hover:scale-105 border-palette-blue/30 bg-gradient-to-b from-palette-blue/10 to-white">
                <div className="absolute -top-4 left-1/2 transform -translate-x-1/2">
                  <span className="bg-palette-blue text-white px-4 py-1 rounded-full text-sm font-bold shadow-lg">
                    Coming Soon
                  </span>
                </div>
                
                <CardHeader className="text-center pb-6">
                  <div className="w-16 h-16 bg-gradient-to-r from-palette-blue to-palette-blue/80 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                    <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z" />
                    </svg>
                  </div>
                  
                  <CardTitle className="text-3xl font-bold text-palette-navy mb-2">
                    Pro
                  </CardTitle>
                  
                  <p className="text-palette-navy/70 mb-6 leading-relaxed">
                    For power users and businesses
                  </p>
                  
                  <div className="mb-6">
                    <div className="flex items-baseline justify-center gap-2">
                      <span className="text-5xl font-black text-palette-navy">
                        $19.99
                      </span>
                      <span className="text-palette-navy/70">
                        /month
                      </span>
                    </div>
                    <p className="text-sm text-palette-navy/60 mt-2">
                      Launch soon
                    </p>
                  </div>
                  
                  <Button 
                    disabled
                    className="w-full text-lg py-6 bg-gradient-to-r from-palette-blue to-palette-blue/80 hover:opacity-90 text-white shadow-lg opacity-60 cursor-not-allowed"
                  >
                    Coming Soon
                  </Button>
                </CardHeader>
                
                <CardContent>
                  <div className="space-y-3">
                    <h4 className="font-semibold text-palette-navy text-sm mb-4">Features included:</h4>
                    <div className="flex items-center gap-3 text-sm">
                      <svg className="w-4 h-4 text-palette-blue shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                      <span className="text-palette-navy/80">Unlimited social accounts</span>
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      <svg className="w-4 h-4 text-palette-blue shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                      <span className="text-palette-navy/80">Advanced AI content generation</span>
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      <svg className="w-4 h-4 text-palette-blue shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                      <span className="text-palette-navy/80">Smart scheduling optimization</span>
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      <svg className="w-4 h-4 text-palette-blue shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                      <span className="text-palette-navy/80">Advanced analytics & insights</span>
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      <svg className="w-4 h-4 text-palette-blue shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                      <span className="text-palette-navy/80">Workspace collaboration</span>
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      <svg className="w-4 h-4 text-palette-blue shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                      <span className="text-palette-navy/80">Priority support</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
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

