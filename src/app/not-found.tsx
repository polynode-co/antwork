import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { raisedClass } from '@/components/ui/raised-button'

export default function NotFound() {
  return (
    <div className="min-h-screen bg-[#FDFCF9] text-[#1A1A1A] flex flex-col items-center justify-center px-6 py-12">
      <div className="flex flex-col items-center text-center max-w-[560px] w-full">
        {/* Eyebrow */}
        <div className="flex items-center gap-2.5 mb-7">
          <span className="w-7 h-px bg-[#FF6D1F]" />
          <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F]">
            ERROR 404
          </span>
          <span className="w-7 h-px bg-[#FF6D1F]" />
        </div>

        {/* Giant number */}
        <div
          className="font-playfair font-semibold leading-none select-none text-[140px] sm:text-[180px] md:text-[200px] text-[#1A1A1A] tracking-[-0.04em]"
          aria-hidden="true"
        >
          404
        </div>

        {/* Title */}
        <h1 className="font-playfair font-semibold text-[#1A1A1A] text-[28px] sm:text-[34px] md:text-[40px] leading-[1.1] tracking-[-0.025em] mt-4">
          Page not found
        </h1>

        {/* Description */}
        <p className="font-sans text-[#555555] text-[15px] md:text-[16px] leading-[1.55] mt-4 max-w-[440px]">
          The route you requested doesn&apos;t exist. Check the URL, or head back to safety.
        </p>

        {/* CTAs */}
        <div className="flex flex-col sm:flex-row items-center gap-3.5 mt-9">
          <Link
            href="/"
            className={raisedClass(
              'primary',
              'gap-2 px-6 py-3 font-sans text-[14px] font-semibold'
            )}
          >
            Go home
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <Link
            href="/blog"
            className={raisedClass(
              'neutral',
              'gap-2 px-6 py-3 font-sans text-[14px] font-semibold'
            )}
          >
            Read the journal
          </Link>
        </div>

        {/* Separator + footer links */}
        <div className="w-48 h-px bg-[#E5E2DC] mt-12 mb-5" />
        <div className="flex items-center gap-4">
          <Link
            href="/pricing"
            className="font-sans text-[12px] text-[#777777] hover:text-[#1A1A1A] transition-colors"
          >
            Pricing
          </Link>
          <span className="text-[#CCCCCC]">·</span>
          <Link
            href="/contact"
            className="font-sans text-[12px] text-[#777777] hover:text-[#1A1A1A] transition-colors"
          >
            Contact
          </Link>
          <span className="text-[#CCCCCC]">·</span>
          <Link
            href="/features"
            className="font-sans text-[12px] text-[#777777] hover:text-[#1A1A1A] transition-colors"
          >
            Features
          </Link>
        </div>
      </div>
    </div>
  )
}
