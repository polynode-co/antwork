import Link from 'next/link'

// Cute confused ant SVG illustration
function ConfusedAnt() {
  return (
    <svg
      width="200"
      height="200"
      viewBox="0 0 200 200"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="w-48 h-48 md:w-64 md:h-64"
    >
      {/* Body segments */}
      <ellipse cx="100" cy="140" rx="35" ry="25" fill="#4A3728" />
      <ellipse cx="100" cy="105" rx="25" ry="20" fill="#5D4637" />
      <ellipse cx="100" cy="75" rx="30" ry="25" fill="#4A3728" />

      {/* Eyes */}
      <circle cx="88" cy="68" r="10" fill="white" />
      <circle cx="112" cy="68" r="10" fill="white" />
      <circle cx="90" cy="70" r="5" fill="#2D1F15" />
      <circle cx="114" cy="70" r="5" fill="#2D1F15" />
      {/* Eye shine */}
      <circle cx="92" cy="68" r="2" fill="white" />
      <circle cx="116" cy="68" r="2" fill="white" />

      {/* Confused eyebrows */}
      <path
        d="M78 58 Q88 54 98 60"
        stroke="#2D1F15"
        strokeWidth="3"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M122 58 Q112 54 102 60"
        stroke="#2D1F15"
        strokeWidth="3"
        strokeLinecap="round"
        fill="none"
      />

      {/* Antennae */}
      <path
        d="M85 55 Q75 35 65 25"
        stroke="#4A3728"
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M115 55 Q125 35 135 25"
        stroke="#4A3728"
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />
      {/* Antenna tips */}
      <circle cx="65" cy="25" r="5" fill="#E86C3A" />
      <circle cx="135" cy="25" r="5" fill="#E86C3A" />

      {/* Question mark above head */}
      <text
        x="145"
        y="50"
        fontSize="36"
        fontWeight="bold"
        fill="#E86C3A"
        fontFamily="system-ui"
      >
        ?
      </text>

      {/* Legs */}
      {/* Left legs */}
      <path
        d="M70 110 Q50 100 35 115"
        stroke="#4A3728"
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M68 130 Q45 130 30 145"
        stroke="#4A3728"
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M70 150 Q50 160 40 180"
        stroke="#4A3728"
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />

      {/* Right legs */}
      <path
        d="M130 110 Q150 100 165 115"
        stroke="#4A3728"
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M132 130 Q155 130 170 145"
        stroke="#4A3728"
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M130 150 Q150 160 160 180"
        stroke="#4A3728"
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />

      {/* Mouth (confused/wavy) */}
      <path
        d="M90 88 Q95 92 100 88 Q105 84 110 88"
        stroke="#2D1F15"
        strokeWidth="2"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  )
}

export default function NotFound() {
  return (
    <div className="min-h-screen bg-[#1a1612] flex flex-col items-center justify-center px-4">
      <div className="text-center max-w-md">
        {/* Ant illustration */}
        <div className="mb-8 flex justify-center">
          <ConfusedAnt />
        </div>

        {/* Error message */}
        <h1 className="text-6xl font-bold text-[#f3e7d0] mb-4">404</h1>
        <h2 className="text-2xl font-semibold text-[#f3e7d0] mb-3">
          Page Not Found
        </h2>
        <p className="text-[#f3e7d0]/70 mb-8">
          Oops! This ant got lost and couldn&apos;t find the page you&apos;re looking for.
          Let&apos;s get you back on track.
        </p>

        {/* Navigation links */}
        <div className="flex flex-col sm:flex-row gap-4 justify-center">
          <Link
            href="/"
            className="inline-flex items-center justify-center px-6 py-3 bg-[#E86C3A] text-white font-semibold rounded-lg hover:bg-[#E86C3A]/90 transition-colors shadow-lg"
          >
            Go Home
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center justify-center px-6 py-3 border border-[#f3e7d0]/20 text-[#f3e7d0] font-semibold rounded-lg hover:bg-[#f3e7d0]/10 transition-colors"
          >
            Sign In
          </Link>
        </div>

        {/* Additional helpful links */}
        <div className="mt-12 pt-8 border-t border-[#f3e7d0]/10">
          <p className="text-[#f3e7d0]/50 text-sm mb-4">Looking for something else?</p>
          <div className="flex flex-wrap justify-center gap-4 text-sm">
            <Link
              href="/pricing"
              className="text-[#f3e7d0]/70 hover:text-[#E86C3A] transition-colors"
            >
              Pricing
            </Link>
            <span className="text-[#f3e7d0]/30">|</span>
            <Link
              href="/docs"
              className="text-[#f3e7d0]/70 hover:text-[#E86C3A] transition-colors"
            >
              Documentation
            </Link>
            <span className="text-[#f3e7d0]/30">|</span>
            <a
              href="mailto:support@antwork.io"
              className="text-[#f3e7d0]/70 hover:text-[#E86C3A] transition-colors"
            >
              Contact Support
            </a>
          </div>
        </div>
      </div>
    </div>
  )
}
