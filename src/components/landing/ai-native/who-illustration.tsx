import { WHO_ART, type WhoArtName } from './who-art.generated'

// Server-rendered on purpose: the markup is ~70KB of path data and belongs in the
// HTML, not the client bundle. The motion lives in CSS (globals.css, "Who it is
// for") and in WhoDrawIn, which only flips a data attribute.

const DRAW_DELAY_MS: Record<WhoArtName, number> = {
  agencies: 0,
  businesses: 250,
  creators: 500,
}

export function WhoIllustration({ name, className }: { name: WhoArtName; className?: string }) {
  const art = WHO_ART[name]
  return (
    <svg
      viewBox={art.viewBox}
      aria-hidden
      focusable="false"
      className={`who-art ${className ?? ''}`}
      style={{ ['--d' as string]: `${DRAW_DELAY_MS[name]}ms` }}
      dangerouslySetInnerHTML={{ __html: art.markup }}
    />
  )
}
