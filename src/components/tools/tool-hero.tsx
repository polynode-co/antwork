import React from 'react';
import Image from 'next/image';

interface ToolHeroProps {
  title: string;
  description: string;
  badge?: string;
}

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function ToolHero({ title, description, badge }: ToolHeroProps) {
  return (
    <section className="relative bg-palette-dark overflow-hidden py-16 md:py-24">
      {/* Scattered Ants Decoration - Hidden on mobile */}
      <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
        <Image src="/logo.svg" alt="Antwork" width={40} height={40} className="absolute top-[10%] left-[15%] opacity-10 transform -rotate-12 brightness-0 invert" loading="lazy" />
        <Image src="/logo.svg" alt="Antwork" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-8 transform rotate-45 brightness-0 invert" loading="lazy" />
        <Image src="/logo.svg" alt="Antwork" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-12 transform rotate-12 brightness-0 invert" loading="lazy" />
        <Image src="/logo.svg" alt="Antwork" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-10 transform -rotate-30 brightness-0 invert" loading="lazy" />
      </div>

      <Container>
        <div className="flex flex-col items-center text-center gap-6 max-w-4xl mx-auto">
          {badge && (
            <span className="inline-flex items-center gap-2 px-4 py-2 bg-palette-orange/10 text-palette-orange rounded-full text-sm font-semibold">
              {badge}
            </span>
          )}
          
          <h1 className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-cream leading-tight relative z-10">
            {title}
          </h1>
          
          <p className="text-lg md:text-xl text-palette-cream/70 max-w-2xl relative z-10">
            {description}
          </p>
        </div>
      </Container>
    </section>
  );
}
