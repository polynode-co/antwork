"use client";

import React, { useState } from 'react';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context-lite';
import { ArrowRight, ChevronDown, Sparkles, Wand2, Calendar, Users, Globe, Target, Palette, Eye, RefreshCw, FolderOpen, Zap, MessageSquare, CheckCircle, Hash, Share2, Clock, Shield } from 'lucide-react';
import { motion } from 'framer-motion';
import { paletteColors } from '@/lib/colors';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

// Icon mapping for string-based icon names
const iconMap = {
  Sparkles,
  Wand2,
  Calendar,
  Users,
  Globe,
  Target,
  Palette,
  Eye,
  RefreshCw,
  FolderOpen,
  Zap,
  MessageSquare,
  CheckCircle,
  Hash,
  Share2,
  Clock,
  Shield,
};

type IconName = keyof typeof iconMap;

export interface HowItWorksStep {
  number: number;
  icon: IconName;
  title: string;
  description: string;
  visualElement?: React.ReactNode;
}

export interface FeatureHighlight {
  icon: IconName;
  title: string;
  description: string;
  color?: string;
}

export interface UseCase {
  title: string;
  description?: string;
  icon?: IconName;
  beforeAfter?: {
    before: string;
    after: string;
  };
}

export interface RelatedFeature {
  slug: string;
  title: string;
  description: string;
  icon: IconName;
}

export interface FeaturePageProps {
  // Hero section
  heroIcon: IconName | string; // Can be icon name or image path
  heroIconColor?: string;
  heroTitle: string;
  heroSubtitle: string;
  heroCta: string;
  
  // Demo section
  demoTitle?: string;
  demoDescription?: string;
  demoComponent: React.ReactNode;
  
  // How it works
  howItWorksTitle: string;
  howItWorksSteps: HowItWorksStep[];
  
  // Feature highlights
  highlightsTitle: string;
  highlightsSubtitle?: string;
  highlights: FeatureHighlight[];
  
  // Use cases (optional - can be removed)
  useCasesTitle?: string;
  useCasesSubtitle?: string;
  useCases?: UseCase[];
  
  // Related features
  relatedFeaturesTitle: string;
  relatedFeatures: RelatedFeature[];
  
  // FAQ section (optional)
  faqTitle?: string;
  faqItems?: { question: string; answer: string }[];

  // CTA section
  ctaTitle: string;
  ctaDescription: string;
  ctaButton: string;
}

function FaqAccordionItem({ question, answer, index }: { question: string; answer: string; index: number }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.5, delay: index * 0.05 }}
      className="bg-palette-dark border border-palette-cream/10 rounded-xl overflow-hidden"
    >
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between p-6 text-left hover:bg-palette-cream/5 transition-colors"
      >
        <h3 className="text-lg font-bold text-palette-cream pr-4">{question}</h3>
        <ChevronDown className={`w-5 h-5 text-palette-orange shrink-0 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`} />
      </button>
      <motion.div
        initial={false}
        animate={{ height: isOpen ? 'auto' : 0, opacity: isOpen ? 1 : 0 }}
        transition={{ duration: 0.3 }}
        className="overflow-hidden"
      >
        <p className="px-6 pb-6 text-palette-cream/70 leading-relaxed">{answer}</p>
      </motion.div>
    </motion.div>
  );
}

