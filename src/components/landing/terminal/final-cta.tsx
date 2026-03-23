import React from 'react'
import { Link } from '@/i18n/routing'

export default function FinalCta() {
  return (
    <section className="flex flex-col items-center px-6 md:px-[120px] py-24 gap-8 bg-[#0F0F0F] border-t border-[#1a1a1a]">
      <h2 className="font-jetbrains text-3xl sm:text-4xl md:text-5xl font-bold text-[#FAFAFA] lowercase leading-[1.1] text-center max-w-[700px]">
        stop clicking.{'\n'}start shipping.
      </h2>
      <p className="font-ibm-plex text-base text-[#6B7280] text-center max-w-[600px] leading-relaxed lowercase">
        your social media should run like your code. automated, version-controlled, and always on brand.
      </p>

      <div className="flex flex-col sm:flex-row items-center gap-4">
        <Link
          href="/login"
          className="inline-flex items-center px-10 py-4 bg-palette-orange font-jetbrains text-base font-medium text-[#0A0A0A] lowercase hover:bg-palette-orange/90 transition-colors"
        >
          $ start free trial
        </Link>
        <Link
          href="/docs"
          className="inline-flex items-center px-10 py-4 border border-[#2a2a2a] font-jetbrains text-base text-[#FAFAFA] lowercase hover:border-[#3a3a3a] transition-colors"
        >
          view api docs &gt;&gt;
        </Link>
      </div>

      <span className="font-ibm-plex text-xs text-[#4B5563] lowercase">
        free trial. no credit card. cancel anytime.
      </span>
    </section>
  )
}
