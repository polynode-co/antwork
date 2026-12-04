/**
 * A blocker in "Before it goes out" that a per-account setting fixes (the
 * TikTok audience, a Pinterest board, YouTube tags or language) offers a
 * control on its row that opens that account's options on the field. The
 * copy names the platform's options, not "the sidebar", which a phone does
 * not have.
 */
jest.mock('next-intl', () => {
  const en = jest.requireActual('@/messages/en.json')
  return {
    useLocale: () => 'en',
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], en) // eslint-disable-line @typescript-eslint/no-explicit-any
      return String(text ?? key).replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ReadinessList, type ComposeValidation, type PlatformValidation } from '@/components/workspace/compose/validation-bar'
import type { OptionsField } from '@/components/workspace/compose/options-field'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
const en = JSON.parse(read('src/messages/en.json')).compose.validation
const es = JSON.parse(read('src/messages/es.json')).compose.validation

function blocked(field: OptionsField | undefined, message: string): ComposeValidation {
  const validation: PlatformValidation = {
    platformId: 'acc-1',
    platformName: 'tiktok',
    displayName: 'TikTok',
    textValid: true,
    textCount: 10,
    textMax: 2200,
    mediaValid: true,
    configValid: false,
    configError: message,
    settingsField: field,
    overallValid: false,
  }
  return {
    validations: [validation],
    platformIssues: [{ validation, issues: [{ tone: 'error', message, settings: field }] }],
  }
}

describe('a blocker a setting fixes opens that setting', () => {
  it('offers "Choose audience" on a TikTok draft with no audience', () => {
    const html = renderToStaticMarkup(
      <ReadinessList validation={blocked('tiktok-audience', en.tiktokPrivacyRequired)} selectedCount={1} onOpenSettings={() => {}} />
    )
    expect(html).toContain('<button')
    expect(html).toContain(en.chooseAudience)
  })

  it('offers nothing where the page cannot open settings (read-only)', () => {
    const html = renderToStaticMarkup(
      <ReadinessList validation={blocked('tiktok-audience', en.tiktokPrivacyRequired)} selectedCount={1} />
    )
    expect(html).not.toContain(en.chooseAudience)
  })

  it('offers nothing for a blocker no setting fixes', () => {
    const html = renderToStaticMarkup(
      <ReadinessList validation={blocked(undefined, en.videoTooLong)} selectedCount={1} onOpenSettings={() => {}} />
    )
    expect(html).not.toContain('<button')
  })

  it('does not send anyone to a sidebar, in either locale', () => {
    for (const key of ['tiktokPrivacyRequired', 'pinterestNoBoards']) {
      expect(en[key]).not.toMatch(/sidebar/i)
      expect(es[key]).not.toMatch(/barra lateral/i)
    }
    for (const key of ['chooseAudience', 'openBoards', 'editTags', 'editLanguage']) {
      expect(en[key]).toBeTruthy()
      expect(es[key]).toBeTruthy()
    }
  })

  it('marks every field a blocker can point at in the options panel', () => {
    const panel = [
      'src/components/workspace/compose/tiktok-options-fields.tsx',
      'src/components/workspace/compose/compose-actions.tsx',
      'src/components/workspace/compose/youtube-tags-field.tsx',
    ].map(read).join('\n')
    const fields: OptionsField[] = ['tiktok-audience', 'pinterest-board', 'youtube-tags', 'youtube-language']
    for (const field of fields) {
      expect(panel).toContain(`data-options-field="${field}"`)
    }
  })
})