export function FeaturePageTemplate({
  heroIcon,
  heroIconColor = paletteColors.orange,
  heroTitle,
  heroSubtitle,
  heroCta,
  demoTitle,
  demoDescription,
  demoComponent,
  howItWorksTitle,
  howItWorksSteps,
  highlightsTitle,
  highlightsSubtitle,
  highlights,
  useCasesTitle,
  useCasesSubtitle,
  useCases,
  relatedFeaturesTitle,
  relatedFeatures,
  ctaTitle,
  ctaDescription,
  ctaButton,
  faqTitle,
  faqItems,
}: FeaturePageProps) {
  const router = useRouter();
  const { user } = useAuth();

  const handleCTA = () => {
    if (user) {
      router.push('/home');
    } else {
      router.push('/login');
    }
  };

  // Resolve hero icon
  const HeroIcon = heroIcon in iconMap ? iconMap[heroIcon as IconName] : null;
  const isImagePath = typeof heroIcon === 'string' && !HeroIcon;

  return (
    <>
      {/* Hero Section */}
      <section className="min-h-[70vh] flex flex-col items-center justify-center text-center pt-32 md:pt-40 pb-20 bg-palette-dark relative overflow-hidden">
        {/* Scattered Ants Decoration */}
        <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
          <Image src="/logo.svg" alt="" width={40} height={40} className="absolute top-[10%] left-[15%] opacity-10 transform -rotate-12 brightness-0 invert" loading="lazy" />
          <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-8 transform rotate-45 brightness-0 invert" loading="lazy" />
          <Image src="/logo.svg" alt="" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-12 transform rotate-12 brightness-0 invert" loading="lazy" />
          <Image src="/logo.svg" alt="" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-10 transform -rotate-30 brightness-0 invert" loading="lazy" />
          <Image src="/logo.svg" alt="" width={45} height={45} className="absolute bottom-[15%] right-[25%] opacity-8 transform rotate-20 brightness-0 invert" loading="lazy" />
        </div>

        <Container className="relative z-10">
          <div className="flex flex-col items-center gap-8 max-w-4xl mx-auto">
            {/* Feature Icon */}
            <motion.div
              initial={{ scale: 0, rotate: -180 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: "spring", stiffness: 200 }}
              className="relative group"
            >
              <div className="absolute -inset-4 bg-gradient-to-r from-palette-orange/20 via-palette-cream/10 to-palette-orange/20 rounded-full blur-xl group-hover:blur-2xl transition-all duration-500"></div>
              <div 
                className="relative w-24 h-24 md:w-28 md:h-28 flex items-center justify-center rounded-2xl border-2 group-hover:scale-110 transition-all duration-300"
                style={{ 
                  backgroundColor: `${heroIconColor}10`,
                  borderColor: `${heroIconColor}40`
                }}
              >
                {HeroIcon ? (
                  <HeroIcon className="w-12 h-12 md:w-16 md:h-16" style={{ color: heroIconColor }} />
                ) : isImagePath ? (
                  <Image 
                    src={heroIcon as string}
                    alt="Feature icon"
                    width={64}
                    height={64}
                    className="object-contain"
                  />
                ) : null}
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
              className="space-y-4"
            >
              <h1 className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-cream leading-tight">
                {heroTitle}
              </h1>
              <p className="text-lg md:text-xl text-palette-cream/70 max-w-2xl mx-auto">
                {heroSubtitle}
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4 }}
            >
              <Button
                onClick={handleCTA}
                size="lg"
                className="group bg-gradient-to-r from-palette-orange to-palette-orange/80 hover:from-palette-orange/90 hover:to-palette-orange/70 text-white font-bold px-8 py-6 text-lg shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 rounded-xl"
              >
                {heroCta}
                <ArrowRight className="w-5 h-5 ml-2 group-hover:translate-x-1 transition-transform" />
              </Button>
            </motion.div>
          </div>
        </Container>
      </section>

      {/* Wave Divider */}
      <div className="relative h-24 bg-palette-dark">
        <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill={paletteColors.darkLighter} opacity="0.8"/>
          <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill={paletteColors.darkLighter}/>
        </svg>
      </div>

      {/* Demo Section */}
      {demoComponent && (
        <section className="py-24 md:py-32 bg-palette-dark-lighter relative overflow-hidden">
          <Container>
            {(demoTitle || demoDescription) && (
              <div className="text-center mb-16 max-w-3xl mx-auto">
                {demoTitle && (
                  <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
                    {demoTitle}
                  </h2>
                )}
                {demoDescription && (
                  <p className="text-lg text-palette-cream/70">
                    {demoDescription}
                  </p>
                )}
              </div>
            )}
            <div className="max-w-6xl mx-auto">
              {demoComponent}
            </div>
          </Container>
        </section>
      )}

      {/* Wave Divider */}
      <div className="relative h-24 bg-palette-dark-lighter">
        <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill={paletteColors.dark} opacity="0.8"/>
          <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill={paletteColors.dark}/>
        </svg>
      </div>

      {/* How It Works Section */}
      <section className="py-24 md:py-32 bg-palette-dark">
        <Container>
          <div className="text-center mb-16 md:mb-20 max-w-3xl mx-auto">
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
              {howItWorksTitle}
            </h2>
          </div>

          <div className="max-w-6xl mx-auto space-y-16 md:space-y-24">
            {howItWorksSteps.map((step, index) => {
              const StepIcon = iconMap[step.icon];
              const isEven = index % 2 === 0;

              return (
                <motion.div
                  key={step.number}
                  initial={{ opacity: 0, y: 40 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.6, delay: index * 0.1 }}
                  className={`flex flex-col ${isEven ? 'md:flex-row' : 'md:flex-row-reverse'} gap-8 md:gap-12 items-center`}
                >
                  {/* Content Side */}
                  <div className="flex-1 text-center md:text-left">
                    <div className="inline-flex items-center gap-4 mb-6">
                      <div className="w-12 h-12 rounded-full bg-palette-orange/10 border-2 border-palette-orange flex items-center justify-center">
                        <span className="text-xl font-black text-palette-orange">{step.number}</span>
                      </div>
                      <div className="w-12 h-12 rounded-xl bg-palette-orange/10 flex items-center justify-center">
                        <StepIcon className="w-6 h-6 text-palette-orange" />
                      </div>
                    </div>
                    
                    <h3 className="text-2xl md:text-3xl font-bold text-palette-cream mb-4">
                      {step.title}
                    </h3>
                    
                    <p className="text-palette-cream/70 text-lg leading-relaxed">
                      {step.description}
                    </p>
                  </div>

                  {/* Visual Side */}
                  {step.visualElement && (
                    <div className="flex-1 flex items-center justify-center">
                      <div className="w-full max-w-md">
                        {step.visualElement}
                      </div>
                    </div>
                  )}
                </motion.div>
              );
            })}
          </div>
        </Container>
      </section>

      {/* Wave Divider */}
      <div className="relative h-24 bg-palette-dark">
        <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill={paletteColors.darkLighter} opacity="0.8"/>
          <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill={paletteColors.darkLighter}/>
        </svg>
      </div>

      {/* Feature Highlights Section */}
      <section className="py-24 md:py-32 bg-palette-dark-lighter">
        <Container>
          <div className="text-center mb-16 max-w-3xl mx-auto">
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
              {highlightsTitle}
            </h2>
            {highlightsSubtitle && (
              <p className="text-lg text-palette-cream/70">
                {highlightsSubtitle}
              </p>
            )}
          </div>

          <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {highlights.map((highlight, index) => {
              const HighlightIcon = iconMap[highlight.icon];
              const color = highlight.color || paletteColors.orange;

              return (
                <motion.div
                  key={index}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.5, delay: index * 0.1 }}
                  className="group bg-palette-dark border border-palette-cream/10 hover:border-palette-orange/30 rounded-2xl p-6 transition-all duration-300 hover:scale-105 hover:shadow-xl"
                >
                  <div 
                    className="w-14 h-14 rounded-xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform"
                    style={{ backgroundColor: `${color}10` }}
                  >
                    <HighlightIcon className="w-7 h-7" style={{ color }} />
                  </div>

                  <h3 className="text-xl font-bold text-palette-cream mb-3 group-hover:text-palette-orange transition-colors">
                    {highlight.title}
                  </h3>
                  
                  <p className="text-palette-cream/70 leading-relaxed">
                    {highlight.description}
                  </p>
                </motion.div>
              );
            })}
          </div>
        </Container>
      </section>


      {/* Use Cases Section */}
      {useCases && useCases.length > 0 && (
        <>
          <div className="relative h-24 bg-palette-dark-lighter">
            <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill={paletteColors.dark} opacity="0.8"/>
              <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill={paletteColors.dark}/>
            </svg>
          </div>
          <section className="py-24 md:py-32 bg-palette-dark">
            <Container>
              <div className="text-center mb-16 max-w-3xl mx-auto">
                {useCasesTitle && (
                  <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
                    {useCasesTitle}
                  </h2>
                )}
                {useCasesSubtitle && (
                  <p className="text-lg text-palette-cream/70">
                    {useCasesSubtitle}
                  </p>
                )}
              </div>

              <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {useCases.map((useCase, index) => {
                  const UseCaseIcon = useCase.icon ? iconMap[useCase.icon] : null;

                  return (
                    <motion.div
                      key={index}
                      initial={{ opacity: 0, y: 20 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true }}
                      transition={{ duration: 0.5, delay: index * 0.1 }}
                      className="group bg-palette-dark-lighter border border-palette-cream/10 hover:border-palette-orange/30 rounded-2xl p-6 transition-all duration-300 hover:scale-105 hover:shadow-xl"
                    >
                      {UseCaseIcon && (
                        <div className="w-14 h-14 bg-palette-orange/10 rounded-xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                          <UseCaseIcon className="w-7 h-7 text-palette-orange" />
                        </div>
                      )}

                      <h3 className="text-xl font-bold text-palette-cream mb-3 group-hover:text-palette-orange transition-colors">
                        {useCase.title}
                      </h3>

                      {useCase.description && (
                        <p className="text-palette-cream/70 leading-relaxed">
                          {useCase.description}
                        </p>
                      )}
                    </motion.div>
                  );
                })}
              </div>
            </Container>
          </section>
          <div className="relative h-24 bg-palette-dark">
            <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill={paletteColors.darkLighter} opacity="0.8"/>
              <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill={paletteColors.darkLighter}/>
            </svg>
          </div>
        </>
      )}

      {/* FAQ Section */}
      {faqItems && faqItems.length > 0 && (
        <section className="py-24 md:py-32 bg-palette-dark-lighter">
          <Container>
            <div className="text-center mb-16 max-w-3xl mx-auto">
              {faqTitle && (
                <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
                  {faqTitle}
                </h2>
              )}
            </div>

            <div className="max-w-3xl mx-auto space-y-4">
              {faqItems.map((item, index) => (
                <FaqAccordionItem key={index} question={item.question} answer={item.answer} index={index} />
              ))}
            </div>
          </Container>
        </section>
      )}

      {/* Related Features Section */}
      <section className="py-24 md:py-32 bg-palette-dark-lighter">
        <Container>
          <div className="text-center mb-16 max-w-3xl mx-auto">
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
              {relatedFeaturesTitle}
            </h2>
          </div>

          <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-6">
            {relatedFeatures.map((feature, index) => {
              const FeatureIcon = iconMap[feature.icon];

              return (
                <motion.div
                  key={feature.slug}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.5, delay: index * 0.1 }}
                  onClick={() => router.push(`/features/${feature.slug}`)}
                  className="group bg-palette-dark border border-palette-cream/10 hover:border-palette-orange/30 rounded-2xl p-6 transition-all duration-300 hover:scale-105 hover:shadow-xl cursor-pointer"
                >
                  <div className="w-14 h-14 bg-palette-orange/10 rounded-xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                    <FeatureIcon className="w-7 h-7 text-palette-orange" />
                  </div>

                  <h3 className="text-xl font-bold text-palette-cream mb-3 group-hover:text-palette-orange transition-colors">
                    {feature.title}
                  </h3>
                  
                  <p className="text-palette-cream/70 leading-relaxed mb-4">
                    {feature.description}
                  </p>

                  <div className="flex items-center gap-2 text-palette-orange font-semibold text-sm">
                    Learn more
                    <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                  </div>
                </motion.div>
              );
            })}
          </div>
        </Container>
      </section>

      {/* Wave Divider */}
      <div className="relative h-24 bg-palette-dark-lighter">
        <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill={paletteColors.dark} opacity="0.8"/>
          <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill={paletteColors.dark}/>
        </svg>
      </div>

      {/* Final CTA Section */}
      <section className="py-32 bg-palette-dark relative overflow-hidden">
        <div className="absolute inset-0 pointer-events-none opacity-30">
          <div className="absolute top-1/4 -left-20 w-96 h-96 bg-palette-orange/10 rounded-full blur-3xl"></div>
          <div className="absolute bottom-1/4 -right-20 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl"></div>
        </div>

        <Container>
          <div className="relative max-w-5xl mx-auto">
            <div className="bg-gradient-to-br from-palette-dark-lighter via-palette-dark to-palette-dark-lighter rounded-3xl border border-palette-orange/20 p-12 md:p-16 text-center relative overflow-hidden">
              <div className="absolute top-0 left-0 w-32 h-32 bg-gradient-to-br from-palette-orange/10 to-transparent rounded-br-full"></div>
              <div className="absolute bottom-0 right-0 w-32 h-32 bg-gradient-to-tl from-palette-orange/10 to-transparent rounded-tl-full"></div>
              
              <div className="relative z-10 space-y-8">
                <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6 leading-tight">
                  {ctaTitle}
                </h2>
                
                <p className="text-lg md:text-xl text-palette-cream/70 max-w-2xl mx-auto leading-relaxed">
                  {ctaDescription}
                </p>
                
                <div className="pt-4">
                  <Button
                    onClick={handleCTA}
                    size="lg"
                    className="group bg-gradient-to-r from-palette-orange to-palette-orange/80 hover:from-palette-orange/90 hover:to-palette-orange/70 text-white font-bold px-10 py-7 text-lg shadow-2xl hover:shadow-palette-orange/20 hover:scale-105 transition-all duration-300 rounded-xl relative overflow-hidden"
                  >
                    <span className="relative z-10 flex items-center">
                      {ctaButton}
                      <ArrowRight className="w-5 h-5 ml-2 group-hover:translate-x-1 transition-transform" />
                    </span>
                    <div className="absolute inset-0 bg-gradient-to-r from-white/0 via-white/10 to-white/0 translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-1000"></div>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
