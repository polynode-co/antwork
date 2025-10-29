import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Linkedin, Mail } from 'lucide-react';

interface FooterProps {
  className?: string;
}

const Logo = ({ name, icon, className }: { name: string, icon: React.ReactNode, className?: string }) => (
  <div className={`flex items-center space-x-3 ${className || ''}`}>
    <div className="flex items-center justify-center h-10">
      {icon}
    </div>
    <span className="font-bold text-xl leading-none flex items-start pt-1">{name}</span>
  </div>
);

export function Footer({ className }: FooterProps) {
  const currentYear = new Date().getFullYear();

  return (
    <footer className={`bg-palette-navy border-t border-palette-gold/20 text-palette-cream ${className || ''}`}>
      <div className="container mx-auto px-6">
        {/* Main Footer Content */}
        <div className="py-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-12">
          {/* Brand Section */}
          <div className="space-y-4">
            <Logo 
              name={process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} 
              className="text-palette-cream"
              icon={
                <Image 
                  src="/logo.svg" 
                  alt={`${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} Logo`} 
                  width={40} 
                  height={40} 
                  className="filter brightness-0 invert object-contain" 
                />
              }
            />
            <p className="text-palette-cream/70 text-sm leading-relaxed">
              AI-powered social media automation for creators and businesses. Post smarter, grow faster.
            </p>
            {/* Social Links */}
            <div className="flex space-x-4 pt-2">
              <a 
                href="https://www.linkedin.com/company/antworkx/" 
                target="_blank" 
                rel="noopener noreferrer"
                className="w-10 h-10 rounded-full bg-palette-cream/10 hover:bg-palette-gold/20 flex items-center justify-center transition-colors group"
                aria-label="LinkedIn"
              >
                <Linkedin className="w-5 h-5 text-palette-cream/70 group-hover:text-palette-gold transition-colors" />
              </a>
              <a 
                href="mailto:hello@antwork.io" 
                className="w-10 h-10 rounded-full bg-palette-cream/10 hover:bg-palette-gold/20 flex items-center justify-center transition-colors group"
                aria-label="Email"
              >
                <Mail className="w-5 h-5 text-palette-cream/70 group-hover:text-palette-gold transition-colors" />
              </a>
            </div>
          </div>

          {/* Product Links */}
          <div>
            <h3 className="font-semibold text-palette-gold text-sm uppercase tracking-wider mb-4">
              Product
            </h3>
            <ul className="space-y-3">
              <li>
                <Link 
                  href="/#features" 
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  Features
                </Link>
              </li>
              <li>
                <Link 
                  href="/pricing" 
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  Pricing
                </Link>
              </li>
              <li>
                <Link 
                  href="/#how-it-works" 
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  How It Works
                </Link>
              </li>
              <li>
                <Link 
                  href="/#testimonials" 
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  Testimonials
                </Link>
              </li>
            </ul>
          </div>

          {/* Company Links */}
          <div>
            <h3 className="font-semibold text-palette-gold text-sm uppercase tracking-wider mb-4">
              Company
            </h3>
            <ul className="space-y-3">
              <li>
                <Link 
                  href="/#about" 
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  About Us
                </Link>
              </li>
              <li>
                <Link 
                  href="/login" 
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  Sign In
                </Link>
              </li>
            </ul>
          </div>

          {/* Legal Links */}
          <div>
            <h3 className="font-semibold text-palette-gold text-sm uppercase tracking-wider mb-4">
              Legal
            </h3>
            <ul className="space-y-3">
              <li>
                <Link 
                  href="/privacy" 
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link 
                  href="/terms" 
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  Terms of Service
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="py-6 border-t border-palette-cream/10">
          <div className="flex flex-col md:flex-row justify-between items-center space-y-4 md:space-y-0">
            <p className="text-palette-cream/60 text-sm">
              © {currentYear} {process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'}. All rights reserved.
            </p>
            <div className="flex items-center space-x-6 text-sm">
              <span className="text-palette-cream/60">
                Made with <span className="text-palette-gold">♥</span> for creators
              </span>
              <div className="flex items-center space-x-2">
                <span className="text-palette-cream/60 text-sm">
                  Part of
                </span>
                <a 
                  href="https://polynode.co" 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="flex items-center space-x-2 hover:opacity-80 transition-opacity"
                >
                  <Image 
                    src="/polynode-logo.svg" 
                    alt="Polynode Logo" 
                    width={20} 
                    height={20} 
                    className="object-contain" 
                  />
                  <span className="text-palette-gold hover:text-palette-gold/80 transition-colors font-medium">
                    Polynode
                  </span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
