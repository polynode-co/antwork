/** @jest-environment jsdom */
/**
 * The original-data block counts its views: `automate_data_block_viewed` with
 * the page's path, once, when the block first comes into view.
 */
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { DataBlock } from '@/components/automate/data-block'
import { DATA_BLOCK_PAGES, dataBlockFor, dataBlockView } from '@/lib/automate-data-block'
import { trackEvent } from '@/lib/analytics'

jest.mock('@/lib/analytics', () => ({ trackEvent: jest.fn() }))

type Notify = (entries: { isIntersecting: boolean }[]) => void

describe('automate data block view event', () => {
  let notify: Notify
  const disconnect = jest.fn()

  beforeEach(() => {
    jest.clearAllMocks()
    Object.assign(globalThis, {
      IS_REACT_ACT_ENVIRONMENT: true,
      IntersectionObserver: class {
        constructor(callback: Notify) {
          notify = callback
        }
        observe() {}
        disconnect = disconnect
      },
    })
  })

  const cases = DATA_BLOCK_PAGES.flatMap((page) => [
    ['en', `/automate/${page}`, page] as const,
    ['es', `/es/automate/${page}`, page] as const,
  ])

  it.each(cases)('%s %s sends its path when first seen', (locale, path, page) => {
    const [slug, platform] = page.split('/')
    const root = createRoot(document.createElement('div'))
    act(() => root.render(<DataBlock view={dataBlockView(dataBlockFor(slug, platform)!, platform, locale)} page={path} />))

    notify([{ isIntersecting: false }])
    expect(trackEvent).not.toHaveBeenCalled()

    notify([{ isIntersecting: true }])
    expect(trackEvent).toHaveBeenCalledTimes(1)
    expect(trackEvent).toHaveBeenCalledWith('automate_data_block_viewed', { page: path })
    expect(disconnect).toHaveBeenCalled()

    act(() => root.unmount())
  })
})
