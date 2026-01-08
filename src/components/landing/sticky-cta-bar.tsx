"use client";

import React, { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRouter, usePathname } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { X } from 'lucide-react';

export default function StickyCtaBar() {
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useAuth();
  const [isVisible, setIsVisible] = useState(false);
  const [isFormFocused, setIsFormFocused] = useState(false);
  const [websiteUrl, setWebsiteUrl] = useState('');
  const heroRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    // Find hero section - try multiple times in case DOM isn't ready
    const findHero = () => {
      heroRef.current = document.getElementById('hero') || null;
      if (!heroRef.current) {
        // Retry after a short delay if not found initially
        setTimeout(() => {
          heroRef.current = document.getElementById('hero') || null;
        }, 100);
      }
    };
    findHero();
  }, []);

  useEffect(() => {
    // Hide on pricing page
    if (pathname?.includes('/pricing')) {
      setIsVisible(false);
      return;
    }

    // Check FAQ state
    const checkFAQState = () => {
      const openFAQs = document.querySelectorAll('[data-faq-open="true"]');
      return openFAQs.length > 0;
    };

    const handleScroll = () => {
      // Don't show if form is focused or FAQ is open
      const hasOpenFAQ = checkFAQState();
      if (isFormFocused || hasOpenFAQ) {
        setIsVisible(false);
        return;
      }

      // Try to find hero element if not already found
      if (!heroRef.current) {
        heroRef.current = document.getElementById('hero');
      }

      const heroElement = heroRef.current;
      
      if (!heroElement) {
        // If hero element not found, don't show (safer default)
        setIsVisible(false);
        return;
      }

      const heroRect = heroElement.getBoundingClientRect();
      const heroBottom = heroRect.bottom;
      
      // Only show when hero section is completely scrolled past (off-screen)
      // heroBottom < 0 means the entire hero section is above the viewport
      // This ensures the sticky CTA only appears after user has left the hero section
      if (heroBottom < 0) {
        setIsVisible(true);
      } else {
        // Hide when hero is still visible (even partially)
        setIsVisible(false);
      }
    };

    // Check for form focus/blur events (but not on sticky CTA's own input)
    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      // Don't hide if focusing on sticky CTA's own input
      const stickyCtaInput = target.closest('[data-sticky-cta]');
      if (stickyCtaInput) {
        return;
      }
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
        setIsFormFocused(true);
        setIsVisible(false);
      }
    };

    const handleFocusOut = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      // Don't process blur from sticky CTA's own input
      const stickyCtaInput = target.closest('[data-sticky-cta]');
      if (stickyCtaInput) {
        return;
      }
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
        setIsFormFocused(false);
        // Re-check visibility after a short delay
        setTimeout(() => {
          handleScroll();
        }, 100);
      }
    };

    const handleScrollWithFAQ = () => {
      const hasOpenFAQ = checkFAQState();
      if (!hasOpenFAQ && !isFormFocused) {
        handleScroll();
      } else {
        setIsVisible(false);
      }
    };

    // Monitor FAQ card clicks
    const handleDocumentClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const faqCard = target.closest('[data-faq-card]');
      if (faqCard) {
        setTimeout(() => {
          handleScrollWithFAQ();
        }, 100);
      }
    };

    window.addEventListener('scroll', handleScrollWithFAQ, { passive: true });
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);
    document.addEventListener('click', handleDocumentClick);

    // Initial check
    handleScrollWithFAQ();

    // Periodic check for FAQ state (in case state changes without click)
    const faqCheckInterval = setInterval(() => {
      handleScrollWithFAQ();
    }, 500);

    return () => {
      window.removeEventListener('scroll', handleScrollWithFAQ);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
      document.removeEventListener('click', handleDocumentClick);
      clearInterval(faqCheckInterval);
    };
  }, [isFormFocused, pathname]);

  // Handle form submission - same as hero section
  const handleWebsiteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (websiteUrl.trim()) {
      const url = websiteUrl.trim().startsWith('http') ? websiteUrl.trim() : `https://${websiteUrl.trim()}`;
      if (user) {
        router.push(`/onboarding?website=${encodeURIComponent(url)}`);
      } else {
        router.push(`/login?redirect=/onboarding&website=${encodeURIComponent(url)}`);
      }
    }
  };

  if (!isVisible) return null;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 animate-slide-up" data-sticky-cta>
      <div className="bg-[#222222] border-t border-gray-700 shadow-lg">
        <div className="container mx-auto px-4 py-3 md:py-4">
          <form onSubmit={handleWebsiteSubmit} className="w-full">
            <div className="flex flex-col sm:flex-row gap-3 items-center w-full max-w-4xl mx-auto">
              {/* Input Field - Same as hero */}
              <div className="flex-1 w-full min-w-0">
                <Input
                  type="text"
                  placeholder="website.com"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  className="w-full h-12 md:h-14 text-base border-2 border-palette-orange/40 focus:border-palette-orange rounded-xl px-4 md:px-6 bg-white shadow-lg placeholder:text-palette-navy/50 text-[#222222]"
                />
              </div>
              
              {/* CTA Button - Same as hero */}
              <Button
                type="submit"
                size="lg"
                className="flex-1 w-full min-w-0 bg-palette-orange hover:bg-palette-orange/90 text-white font-bold px-6 md:px-10 h-12 md:h-14 text-base shadow-[0_15px_35px_-5px_rgba(255,109,31,0.5),0_5px_15px_rgba(255,109,31,0.3)] hover:shadow-[0_25px_50px_-10px_rgba(255,109,31,0.6),0_10px_20px_rgba(255,109,31,0.4)] hover:scale-105 transition-all duration-300 rounded-xl"
              >
                Generate My First Posts
                <svg className="w-4 h-4 md:w-5 md:h-5 ml-2 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                </svg>
              </Button>

              {/* Close Button */}
              <button
                type="button"
                onClick={() => setIsVisible(false)}
                className="flex items-center justify-center w-8 h-8 rounded-full hover:bg-gray-700 transition-colors flex-shrink-0"
                aria-label="Close"
              >
                <X className="w-4 h-4 text-gray-300" />
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}







