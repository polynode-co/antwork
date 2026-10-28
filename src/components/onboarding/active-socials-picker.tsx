'use client'

import { useTranslations } from 'next-intl'
import Image from 'next/image'
import { Check } from 'lucide-react'

import { cn } from '@/lib/utils'
import { ACTIVE_SOCIALS, FOUND_VIA_OTHER_MAX, OPTION_LOGOS, type ActiveSocial } from '@/lib/onboarding-questionnaire'

/**
 * "Where do you post?" as a row of chips, for the MCP consent screen.
 *
 * The questionnaire's third step, for people who sign up inside their AI and
 * may never open the app. Its own file because each component reads one
 * message namespace.
 */
export function ActiveSocialsPicker({
  value,
  other,
  onChange,
  onOtherChange,
  disabled,
  labelClassName,
  fieldClassName,
}: {
  value: ActiveSocial[]
  other: string
  onChange: (value: ActiveSocial[]) => void
  onOtherChange: (value: string) => void
  disabled?: boolean
  labelClassName: string
  fieldClassName: string
}) {
  const t = useTranslations('onboarding.questionnaire.activeSocials')
  const toggle = (social: ActiveSocial) =>
    onChange(value.includes(social) ? value.filter((s) => s !== social) : [...value, social])

  return (
    <div className="space-y-2.5" role="group" aria-labelledby="active-socials-label">
      <span id="active-socials-label" className={labelClassName}>
        {t('title')}
      </span>
      <div className="flex flex-wrap gap-1.5">
        {ACTIVE_SOCIALS.map((social) => {
          const selected = value.includes(social)
          const logo = OPTION_LOGOS[social]
          return (
            <button
              key={social}
              type="button"
              aria-pressed={selected}
              onClick={() => toggle(social)}
              disabled={disabled}
              className={cn(
                'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[4px] border-[1.5px] text-[12.5px] font-medium transition-colors disabled:opacity-50',
                selected ? 'border-ink bg-ink text-paper' : 'border-[#D8D3C9] bg-paper text-ink hover:border-ink'
              )}
            >
              {selected ? (
                <Check className="w-3.5 h-3.5" aria-hidden />
              ) : (
                logo && <Image src={logo} alt="" width={14} height={14} className="w-3.5 h-3.5 object-contain" />
              )}
              {t(`options.${social}`)}
            </button>
          )
        })}
      </div>
      {value.includes('other') && (
        <input
          type="text"
          value={other}
          onChange={(e) => onOtherChange(e.target.value)}
          maxLength={FOUND_VIA_OTHER_MAX}
          placeholder={t('otherPlaceholder')}
          disabled={disabled}
          className={fieldClassName}
        />
      )}
    </div>
  )
}
