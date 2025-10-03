'use client'

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { Target, Star, ArrowRight, Check, X, Shield, Zap, Sparkles, Rocket } from 'lucide-react';
import { StripeCheckoutButton } from '@/components/ui/stripe-checkout-button';
import { PRICING_TIERS } from '@/services/stripe-service';
import { useAuth } from '@/components/auth/auth-context';
import { SubscriptionService, UserSubscription } from '@/services/subscription-service';
import { CustomerPortalButton } from '@/components/ui/customer-portal-button';

function PricingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [error, setError] = useState<string | null>(null);
  const [selectedTier, setSelectedTier] = useState<string | null>(null);
  const [userSubscription, setUserSubscription] = useState<UserSubscription | null>(null);
  const [loadingSubscription, setLoadingSubscription] = useState(false);

  // Check user subscription status
  useEffect(() => {
    const checkSubscription = async () => {
      if (!user) {
        setUserSubscription(null);
        return;
      }
      
      setLoadingSubscription(true);
      try {
        const subscription = await SubscriptionService.getUserSubscription(user.uid);
        setUserSubscription(subscription);
      } catch (error) {
        console.error('Error checking subscription:', error);
        setUserSubscription(null);
      } finally {
        setLoadingSubscription(false);
      }
    };
    
    checkSubscription();
  }, [user]);

  // Handle URL parameters when returning from auth
  useEffect(() => {
    const tier = searchParams.get('tier');
    const billing = searchParams.get('billing') as 'monthly' | 'yearly';
    
    if (tier) {
      setSelectedTier(tier);
      // Scroll to the selected tier after a short delay
      setTimeout(() => {
        const tierElement = document.getElementById(`tier-${tier}`);
        if (tierElement) {
          tierElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 500);
      
      // Clean up URL parameters
      const newUrl = new URL(window.location.href);
      newUrl.searchParams.delete('tier');
      newUrl.searchParams.delete('billing');
      window.history.replaceState({}, '', newUrl.toString());
    }
    
    if (billing && (billing === 'monthly' || billing === 'yearly')) {
      setBillingCycle(billing);
    }
  }, [searchParams]);

  const handleGetStarted = (tierId: string) => {
    if (!user) {
      // Redirect to auth with return URL and selected tier
      const returnUrl = encodeURIComponent(`/pricing?tier=${tierId}&billing=${billingCycle}`);
      router.push(`/auth?returnUrl=${returnUrl}`);
      return;
    }
    
    // Handle authenticated user checkout
    const tier = PRICING_TIERS.find(t => t.id === tierId);
    if (!tier) {
      setError('Invalid pricing tier selected');
      return;
    }
    
    // The actual checkout will be handled by the StripeCheckoutButton component
  };

  const handleBackToLanding = () => {
    router.push('/');
  };

  const handleSignIn = () => {
    router.push('/auth');
  };

  const tiers = [
    {
      id: 'free',
      name: 'Free',
      icon: Sparkles,
      description: 'Perfect for getting started',
      price: {
        monthly: 0,
        yearly: 0
      },
      yearlyDiscount: '',
      color: 'from-palette-gold to-palette-gold/80',
      popular: false,
      features: [
        { name: '1 project', included: true },
        { name: 'Basic features', included: true },
        { name: 'Core functionality', included: true },
        { name: 'Dashboard access', included: true },
        { name: 'AI features', included: false },
        { name: 'Advanced analytics', included: false }
      ],
      cta: 'Start Free',
      benefits: [
        'No credit card required',
        'Perfect for getting started',
        'Start your journey today'
      ]
    },
    {
      id: 'starter',
      name: 'Starter',
      icon: Target,
      description: 'Perfect for growing businesses',
      price: {
        monthly: 19,
        yearly: 228 // Total annual price
      },
      yearlyDiscount: 'Save 20%',
      color: 'from-palette-blue to-palette-blue/80',
      popular: false,
      features: [
        { name: '3 projects', included: true },
        { name: 'Advanced features', included: true },
        { name: 'AI-powered tools', included: true },
        { name: 'Automation', included: true },
        { name: 'Basic analytics', included: true },
        { name: 'Project management', included: true },
        { name: 'Email support', included: true },
        { name: 'Advanced analytics', included: false },
        { name: 'Team collaboration', included: false },
        { name: 'Custom integrations', included: false },
        { name: 'Priority support', included: false },
        { name: 'White-label options', included: false }
      ],
      cta: 'Start Free Trial',
      benefits: [
        'Perfect for growing businesses',
        'AI-powered automation',
        'Advanced project management'
      ]
    },
    {
      id: 'pro',
      name: 'Pro',
      icon: Rocket,
      description: 'Ideal for enterprises and teams',
      price: {
        monthly: 38,
        yearly: 456 // Total annual price
      },
      yearlyDiscount: 'Save 20%',
      color: 'from-palette-navy to-palette-navy/80',
      popular: true,
      features: [
        { name: 'Unlimited projects', included: true },
        { name: 'Unlimited usage', included: true },
        { name: 'Advanced AI features', included: true },
        { name: 'Smart automation', included: true },
        { name: 'Advanced analytics & insights', included: true },
        { name: 'Team collaboration', included: true },
        { name: 'Priority support', included: true },
        { name: 'Custom integrations', included: true },
        { name: 'Workflow customization', included: true },
        { name: 'Approval workflows', included: true },
        { name: 'White-label options', included: true },
        { name: 'API access', included: true }
      ],
      cta: 'Start Free Trial',
      benefits: [
        'Scale unlimited projects',
        'Advanced AI features',
        'Team collaboration & workflows'
      ]
    }
  ];

  const faq = [
    {
      question: 'What does the free tier include?',
      answer: 'The free tier includes 1 project, basic features, core functionality, and dashboard access. No credit card required to start.'
    },
    {
      question: 'Can I change plans later?',
      answer: 'Yes! You can upgrade or downgrade your plan at any time. Changes take effect immediately.'
    },
    {
      question: 'What happens to my data if I downgrade?',
      answer: 'Your data remains safe. If you exceed your plan limits, you\'ll need to reduce your usage or upgrade.'
    },
    {
      question: 'Do you offer refunds?',
      answer: 'We offer a 30-day money-back guarantee on all paid plans. Contact support for assistance.'
    },
    {
      question: 'Is there a discount for yearly billing?',
      answer: 'Yes! Both plans offer a 20% discount when you choose yearly billing instead of monthly.'
    },
    {
      question: 'What kind of support do you provide?',
      answer: 'Starter includes email support, while Pro includes priority support and team collaboration features.'
    }
  ];

  interface Tier {
    id: string;
    name: string;
    icon: React.ComponentType<{ className?: string }>;
    description: string;
    price: {
      monthly: number;
      yearly: number;
    };
    yearlyDiscount: string;
    color: string;
    popular: boolean;
    features: { name: string; included: boolean; }[];
    cta: string;
    benefits: string[];
  }

  const getCurrentPrice = (tier: Tier) => {
    const price = billingCycle === 'yearly' ? tier.price.yearly : tier.price.monthly;
    return Math.round(price * 100) / 100;
  };

  return (
    <div className="min-h-screen relative">
      <div className="absolute inset-0 bg-palette-cream z-10"></div>
      <div className="absolute inset-0 bg-gradient-to-b from-palette-gold/10 to-palette-cream/90 z-10"></div>
      {/* Header */}
      <div className="relative z-20">
        <Header
          onGetStarted={() => handleGetStarted('professional')}
          onSignIn={handleSignIn}
          onBackToLanding={handleBackToLanding}
          onViewPricing={() => {}} // No-op since we're already on pricing page
          showPricing={true}
        />
      </div>

      {/* Error Display */}
      {error && (
        <div className="fixed top-4 right-4 z-50 bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-lg shadow-lg">
          <div className="flex items-center gap-2">
            <X className="w-4 h-4" />
            <span>{error}</span>
            <button 
              onClick={() => setError(null)}
              className="ml-2 text-red-600 hover:text-red-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Header Section */}
      <section className="relative py-16 lg:py-24 z-20">
        <div className="container mx-auto px-6">
          <div className="text-center mb-16">
            <Badge className="mb-6 text-base px-4 py-2 bg-palette-gold text-palette-navy border-0 shadow-sm">
              💰 Transparent Pricing
            </Badge>
            
            <h1 className="text-4xl lg:text-6xl mb-6 leading-tight font-black">
              <span className="text-palette-navy">
                Choose Your
              </span>
              <br />
              <span className="text-palette-gold">
                Launchpad Plan
              </span>
            </h1>
            
            <p className="text-xl text-palette-navy/80 mb-12 max-w-3xl mx-auto leading-relaxed">
              Start <span className="text-palette-gold font-semibold">completely free</span> with basic features, 
              then upgrade when you&apos;re ready to scale your business and unlock advanced capabilities. 
              Our flexible pricing grows with your needs.
            </p>

            {/* Billing Toggle - Only show for paid tiers */}
            <div className="flex items-center justify-center gap-3 mb-12">
              <span 
                className={`text-lg cursor-pointer select-none transition-colors duration-150 active:text-palette-navy ${billingCycle === 'monthly' ? 'text-palette-navy font-semibold' : 'text-palette-navy/60'}`}
                onClick={() => setBillingCycle('monthly')}
              >
                Monthly
              </span>
              <button 
                onClick={() => setBillingCycle(billingCycle === 'monthly' ? 'yearly' : 'monthly')}
                className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-palette-gold focus:ring-offset-2 active:bg-palette-gold/20 focus:bg-palette-gold/20 ${
                  billingCycle === 'yearly' ? 'bg-palette-gold' : 'bg-palette-navy/20'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-7 w-7 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                    billingCycle === 'yearly' ? 'translate-x-6' : 'translate-x-0'
                  }`}
                />
              </button>
              <span 
                className={`text-lg cursor-pointer select-none transition-colors duration-150 active:text-palette-navy ${billingCycle === 'yearly' ? 'text-palette-navy font-semibold' : 'text-palette-navy/60'}`}
                onClick={() => setBillingCycle('yearly')}
              >
                Yearly
              </span>
            </div>
          </div>






          {/* Pricing Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 max-w-7xl mx-auto mb-20">
            {tiers.map((tier) => (
              <Card 
                key={tier.name}
                id={`tier-${tier.id}`}
                className={`relative border-2 shadow-xl hover:shadow-2xl transition-all duration-300 transform hover:scale-105 ${
                  tier.popular 
                    ? 'border-palette-gold/30 bg-gradient-to-b from-palette-gold/10 to-white' 
                    : 'border-palette-gold/20 bg-white/90 backdrop-blur-sm'
                } ${selectedTier === tier.id ? 'ring-2 ring-palette-gold ring-opacity-50' : ''}`}
              >
                {tier.popular && (
                  <div className="absolute -top-4 left-1/2 transform -translate-x-1/2">
                    <Badge className="bg-palette-gold text-palette-navy px-4 py-1 shadow-lg">
                      <Star className="w-4 h-4 mr-1" />
                      Most Popular
                    </Badge>
                  </div>
                )}
                
                <CardHeader className="text-center pb-6">
                  <div className={`w-16 h-16 bg-gradient-to-r ${tier.color} rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg`}>
                    <tier.icon className="w-8 h-8 text-white" />
                  </div>
                  
                  <CardTitle className="text-2xl font-bold text-palette-navy mb-2">
                    {tier.name}
                  </CardTitle>
                  
                  <p className="text-palette-navy/70 mb-6 leading-relaxed">
                    {tier.description}
                  </p>
                  
                  <div className="mb-6">
                    <div className="flex items-baseline justify-center gap-2">
                      <span className="text-4xl font-black text-palette-navy">
                        {tier.id === 'free' ? 'Free' : `$${getCurrentPrice(tier)}`}
                      </span>
                      {tier.id !== 'free' && (
                        <span className="text-palette-navy/70">
                          /{billingCycle === 'monthly' ? 'month' : 'year'}
                        </span>
                      )}
                    </div>
                    {tier.id !== 'free' && billingCycle === 'yearly' && (
                      <div className="mt-2">
                        <Badge variant="secondary" className="text-palette-gold bg-palette-gold/10 border-palette-gold/20">
                          Save 20% with yearly billing
                        </Badge>
                      </div>
                    )}
                    {tier.id === 'free' ? (
                      <p className="text-sm text-palette-navy/60 mt-2">
                        No credit card required
                      </p>
                    ) : (
                      <p className="text-sm text-palette-navy/60 mt-2">
                        7-day free trial included
                      </p>
                    )}
                  </div>
                  
                  {tier.id === 'free' ? (
                    // Free tier - always show start button
                    <Button 
                      onClick={() => router.push('/home')}
                      className={`w-full text-lg py-6 bg-gradient-to-r ${tier.color} hover:opacity-90 text-white shadow-lg transform hover:scale-105 transition-all duration-200`}
                    >
                      <Rocket className="w-5 h-5 mr-2" />
                      {tier.cta}
                    </Button>
                  ) : user ? (
                    // Paid tiers for authenticated users
                    loadingSubscription ? (
                      <Button 
                        disabled
                        className={`w-full text-lg py-6 bg-gray-300 text-gray-500 cursor-not-allowed`}
                      >
                        Loading...
                      </Button>
                    ) : userSubscription && ['active', 'trialing'].includes(userSubscription.subscriptionStatus) ? (
                      <div className="space-y-3">
                        <CustomerPortalButton
                          customerId={userSubscription.stripeCustomerId}
                          className={`w-full text-lg py-6 bg-gradient-to-r ${tier.color} hover:opacity-90 text-white shadow-lg transform hover:scale-105 transition-all duration-200`}
                        >
                          Manage Subscription
                        </CustomerPortalButton>
                      </div>
                    ) : (
                      <StripeCheckoutButton
                        priceId={PRICING_TIERS.find(t => t.id === tier.id)?.stripePriceId[billingCycle] || ''}
                        className={`w-full text-lg py-6 bg-gradient-to-r ${tier.color} hover:opacity-90 text-white shadow-lg transform hover:scale-105 transition-all duration-200`}
                        metadata={{
                          tier: tier.id,
                          billing_cycle: billingCycle,
                        }}
                        onError={(error) => setError(error)}
                      >
                        {tier.cta}
                      </StripeCheckoutButton>
                    )
                  ) : (
                    // Paid tiers for unauthenticated users
                    <Button 
                      onClick={() => handleGetStarted(tier.id)}
                      className={`w-full text-lg py-6 bg-gradient-to-r ${tier.color} hover:opacity-90 text-white shadow-lg transform hover:scale-105 transition-all duration-200`}
                    >
                      {tier.cta}
                      <ArrowRight className="w-5 h-5 ml-2" />
                    </Button>
                  )}
                </CardHeader>
                
                <CardContent>
                  <div className="space-y-4 mb-6">
                    {tier.benefits.map((benefit, i) => (
                      <div key={i} className="flex items-center gap-3 text-sm text-palette-navy/80">
                        <div className={`w-5 h-5 bg-gradient-to-r ${tier.color} rounded-full flex items-center justify-center shrink-0`}>
                          <Check className="w-3 h-3 text-white" />
                        </div>
                        {benefit}
                      </div>
                    ))}
                  </div>
                  
                  <div className="space-y-3">
                    <h4 className="font-semibold text-palette-navy text-sm">Features included:</h4>
                    {tier.features.map((feature, i) => (
                      <div key={i} className="flex items-center gap-3 text-sm">
                        {feature.included ? (
                          <Check className="w-4 h-4 text-palette-gold shrink-0" />
                        ) : (
                          <X className="w-4 h-4 text-palette-navy/40 shrink-0" />
                        )}
                        <span className={feature.included ? 'text-palette-navy/80' : 'text-palette-navy/40'}>
                          {feature.name}
                        </span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Trust Indicators */}
          <div className="text-center mb-20">
            <div className="flex flex-wrap items-center justify-center gap-8 text-palette-navy/70">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-palette-gold" />
                <span className="font-medium">30-day money-back guarantee</span>
              </div>
              <div className="flex items-center gap-2">
                <Check className="w-5 h-5 text-palette-gold" />
                <span className="font-medium">No setup fees</span>
              </div>
              <div className="flex items-center gap-2">
                <Zap className="w-5 h-5 text-palette-gold" />
                <span className="font-medium">Cancel anytime</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section className="py-20 lg:py-28 bg-white/50 relative z-20">
        <div className="container mx-auto px-6">
          <div className="text-center mb-16">
            <h2 className="text-3xl lg:text-4xl mb-6 font-black">
              <span className="text-palette-navy">
                Frequently Asked
              </span>
              <br />
              <span className="text-palette-gold">Questions</span>
            </h2>
          </div>
          
          <div className="max-w-4xl mx-auto">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              {faq.map((item, index) => (
                <Card key={index} className="border-palette-gold/20 shadow-sm hover:shadow-md transition-shadow duration-200">
                  <CardHeader>
                    <CardTitle className="text-lg font-bold text-palette-navy">
                      {item.question}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-palette-navy/70 leading-relaxed">
                      {item.answer}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-20 lg:py-28 bg-palette-navy relative z-20">
        <div className="container mx-auto px-6">
          <div className="max-w-4xl mx-auto text-center">
            <h2 className="text-3xl lg:text-5xl mb-8 text-palette-cream font-black leading-tight">
              Ready to Launch Your SaaS?
            </h2>
            <p className="text-xl text-palette-cream/90 mb-12 leading-relaxed">
              Join thousands of entrepreneurs who have built successful SaaS businesses with Launchpad
            </p>
            <div className="flex flex-col sm:flex-row gap-6 justify-center">
              <Button 
                size="lg" 
                onClick={() => handleGetStarted('professional')}
                className="text-xl px-10 py-6 bg-palette-gold text-palette-navy hover:bg-palette-gold/90 shadow-lg transform hover:scale-105 transition-all duration-200 font-semibold"
              >
                Start Your Free Trial
                <Sparkles className="w-5 h-5 ml-2" />
              </Button>
              <Button 
                size="lg" 
                className="text-xl px-10 py-6 bg-palette-cream text-palette-navy hover:bg-palette-gold hover:text-palette-navy shadow-lg transform hover:scale-105 transition-all duration-200 font-semibold"
              >
                Compare All Plans
              </Button>
            </div>
            
            <p className="text-palette-cream/80 mt-6">
              No credit card required • 7-day free trial • Cancel anytime
            </p>
          </div>
        </div>
      </section>
      
      <div className="relative z-20">
        <Footer />
      </div>
    </div>
  );
}

export default function Pricing() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center space-y-4">
          <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p>Loading...</p>
        </div>
      </div>
    }>
      <PricingContent />
    </Suspense>
  );
} 