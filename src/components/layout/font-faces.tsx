import { preload } from 'react-dom'
import { fontUrl, type FontFaceSpec } from '@/lib/font-faces'

/**
 * A set of `@font-face` rules inlined in the document's <head>, and the
 * preloads for the faces a page draws above the fold (`src/lib/font-faces.ts`).
 *
 * In place of `next/font`, whose rules came in a render-blocking stylesheet
 * request. React hoists both into the <head>: the preloads with the other
 * font preloads at its top, the `<style>` once per `href` however many times
 * it renders.
 */
export function FontFaces({ id, css, preloads }: { id: string; css: string; preloads: readonly FontFaceSpec[] }) {
  for (const face of preloads) {
    preload(fontUrl(face), { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' })
  }
  return (
    <style href={id} precedence="fonts">
      {css}
    </style>
  )
}
