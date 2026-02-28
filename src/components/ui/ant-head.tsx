"use client";

import React from "react";

/**
 * AntHead — Stylized ant head icon with animated antennae.
 *
 * Props:
 * - `size`: preset size (sm/md/lg/xl) or omit and control via className
 * - `animate`: continuously animate head wiggle + antennae
 * - `hoverAnimate`: animate on hover only
 * - `className`: additional classes (overrides size if both provided)
 */
export function AntHead({
  size = "md",
  animate = false,
  hoverAnimate = false,
  className,
}: {
  size?: "sm" | "md" | "lg" | "xl";
  animate?: boolean;
  hoverAnimate?: boolean;
  className?: string;
}) {
  const sizes = { sm: "w-6 h-6", md: "w-9 h-9", lg: "w-11 h-11", xl: "w-64 h-64" };
  const cls = [
    className || sizes[size],
    "text-palette-orange",
    animate ? "ant-head-animate" : "",
    hoverAnimate && !animate ? "ant-head-hover" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      <style>{`
        @keyframes ant-head-wiggle {
          0%, 100% { transform: rotate(0deg); }
          20% { transform: rotate(6deg); }
          40% { transform: rotate(-5deg); }
          60% { transform: rotate(4deg); }
          80% { transform: rotate(-3deg); }
        }
        @keyframes ant-antenna-left {
          0%, 100% { transform: rotate(0deg); }
          25% { transform: rotate(-12deg); }
          50% { transform: rotate(4deg); }
          75% { transform: rotate(-8deg); }
        }
        @keyframes ant-antenna-right {
          0%, 100% { transform: rotate(0deg); }
          25% { transform: rotate(12deg); }
          50% { transform: rotate(-4deg); }
          75% { transform: rotate(8deg); }
        }
        .ant-head-animate .ant-head-group {
          animation: ant-head-wiggle 0.8s ease-in-out infinite;
          transform-origin: 50% 55%;
        }
        .ant-head-animate .ant-antenna-l {
          animation: ant-antenna-left 0.6s ease-in-out infinite;
          transform-origin: 36% 38%;
        }
        .ant-head-animate .ant-antenna-r {
          animation: ant-antenna-right 0.6s ease-in-out infinite 0.1s;
          transform-origin: 64% 38%;
        }
        .ant-head-hover:hover .ant-head-group {
          animation: ant-head-wiggle 0.8s ease-in-out infinite;
          transform-origin: 50% 55%;
        }
        .ant-head-hover:hover .ant-antenna-l {
          animation: ant-antenna-left 0.6s ease-in-out infinite;
          transform-origin: 36% 38%;
        }
        .ant-head-hover:hover .ant-antenna-r {
          animation: ant-antenna-right 0.6s ease-in-out infinite 0.1s;
          transform-origin: 64% 38%;
        }
      `}</style>
      <svg viewBox="0 -8 100 118" className={cls} fill="currentColor">
        <g className="ant-head-group">
          {/* Left antenna */}
          <g className="ant-antenna-l">
            <path
              d="M36 38 Q32 26 26 18 Q20 10 12 4"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <circle cx="11" cy="3" r="4.5" fill="#ff8c3f" />
          </g>
          {/* Right antenna */}
          <g className="ant-antenna-r">
            <path
              d="M64 38 Q68 26 74 18 Q80 10 88 4"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <circle cx="89" cy="3" r="4.5" fill="#ff8c3f" />
          </g>
          {/* Head — angular ant shape */}
          <path
            d="M50 28 C30 30 20 48 22 62 C24 76 34 88 50 90 C66 88 76 76 78 62 C80 48 70 30 50 28Z"
            fill="currentColor"
          />
          {/* Head sheen */}
          <ellipse cx="42" cy="44" rx="10" ry="6" fill="#ff8c3f" opacity="0.3" />
          {/* Compound eyes */}
          <ellipse cx="36" cy="54" rx="8" ry="9" fill="#222222" transform="rotate(-10 36 54)" />
          <ellipse cx="64" cy="54" rx="8" ry="9" fill="#222222" transform="rotate(10 64 54)" />
          {/* Eye shine */}
          <ellipse cx="34" cy="50" rx="3" ry="3.5" fill="#444" opacity="0.6" />
          <ellipse cx="62" cy="50" rx="3" ry="3.5" fill="#444" opacity="0.6" />
          <circle cx="33" cy="48" r="1.5" fill="#666" opacity="0.5" />
          <circle cx="61" cy="48" r="1.5" fill="#666" opacity="0.5" />
          {/* Mandibles */}
          <path
            d="M42 84 Q36 94 30 100 Q26 104 28 108"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d="M58 84 Q64 94 70 100 Q74 104 72 108"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          {/* Teeth */}
          <path d="M34 96 L38 94" stroke="#ff8c3f" strokeWidth="2" strokeLinecap="round" />
          <path d="M31 101 L35 98" stroke="#ff8c3f" strokeWidth="2" strokeLinecap="round" />
          <path d="M29 106 L33 103" stroke="#ff8c3f" strokeWidth="2" strokeLinecap="round" />
          <path d="M66 96 L62 94" stroke="#ff8c3f" strokeWidth="2" strokeLinecap="round" />
          <path d="M69 101 L65 98" stroke="#ff8c3f" strokeWidth="2" strokeLinecap="round" />
          <path d="M71 106 L67 103" stroke="#ff8c3f" strokeWidth="2" strokeLinecap="round" />
          {/* Mandible tips */}
          <circle cx="28" cy="109" r="2.5" fill="#ff8c3f" />
          <circle cx="72" cy="109" r="2.5" fill="#ff8c3f" />
          {/* Center line detail */}
          <line x1="50" y1="34" x2="50" y2="48" stroke="#cc5510" strokeWidth="1" opacity="0.3" strokeLinecap="round" />
        </g>
      </svg>
    </>
  );
}
