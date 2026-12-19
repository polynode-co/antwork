/**
 * Put text on the clipboard, saying whether it got there.
 *
 * `navigator.clipboard` is missing on insecure origins and rejects with
 * `NotAllowedError` when the browser or a policy denies the write. Either way
 * this falls back to copying a selected, off-screen textarea with
 * `document.execCommand('copy')`, which some of those browsers still allow.
 * It never throws: `false` means neither path copied, and the caller says so
 * and leaves the value on screen to select by hand.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // error-reporting: log-only — a denied clipboard is the browser's decision, not a defect; the fallback below tries once more.
  }
  return copyWithSelection(text)
}

function copyWithSelection(text: string): boolean {
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.top = '0'
  area.style.left = '-9999px'
  area.style.opacity = '0'
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
  document.body.appendChild(area)
  try {
    area.focus()
    area.select()
    return document.execCommand('copy')
  } catch {
    // error-reporting: log-only — the legacy copy is refused too; the caller tells the person to copy by hand.
    return false
  } finally {
    area.remove()
    previous?.focus()
  }
}
