/**
 * @jest-environment jsdom
 */
/**
 * What a person reads around a repeat Facebook connect: the dialog that names
 * the Pages to keep ticked, and the panel naming the ones that lost access.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

let mockLocale = 'en'
jest.mock('next-intl', () => ({
  useTranslations: (namespace: string) => {
    const { createTranslator, getMessages } = jest.requireActual('@/lib/translations')
    return createTranslator(getMessages(mockLocale), namespace)
  },
}))
jest.mock('@/i18n/routing', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }))

import { FacebookKeepPagesDialog } from '@/components/socials/facebook-keep-pages-dialog'
import { FacebookPageRecovery } from '@/components/socials/facebook-page-recovery'

let root: Root
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  document.body.innerHTML = ''
})

const press = (index: number) =>
  act(() => document.querySelectorAll('[role="alertdialog"] button')[index].dispatchEvent(new MouseEvent('click', { bubbles: true })))

describe.each(['en', 'es'])('in %s', (locale) => {
  beforeEach(() => {
    mockLocale = locale
  })

  it('the dialog names the Pages, and only Continue goes on', () => {
    const onContinue = jest.fn()
    const onCancel = jest.fn()
    act(() => root.render(<FacebookKeepPagesDialog pages={['Bakery', 'Cafe']} onContinue={onContinue} onCancel={onCancel} />))
    const text = document.body.textContent ?? ''
    expect(text).toContain('Bakery, Cafe')
    expect(text).not.toMatch(/[{}]/)
    press(0)
    expect(onContinue).not.toHaveBeenCalled()
    expect(onCancel).toHaveBeenCalled()
    press(1)
    expect(onContinue).toHaveBeenCalledTimes(1)
  })

  it('the dialog is closed with no Pages waiting', () => {
    act(() => root.render(<FacebookKeepPagesDialog pages={null} onContinue={jest.fn()} onCancel={jest.fn()} />))
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
  })

  it.each([[['Bakery']], [['Bakery', 'Cafe']]])('the panel names %j', (lostPages) => {
    act(() =>
      root.render(<FacebookPageRecovery reason="pages_lost" lostPages={lostPages} onRetry={jest.fn()} onDismiss={jest.fn()} />)
    )
    const text = document.querySelector('[role="alert"]')?.textContent ?? ''
    expect(text).toContain(lostPages.join(', '))
    expect(text).not.toMatch(/[{}]/)
  })
})
