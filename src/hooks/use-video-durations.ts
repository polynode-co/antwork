'use client'

import React from 'react'
import { detectMediaTypeFromPath } from '@/lib/platforms/client'
import { mediaDisplayUrl } from '@/lib/media/media-display'

/**
 * Duration in seconds of each video among `urls`, keyed by URL.
 *
 * Read from the file's own metadata with a detached `<video preload="metadata">`,
 * so only the header is fetched (the media proxy serves ranges). A URL whose
 * metadata will not load is simply absent: a check built on this must treat
 * "unknown" as "allowed", because the server enforces the same limit at publish.
 */
export function useVideoDurations(urls: string[]): Record<string, number> {
  // Every duration ever measured, by URL. Only the current URLs are returned,
  // so a removed video stops counting without the effect clearing state.
  const [measured, setMeasured] = React.useState<Record<string, number>>({})
  const videoUrls = React.useMemo(() => urls.filter(isMaybeVideo), [urls])
  const key = videoUrls.join('\n')

  React.useEffect(() => {
    let cancelled = false
    const elements = videoUrls.map((url) => {
      const video = document.createElement('video')
      video.preload = 'metadata'
      video.muted = true
      video.onloadedmetadata = () => {
        if (cancelled || !Number.isFinite(video.duration)) return
        setMeasured((prev) => (prev[url] === video.duration ? prev : { ...prev, [url]: video.duration }))
      }
      video.src = url.startsWith('blob:') ? url : mediaDisplayUrl(url)
      return video
    })
    return () => {
      cancelled = true
      elements.forEach((video) => {
        video.removeAttribute('src')
        video.load()
      })
    }
    // `key` stands in for `videoUrls`, whose identity changes every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return React.useMemo(() => {
    const current: Record<string, number> = {}
    videoUrls.forEach((url) => {
      if (measured[url] !== undefined) current[url] = measured[url]
    })
    return current
  }, [videoUrls, measured])
}

/**
 * A local file not yet uploaded is a `blob:` URL with no extension to read, so
 * it is tried; an image simply never fires `loadedmetadata`. Storage URLs carry
 * the extension before `?alt=media`, URL-encoded.
 */
function isMaybeVideo(url: string): boolean {
  if (!url) return false
  if (url.startsWith('blob:')) return true
  let path = url.split('?')[0]
  try {
    path = decodeURIComponent(path)
  } catch {
    // error-reporting: log-only — an undecodable path is tested as-is.
  }
  return detectMediaTypeFromPath(path) === 'video'
}
