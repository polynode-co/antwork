"use client"

import Script from 'next/script'

interface StructuredDataProps {
  data: Record<string, unknown> | Record<string, unknown>[]
}

export function StructuredData({ data }: StructuredDataProps) {
  // Emit a single JSON-LD object at the top level. An array top level breaks
  // naive consumers that read data["@context"], so wrap multiple entries in a
  // schema.org @graph.
  const payload = Array.isArray(data)
    ? { "@context": "https://schema.org", "@graph": data }
    : data

  return (
    <Script
      id="structured-data"
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(payload),
      }}
    />
  )
}

