'use client'

import { useTranslations } from 'next-intl'

import { FOUND_VIA, FOUND_VIA_OTHER_MAX, type FoundVia } from '@/lib/onboarding-questionnaire'

/**
 * "Where did you find us?" as one optional picker, for the MCP consent screen.
 *
 * The same question and options as the questionnaire's first step, for people
 * who sign up inside their AI and may never reach the questionnaire. Its own
 * file because each component reads one message namespace.
 */
export function FoundViaSelect({
  value,
  other,
  onChange,
  onOtherChange,
  disabled,
  labelClassName,
  fieldClassName,
}: {
  value: FoundVia | ''
  other: string
  onChange: (value: FoundVia | '') => void
  onOtherChange: (value: string) => void
  disabled?: boolean
  labelClassName: string
  fieldClassName: string
}) {
  const t = useTranslations('onboarding.questionnaire.foundVia')
  return (
    <div className="space-y-2.5">
      <label htmlFor="found-via-select" className={labelClassName}>
        {t('title')}
      </label>
      <select
        id="found-via-select"
        value={value}
        onChange={(e) => onChange(e.target.value as FoundVia | '')}
        disabled={disabled}
        className={fieldClassName}
      >
        <option value="">{t('optionalPlaceholder')}</option>
        {FOUND_VIA.map((option) => (
          <option key={option} value={option}>
            {t(`options.${option}`)}
          </option>
        ))}
      </select>
      {value === 'other' && (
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
