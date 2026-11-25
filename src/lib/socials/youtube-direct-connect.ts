/**
 * The landing of a YouTube connect that skipped the picker (#3330).
 *
 * Google returns only the channel picked on its own chooser, so a connect of
 * one channel that fits the plan is written in the callback and lands on
 * Connections with the channel's name, for a "<channel> connected" toast whose
 * action is "Connect another channel". Pure, so the page and the callback share
 * the param names.
 */

/** The connected channel's title, for the confirmation. */
export const YOUTUBE_CHANNEL_PARAM = 'channel'
/** Set when the channel was already connected here: Google signed in to the same one. */
export const YOUTUBE_SAME_CHANNEL_PARAM = 'sameChannel'

export function youtubeConnectedPath(input: {
  workspaceId: string
  channelName: string
  sameChannelAgain: boolean
}): string {
  const params = new URLSearchParams({ success: 'youtube_connected' })
  // Titles are free text; a long one is cut rather than left to bloat the URL.
  const name = input.channelName.trim().slice(0, 100)
  if (name) params.set(YOUTUBE_CHANNEL_PARAM, name)
  if (input.sameChannelAgain) params.set(YOUTUBE_SAME_CHANNEL_PARAM, '1')
  return `/workspace/${input.workspaceId}/connections?${params.toString()}`
}
