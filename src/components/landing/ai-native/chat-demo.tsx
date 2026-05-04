'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { Plug, Paperclip, Check, AlarmClock } from 'lucide-react'

export function ChatDemo() {
  const t = useTranslations('aiNative.chatDemo')
  return (
    <div className="w-full max-w-[960px] mx-auto bg-[#FDFCF9] border border-[#E5E2DC] shadow-[0_30px_80px_-20px_rgba(20,15,10,0.08)]">
      {/* Top bar */}
      <div className="flex items-center justify-between px-5 md:px-6 py-3.5 bg-[#FAF7F1] border-b border-[#E5E2DC]">
        <div className="flex items-center gap-2.5">
          <span className="w-2 h-2 rounded-full bg-[#10A37F]" />
          <span className="font-sans text-[13px] font-semibold text-[#1A1A1A]">ChatGPT</span>
          <span className="font-sans text-[11px] font-medium text-[#999]">gpt-5</span>
        </div>
        <div className="flex items-center gap-2 px-2.5 py-1 bg-[#FFF7F2] border border-[#F7D6C1]">
          <Plug className="w-2.5 h-2.5 text-[#FF6D1F]" />
          <span className="font-sans text-[10px] font-bold tracking-[0.15em] text-[#FF6D1F]">
            {t('connectedBadge')}
          </span>
        </div>
      </div>

      {/* Body */}
      <div className="px-5 md:px-7 py-7 md:py-8 flex flex-col gap-5">
        {/* User row (right aligned) */}
        <div className="flex justify-end">
          <div className="max-w-[90%] md:max-w-[620px] bg-[#1A1A1A] px-5 py-4 flex flex-col gap-2.5">
            <p className="font-sans text-[15px] leading-[1.55] text-[#FDFCF9]">
              {t('userMessage')}
            </p>
            <div className="flex items-center gap-2.5 px-3 py-2 bg-[#2A2A2A] border border-[#3A3A3A] self-start">
              <Paperclip className="w-3 h-3 text-[#AAA]" />
              <span className="font-sans text-[12px] font-medium text-[#DDD]">launch-thread.md</span>
              <span className="font-sans text-[11px] text-[#888]">· {t('attachmentSize')}</span>
            </div>
          </div>
        </div>

        {/* AI row */}
        <div className="flex gap-3.5">
          <div className="shrink-0 w-8 h-8 bg-[#10A37F]" />

          <div className="flex-1 flex flex-col gap-3.5">
            <p className="font-sans text-[15px] font-medium text-[#1A1A1A]">
              {t('aiResponse')}
            </p>

            {/* Action 1 — LinkedIn */}
            <div className="flex gap-3.5 p-3.5 bg-[#F1F8F4] border border-[#BBE3C9]">
              <div className="shrink-0 w-7 h-7 flex items-center justify-center bg-[#16A34A]">
                <Check className="w-4 h-4 text-[#FDFCF9]" />
              </div>
              <div className="flex-1 flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-sans text-[10px] font-bold tracking-[0.15em] text-[#16A34A]">
                    {t('linkedinStatus')}
                  </span>
                  <a className="font-sans text-[11px] text-[#1A1A1A] underline" href="#">{t('linkedinLink')}</a>
                </div>
                <p className="font-sans text-[13px] leading-[1.55] text-[#1A1A1A]">
                  &ldquo;{t('linkedinPreview')}&rdquo;
                </p>
              </div>
            </div>

            {/* Action 2 — X */}
            <div className="flex gap-3.5 p-3.5 bg-[#FFF7F2] border border-[#F7D6C1]">
              <div className="shrink-0 w-7 h-7 flex items-center justify-center bg-[#FF6D1F]">
                <AlarmClock className="w-4 h-4 text-[#FDFCF9]" />
              </div>
              <div className="flex-1 flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-sans text-[10px] font-bold tracking-[0.15em] text-[#FF6D1F]">
                    {t('twitterStatus')}
                  </span>
                  <a className="font-sans text-[11px] text-[#1A1A1A] underline" href="#">{t('twitterLink')}</a>
                </div>
                <p className="font-sans text-[13px] leading-[1.55] text-[#1A1A1A]">
                  &ldquo;{t('twitterPreview')}&rdquo;
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
