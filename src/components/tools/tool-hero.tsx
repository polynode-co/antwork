import React from 'react';

interface ToolHeroProps {
  title: string;
  description: string;
  badge?: string;
  icon?: React.ReactNode;
  /** Server-rendered breadcrumb trail, so it lands in the initial HTML. */
  breadcrumb?: React.ReactNode;
}

export default function ToolHero({ title, description, badge, icon, breadcrumb }: ToolHeroProps) {
  return (
    <section className="flex flex-col items-center text-center pt-32 md:pt-40 pb-12 px-4">
      {breadcrumb && <div className="mb-5">{breadcrumb}</div>}

      {badge && (
        <span className="inline-flex items-center gap-2 px-4 py-1.5 bg-[#FF6D1F]/10 text-[#FF6D1F] rounded-full font-sans text-[11px] font-semibold mb-4">
          {icon}
          {badge}
        </span>
      )}

      <h1 className="text-4xl sm:text-5xl md:text-[52px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.08] mb-4">
        {title}
      </h1>

      <p className="font-sans text-base text-[#555555] max-w-xl leading-[1.65]">
        {description}
      </p>
    </section>
  );
}
