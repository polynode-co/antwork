/* GENERATED FILE — do not edit. Source: src/lib/platforms/common/platform-rules.json. Regenerate with `npm run platform-rules`. */

/**
 * Upload ceilings in bytes. imageBytes / videoPdfBytes: what the media store
 * accepts. inlineBytes: the most a file sent base64 through an MCP tool call
 * can be (the transport body limit). urlFetchBytes: the server-side fetch of
 * a link, which holds the whole file in memory.
 */
export const UPLOAD_LIMITS = {
  imageBytes: 10485760,
  videoPdfBytes: 1073741824,
  inlineBytes: 20971520,
  urlFetchBytes: 104857600,
} as const;
