import Link from 'next/link'

export default function NotFound() {
  return (
    <div className="min-h-screen bg-[#0A0A0A] flex flex-col items-center justify-center px-4">
      <div className="text-center max-w-lg">
        {/* Giant 404 watermark */}
        <div className="font-jetbrains text-[160px] sm:text-[200px] font-extrabold text-[#1a1a1a] leading-none select-none" aria-hidden="true">
          404
        </div>

        {/* Title */}
        <h1 className="font-jetbrains text-xl font-bold text-[#FAFAFA] -mt-8 sm:-mt-12 mb-3">
          {'// page not found'}
        </h1>

        {/* Description */}
        <p className="font-jetbrains text-xs text-[#4B5563] leading-relaxed mb-8 max-w-sm mx-auto">
          the route you requested doesn&apos;t exist.
          <br />
          check the url or go back to safety.
        </p>

        {/* CTAs */}
        <div className="flex flex-col sm:flex-row gap-3 justify-center mb-10">
          <Link
            href="/"
            className="inline-flex items-center justify-center px-6 py-2.5 bg-[#FF6D1F] text-[#0A0A0A] font-jetbrains text-xs font-semibold hover:bg-[#FF6D1F]/90 transition-colors"
          >
            $ go home
          </Link>
          <Link
            href="/blog"
            className="inline-flex items-center justify-center px-6 py-2.5 border border-[#2a2a2a] text-[#9CA3AF] font-jetbrains text-xs font-medium hover:text-[#FAFAFA] hover:border-[#3a3a3a] transition-colors"
          >
            {'// read the journal'}
          </Link>
        </div>

        {/* Separator + links */}
        <div className="w-48 h-px bg-[#1a1a1a] mx-auto mb-6" />
        <div className="flex items-center justify-center gap-4">
          <Link
            href="/pricing"
            className="font-jetbrains text-[10px] text-[#4B5563] hover:text-[#9CA3AF] transition-colors"
          >
            pricing
          </Link>
          <span className="font-jetbrains text-[10px] text-[#333]">·</span>
          <a
            href="mailto:support@antwork.io"
            className="font-jetbrains text-[10px] text-[#4B5563] hover:text-[#9CA3AF] transition-colors"
          >
            contact
          </a>
        </div>
      </div>
    </div>
  )
}
