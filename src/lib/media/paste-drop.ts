/**
 * What a paste or a drop carries, read the same way on every surface that adds
 * media (composer, media picker, media library page).
 *
 * Sources disagree on the clipboard shape:
 * - ChatGPT web and Chrome's "Copy image" put an `image/png` FILE item in
 *   `items` (and the same file again in `files`);
 * - a file dragged from the desktop arrives in `files`, sometimes with no
 *   matching `items` entry;
 * - Safari's "Copy Image" and a picture copied off some sites carry only
 *   `text/html` holding one `<img src="https://…">`. Those bytes are not on the
 *   clipboard at all, so the link goes to the server (`ingestUrl`, the
 *   engine behind MCP `add_media(url)`), never fetched by the browser.
 *
 * Pure, so `use-media-paste-drop.ts` stays a thin React wrapper and this is
 * what the tests hold.
 */

/** The parts of a `DataTransfer` this reads; a real one satisfies it. */
export interface TransferLike {
  items?: ArrayLike<{ kind: string; type: string; getAsFile(): File | null }> | null
  files?: ArrayLike<File> | null
  getData?(format: string): string
}

export type ExtractedMedia =
  | { kind: 'files'; files: File[] }
  | { kind: 'url'; url: string }

/**
 * Images, video and PDF: what a post can carry. Never SVG: it can carry
 * script, and no surface stores it (`ingestUrl` refuses it too).
 */
export function isPostMediaFile(file: { type: string; name?: string }): boolean {
  if (file.type === 'image/svg+xml' || (file.name ?? '').toLowerCase().endsWith('.svg')) return false
  return (
    file.type.startsWith('image/') ||
    file.type.startsWith('video/') ||
    file.type === 'application/pdf' ||
    (file.name ?? '').toLowerCase().endsWith('.pdf')
  )
}

/**
 * A clipboard image has no real name: Chrome calls every one `image.png`.
 * Two of those in a library are indistinguishable, so it gets a dated one.
 */
function named(file: File, index: number, now: number): File {
  const generic = !file.name || /^image\.[a-z0-9]+$/i.test(file.name)
  if (!generic) return file
  const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/\+.*$/, '')
  return new File([file], `pasted-image-${now}-${index}.${ext}`, { type: file.type })
}

const decodeEntities = (value: string) =>
  value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')

/**
 * The https `src` of the only `<img>` in `html`, when the html is nothing but
 * that image. Rich text with a picture in it (a paragraph copied off a blog)
 * is text being pasted into the editor, not an image, so it answers null, as
 * do two images, a `data:` or `blob:` source, and plain http.
 */
export function singleImageSrc(html: string): string | null {
  if (!html) return null
  const body = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, '')
  const tags = Array.from(body.matchAll(/<img\b[^>]*>/gi))
  if (tags.length !== 1) return null
  const text = decodeEntities(body.replace(/<[^>]*>/g, '')).replace(/&nbsp;| /g, '').trim()
  if (text) return null
  const src = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tags[0][0])
  const raw = src ? (src[1] ?? src[2] ?? src[3] ?? '') : ''
  if (!raw) return null
  try {
    const url = new URL(decodeEntities(raw.trim()))
    return url.protocol === 'https:' ? url.toString() : null
  } catch {
    // error-reporting: log-only — a malformed src is simply not an image link.
    return null
  }
}

/**
 * Files first (`items`, then `files` when `items` held none: they are usually
 * the same files twice), then a lone https image in `text/html`. Null when the
 * transfer holds nothing to add, so the caller leaves the event alone and a
 * text paste reaches the editor untouched.
 */
export function extractTransferMedia(
  data: TransferLike | null | undefined,
  options: { accept?: (file: File) => boolean; now?: number } = {}
): ExtractedMedia | null {
  if (!data) return null
  const accept = options.accept ?? isPostMediaFile
  const now = options.now ?? Date.now()

  const fromItems: File[] = []
  const items = data.items ? Array.from(data.items) : []
  for (const item of items) {
    if (item.kind !== 'file') continue
    const file = item.getAsFile()
    if (file && accept(file)) fromItems.push(file)
  }
  const raw = fromItems.length > 0 ? fromItems : Array.from(data.files ?? []).filter((f) => accept(f))
  if (raw.length > 0) return { kind: 'files', files: raw.map((file, i) => named(file, i, now)) }

  const url = singleImageSrc(data.getData?.('text/html') ?? '')
  return url ? { kind: 'url', url } : null
}

/**
 * Whether a drag is worth lighting a drop zone for: files, or html that may
 * hold an image. A media tile dragged inside the composer (`text/plain` only)
 * is not.
 */
export function dragCarriesMedia(types: ArrayLike<string> | null | undefined): boolean {
  const list = Array.from(types ?? [])
  return list.includes('Files') || list.includes('text/html')
}

/**
 * Who answers a paste when two media surfaces are mounted at once: the one
 * enabled last. The picker opened over the composer takes the paste into its
 * selection; without this the composer's listener, mounted first, attached the
 * image to the post behind the modal (and the cover-image picker's paste
 * became post media).
 */
export function createPasteOwners() {
  const stack: symbol[] = []
  return {
    claim(owner: symbol) {
      const at = stack.indexOf(owner)
      if (at !== -1) stack.splice(at, 1)
      stack.push(owner)
    },
    release(owner: symbol) {
      const at = stack.indexOf(owner)
      if (at !== -1) stack.splice(at, 1)
    },
    isTop(owner: symbol) {
      return stack[stack.length - 1] === owner
    },
  }
}
