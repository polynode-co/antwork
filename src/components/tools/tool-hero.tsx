import React from 'react';

interface ToolHeroProps {
  title: string;
  description: string;
  badge?: string;
  icon?: React.ReactNode;
}

export default function ToolHero({ title, description, badge, icon }: ToolHeroProps) {
  return (
    <section className="flex flex-col items-center text-center pt-32 md:pt-40 pb-12 px-4">
      {badge && (
        <span className="inline-flex items-center gap-2 px-4 py-1.5 bg-palette-orange/10 text-palette-orange rounded-full font-jetbrains text-[11px] font-semibold mb-4">
          {icon}
          {badge}
        </span>
      )}

      <h1 className="text-4xl sm:text-5xl md:text-[48px] font-bold text-white leading-tight mb-4">
        {title}
      </h1>

      <p className="text-base text-[#777777] max-w-xl leading-relaxed">
        {description}
      </p>
    </section>
  );
}
