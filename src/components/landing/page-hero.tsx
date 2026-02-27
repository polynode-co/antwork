import React from 'react';
import Image from 'next/image';

interface PageHeroProps {
  title: string;
  description: string;
  children?: React.ReactNode;
}

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function PageHero({ title, description, children }: PageHeroProps) {
  return (
    <section className="relative bg-palette-dark overflow-hidden min-h-[70vh] flex flex-col items-center justify-center text-center pt-32 md:pt-40 pb-20">
      {/* Scattered Ants Decoration - Hidden on mobile */}
      <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
        <Image src="/logo.svg" alt="Antwork" width={40} height={40} className="absolute top-[10%] left-[15%] opacity-10 transform -rotate-12 brightness-0 invert" loading="lazy" />
        <Image src="/logo.svg" alt="Antwork" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-8 transform rotate-45 brightness-0 invert" loading="lazy" />
        <Image src="/logo.svg" alt="Antwork" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-12 transform rotate-12 brightness-0 invert" loading="lazy" />
        <Image src="/logo.svg" alt="Antwork" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-10 transform -rotate-30 brightness-0 invert" loading="lazy" />
        <Image src="/logo.svg" alt="Antwork" width={45} height={45} className="absolute bottom-[15%] right-[25%] opacity-8 transform rotate-20 brightness-0 invert" loading="lazy" />
        <Image src="/logo.svg" alt="Antwork" width={28} height={28} className="absolute top-[60%] left-[25%] opacity-10 transform -rotate-15 brightness-0 invert" loading="lazy" />
        <Image src="/logo.svg" alt="Antwork" width={32} height={32} className="absolute top-[15%] left-[8%] opacity-8 transform rotate-60 brightness-0 invert" loading="lazy" />
        <Image src="/logo.svg" alt="Antwork" width={38} height={38} className="absolute bottom-[40%] right-[10%] opacity-12 transform -rotate-25 brightness-0 invert" loading="lazy" />
      </div>

      <Container>
        <div className="flex flex-col items-center gap-6 max-w-4xl mx-auto">
          <h1 className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-cream leading-tight relative z-10">
            {title}
          </h1>
          
          <p className="text-lg md:text-xl text-palette-cream/70 max-w-2xl relative z-10">
            {description}
          </p>

          {children && <div className="relative z-10">{children}</div>}
        </div>
      </Container>
    </section>
  );
}
