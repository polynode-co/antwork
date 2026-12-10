import fs from 'fs'
import path from 'path'

/**
 * The platform previews draw each network's own chrome (menu dots, close,
 * like, share, follow, tab bars) around the post. Those icons are pictures:
 * drawn as real `<button>`s they took focus, showed a hover style and a
 * pointer cursor, and did nothing when clicked, so a click on the mock close
 * icon read as a way to close the preview. They render through `MockControl`
 * instead, and a `<button>` in a preview is only ever a real action with a
 * handler (retry a video, mute, pick a carousel slide).
 */
const DIR = path.join(__dirname, '../../src/components/posts/previews/platform-previews')

describe('platform preview mock controls', () => {
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.tsx'))

  it.each(files)('%s has no <button> without an onClick', (file) => {
    const source = fs.readFileSync(path.join(DIR, file), 'utf8')
    const deadButtons: number[] = []
    for (const match of source.matchAll(/<button\b/g)) {
      const start = match.index ?? 0
      // The opening tag runs until the next element starts.
      const next = source.indexOf('<', start + 1)
      const openingTag = source.slice(start, next === -1 ? undefined : next)
      if (!/\bonClick=/.test(openingTag)) {
        deadButtons.push(source.slice(0, start).split('\n').length)
      }
    }
    expect(deadButtons).toEqual([])
  })

  it('MockControl is hidden from assistive tech and takes no pointer events', () => {
    const source = fs.readFileSync(path.join(DIR, 'mock-control.tsx'), 'utf8')
    expect(source).toContain('aria-hidden="true"')
    expect(source).toContain('pointer-events-none')
  })
})
