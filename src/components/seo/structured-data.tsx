interface StructuredDataProps {
  data: Record<string, unknown> | Record<string, unknown>[]
}

/**
 * Emit schema.org JSON-LD into the server-rendered HTML.
 *
 * A plain `<script>`, NOT `next/script`. This used to render `<Script>` with no
 * `strategy`, which defaults to `afterInteractive` — the tag is injected by the
 * client bundle after hydration, so it is absent from the HTML the server sends.
 * Measured on prd 2026-08-20: `curl https://antwork.io/` returned **zero**
 * occurrences of `ld+json`. Every page using this component was shipping no
 * structured data at all to anything that does not execute JavaScript, which is
 * most of what consumes it. Google renders JS and would eventually see it, but
 * only on a second pass it is under no obligation to make.
 *
 * This component is deliberately NOT `'use client'`. It renders no interactive
 * markup, and as a server component the script tag is part of the initial HTML.
 *
 * Never add a `strategy` and go back to `next/script`: `beforeInteractive` would
 * put the tag in the document, but it is documented for executable scripts and
 * ties SEO metadata to Next's script pipeline for no benefit. A `<script>` tag
 * with a non-JavaScript `type` is inert markup — the browser never runs it.
 */
export function StructuredData({ data }: StructuredDataProps) {
  // Emit a single JSON-LD object at the top level. An array top level breaks
  // naive consumers that read data["@context"], so wrap multiple entries in a
  // schema.org @graph.
  const payload = Array.isArray(data)
    ? { "@context": "https://schema.org", "@graph": data }
    : data

  // Escape `<` so a value containing "</script>" cannot close the tag early and
  // inject markup. `<` is still the same character to any JSON parser, so
  // the payload a crawler reads is unchanged. Cheap insurance: some of this data
  // comes from translated message catalogues rather than hardcoded strings.
  const json = JSON.stringify(payload).replace(/</g, '\\u003c')

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: json }}
    />
  )
}
