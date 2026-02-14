'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { cn } from '@/lib/utils'

interface RotatingTextProps {
  words: string[]
  className?: string
  interval?: number
}

type Phase = 'visible' | 'exit' | 'swap' | 'enter'

export function RotatingText({ words, className, interval = 3000 }: RotatingTextProps) {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [phase, setPhase] = useState<Phase>('visible')
  const [textWidth, setTextWidth] = useState(0)
  const textRef = useRef<HTMLSpanElement>(null)
  const hasMeasured = useRef(false)

  const measureText = useCallback(() => {
    if (textRef.current) {
      setTextWidth(textRef.current.offsetWidth)
      hasMeasured.current = true
    }
  }, [])

  const nextWord = useCallback(() => {
    setPhase('exit')
    setTimeout(() => {
      setPhase('swap')
      setCurrentIndex((prev) => (prev + 1) % words.length)
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setPhase('enter')
          setTimeout(() => {
            setPhase('visible')
            // Measure after enter animation settles
            requestAnimationFrame(() => measureText())
          }, 500)
        })
      })
    }, 400)
  }, [words.length, measureText])

  useEffect(() => {
    const timer = setInterval(nextWord, interval)
    return () => clearInterval(timer)
  }, [nextWord, interval])

  // Measure on mount and when index changes
  useEffect(() => {
    measureText()
  }, [currentIndex, measureText])

  const word = words[currentIndex]

  return (
    <div className={cn('relative overflow-hidden pb-[0.15em]', className)} style={{ lineHeight: 'inherit', textAlign: 'center' }}>
      {/* Word with per-character stagger */}
      <span
        ref={textRef}
        className="inline-flex justify-center"
        aria-label={word}
      >
        {word.split('').map((char, i) => (
          <span
            key={`${currentIndex}-${i}`}
            className={cn(
              'inline-block transition-all ease-out',
              phase === 'exit' && 'translate-y-[110%] opacity-0 blur-sm',
              phase === 'swap' && '-translate-y-[110%] opacity-0 blur-sm',
              phase === 'enter' && 'translate-y-0 opacity-100 blur-0',
              phase === 'visible' && 'translate-y-0 opacity-100 blur-0',
            )}
            style={{
              transitionDuration: phase === 'exit' ? '400ms' : '450ms',
              transitionDelay: phase === 'exit'
                ? `${i * 20}ms`
                : phase === 'enter'
                  ? `${i * 30}ms`
                  : '0ms',
            }}
          >
            {char === ' ' ? '\u00A0' : char}
          </span>
        ))}
      </span>
      {/* Hand-drawn SVG underline — sized to text, centered */}
      <svg
        className={cn(
          'mx-auto transition-opacity duration-500',
          phase === 'visible' && textWidth > 0 ? 'opacity-70' : 'opacity-0'
        )}
        viewBox="0 0 200 16"
        preserveAspectRatio="none"
        style={{
          width: textWidth > 0 ? textWidth : 0,
          height: '0.18em',
          transition: hasMeasured.current ? 'width 0.4s ease-out, opacity 0.5s' : 'opacity 0.5s',
          filter: 'drop-shadow(0 0 3px currentColor)',
        }}
      >
        <path
          d="M2,9 C12,4 22,14 35,8 C48,2 55,14 70,9 C85,4 90,13 108,8 C126,3 130,14 148,9 C166,4 172,13 185,8 C192,5 196,9 198,8"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{
            strokeDasharray: 400,
            strokeDashoffset: phase === 'visible' ? 0 : 400,
            transition: 'stroke-dashoffset 0.8s ease-out',
          }}
        />
      </svg>
    </div>
  )
}
