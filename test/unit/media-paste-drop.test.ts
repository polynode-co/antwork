/**
 * Paste and drop of media, the one path every media surface shares
 * (`src/lib/media/paste-drop.ts` + `src/hooks/use-media-paste-drop.ts`, #2712).
 *
 * A customer pasted an image copied from ChatGPT and from a website into the
 * composer and nothing happened where he tried. These pin the clipboard shapes
 * the sources actually produce, and who answers a paste when the picker is
 * open over the composer.
 */

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('sonner', () => ({ toast: { loading: jest.fn(), success: jest.fn(), error: jest.fn() } }))

import { readFileSync } from 'fs'
import { join } from 'path'
import {
  createPasteOwners,
  dragCarriesMedia,
  extractTransferMedia,
  isPostMediaFile,
  singleImageSrc,
  type TransferLike,
} from '@/lib/media/paste-drop'
import { handleMediaPaste } from '@/hooks/use-media-paste-drop'

const png = (name = 'image.png') => new File([new Uint8Array([137, 80, 78, 71])], name, { type: 'image/png' })
const item = (file: File) => ({ kind: 'file', type: file.type, getAsFile: () => file })
const textItem = (type: string) => ({ kind: 'string', type, getAsFile: () => null })

function transfer(parts: { items?: TransferLike['items']; files?: File[]; html?: string; text?: string }): TransferLike {
  return {
    items: parts.items ?? [],
    files: parts.files ?? [],
    getData: (format: string) => (format === 'text/html' ? parts.html ?? '' : format === 'text/plain' ? parts.text ?? '' : ''),
  }
}

describe('extractTransferMedia: clipboard items', () => {
  it('takes an image/png item, as ChatGPT web and Chrome "Copy image" put it', () => {
    const file = png()
    const got = extractTransferMedia(transfer({ items: [item(file)], files: [file] }), { now: 1700 })
    expect(got?.kind).toBe('files')
    if (got?.kind !== 'files') return
    // Once, though the same image is in `items` and `files`.
    expect(got.files).toHaveLength(1)
    expect(got.files[0].name).toBe('pasted-image-1700-0.png')
    expect(got.files[0].type).toBe('image/png')
  })

  it('ignores string items, so a text paste is left to the editor', () => {
    expect(extractTransferMedia(transfer({ items: [textItem('text/plain')], text: 'hello' }))).toBeNull()
  })

  it('keeps a real file name and drops what a post cannot carry', () => {
    const photo = new File(['x'], 'launch.jpg', { type: 'image/jpeg' })
    const zip = new File(['x'], 'a.zip', { type: 'application/zip' })
    const svg = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' })
    const got = extractTransferMedia(transfer({ items: [item(photo), item(zip), item(svg)] }))
    expect(got).toEqual({ kind: 'files', files: [photo] })
  })
})

describe('extractTransferMedia: clipboardData.files', () => {
  it('reads files when items held none (a desktop drop, some browsers\' paste)', () => {
    const clip = new File(['x'], 'demo.mp4', { type: 'video/mp4' })
    const deck = new File(['x'], 'deck.pdf', { type: '' })
    const got = extractTransferMedia(transfer({ files: [clip, deck] }))
    expect(got).toEqual({ kind: 'files', files: [clip, deck] })
  })

  it('honours a caller\'s accept filter', () => {
    const clip = new File(['x'], 'demo.mp4', { type: 'video/mp4' })
    expect(extractTransferMedia(transfer({ files: [clip] }), { accept: (f) => f.type.startsWith('image/') })).toBeNull()
  })
})

describe('extractTransferMedia: text/html with an <img>', () => {
  it('answers the https src of a lone image (Safari "Copy Image", a picture off a site)', () => {
    const html = '<meta charset="utf-8"><img src="https://cdn.example.com/a.png?w=1&amp;h=2" alt="">'
    expect(extractTransferMedia(transfer({ items: [textItem('text/html')], html }))).toEqual({
      kind: 'url',
      url: 'https://cdn.example.com/a.png?w=1&h=2',
    })
  })

  it('prefers the file when the clipboard has both bytes and html', () => {
    const file = png('shot.png')
    const got = extractTransferMedia(transfer({ items: [item(file), textItem('text/html')], html: '<img src="https://x.com/a.png">' }))
    expect(got).toEqual({ kind: 'files', files: [file] })
  })

  it('leaves rich text with a picture in it to the editor', () => {
    expect(singleImageSrc('<p>Our launch went great</p><img src="https://x.com/a.png">')).toBeNull()
  })

  it('refuses two images, http, data: and blob: sources', () => {
    expect(singleImageSrc('<img src="https://x.com/a.png"><img src="https://x.com/b.png">')).toBeNull()
    expect(singleImageSrc('<img src="http://x.com/a.png">')).toBeNull()
    expect(singleImageSrc('<img src="data:image/png;base64,AAAA">')).toBeNull()
    expect(singleImageSrc('<img src="blob:https://x.com/1">')).toBeNull()
    expect(singleImageSrc('<img alt="none">')).toBeNull()
  })

  it('reads single-quoted and unquoted sources, ignoring comments and whitespace', () => {
    expect(singleImageSrc("<!--StartFragment--> <img class=a src='https://x.com/a.webp'> &nbsp;")).toBe('https://x.com/a.webp')
    expect(singleImageSrc('<img src=https://x.com/a.jpg>')).toBe('https://x.com/a.jpg')
  })
})

describe('isPostMediaFile and dragCarriesMedia', () => {
  it('takes images, video and PDF, never SVG', () => {
    expect(isPostMediaFile({ type: 'image/gif' })).toBe(true)
    expect(isPostMediaFile({ type: 'video/quicktime' })).toBe(true)
    expect(isPostMediaFile({ type: 'application/pdf' })).toBe(true)
    expect(isPostMediaFile({ type: 'image/svg+xml' })).toBe(false)
    expect(isPostMediaFile({ type: 'text/plain' })).toBe(false)
  })

  it('lights a drop zone for files or html, not for a media tile dragged inside compose', () => {
    expect(dragCarriesMedia(['Files'])).toBe(true)
    expect(dragCarriesMedia(['text/html', 'text/uri-list'])).toBe(true)
    expect(dragCarriesMedia(['text/plain'])).toBe(false)
  })
})

describe('handleMediaPaste', () => {
  const event = (data: TransferLike, defaultPrevented = false) => ({
    defaultPrevented,
    preventDefault: jest.fn(),
    clipboardData: data as unknown as DataTransfer,
  })

  it('takes a pasted image and prevents the browser\'s own paste', () => {
    const owners = createPasteOwners()
    const owner = Symbol('compose')
    owners.claim(owner)
    const onMedia = jest.fn()
    const e = event(transfer({ items: [item(png())] }))
    expect(handleMediaPaste(e, { owner, owners, onMedia })).toBe(true)
    expect(e.preventDefault).toHaveBeenCalled()
    expect(onMedia).toHaveBeenCalledWith(expect.objectContaining({ kind: 'files' }))
  })

  it('leaves a text paste alone', () => {
    const owners = createPasteOwners()
    const owner = Symbol('compose')
    owners.claim(owner)
    const onMedia = jest.fn()
    const e = event(transfer({ items: [textItem('text/plain')], text: 'hi' }))
    expect(handleMediaPaste(e, { owner, owners, onMedia })).toBe(false)
    expect(e.preventDefault).not.toHaveBeenCalled()
    expect(onMedia).not.toHaveBeenCalled()
  })

  it('bails when a handler nearer the target already claimed the paste', () => {
    const owners = createPasteOwners()
    const owner = Symbol('compose')
    owners.claim(owner)
    const onMedia = jest.fn()
    expect(handleMediaPaste(event(transfer({ items: [item(png())] }), true), { owner, owners, onMedia })).toBe(false)
    expect(onMedia).not.toHaveBeenCalled()
  })

  it('lets the picker opened over the composer take the paste, and hands it back on close', () => {
    const owners = createPasteOwners()
    const compose = Symbol('compose')
    const picker = Symbol('picker')
    const toCompose = jest.fn()
    const toPicker = jest.fn()
    owners.claim(compose)
    owners.claim(picker)

    const paste = () => {
      // Both listeners hear every paste, in registration order.
      handleMediaPaste(event(transfer({ items: [item(png())] })), { owner: compose, owners, onMedia: toCompose })
      handleMediaPaste(event(transfer({ items: [item(png())] })), { owner: picker, owners, onMedia: toPicker })
    }
    paste()
    expect(toCompose).not.toHaveBeenCalled()
    expect(toPicker).toHaveBeenCalledTimes(1)

    owners.release(picker)
    paste()
    expect(toCompose).toHaveBeenCalledTimes(1)
    expect(toPicker).toHaveBeenCalledTimes(1)
  })

  it('answers a lone html image with its link, for the server to fetch', () => {
    const owners = createPasteOwners()
    const owner = Symbol('library')
    owners.claim(owner)
    const onMedia = jest.fn()
    handleMediaPaste(event(transfer({ html: '<img src="https://x.com/a.png">' })), { owner, owners, onMedia })
    expect(onMedia).toHaveBeenCalledWith({ kind: 'url', url: 'https://x.com/a.png' })
  })
})

describe('every surface that adds media uses the shared hook', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
  it.each([
    'src/components/workspace/compose-canvas.tsx',
    'src/components/posts/dialogs/upload-media-modal.tsx',
    'src/app/[locale]/(app)/workspace/[workspaceId]/media/page.tsx',
  ])('%s', (path) => {
    const source = read(path)
    expect(source).toContain('useMediaPasteDrop(')
    expect(source).not.toMatch(/clipboardData|dataTransfer\.files/)
  })

  it('names paste and drop in both locales', () => {
    for (const locale of ['en', 'es']) {
      const messages = JSON.parse(read(`src/messages/${locale}.json`))
      expect(messages.media.paste.hint).toBeTruthy()
      for (const key of ['fetching', 'fetched', 'fetchFailed', 'fetchFailedHint']) {
        expect(messages.media.paste[key]).toBeTruthy()
      }
    }
  })
})
