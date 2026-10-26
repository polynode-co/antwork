// Tool-specific analytics tracking
'use client'

import { trackEvent } from '@/lib/analytics'
import { EVENTS, type EventName } from '@/lib/events'

export type ToolName =
  | 'engagement-calculator'
  | 'character-counter'
  | 'font-generator'
  | 'image-size-guide'
  | 'username-checker'
  | 'best-time-to-post'
  | 'linkedin-text-formatter'
  | 'post-ideas'
  | 'instagram-grid-planner'
  | 'thread-maker'
  | 'hashtag-generator'

/** Extra context for an event. `action` is reserved — see `trackToolEvent`. */
type ToolEventDetails = Record<string, string | number | boolean | undefined>

/**
 * Emit a free-tool event.
 *
 * The event name comes from `EVENTS`, never from a caller. It used to be built
 * as `` `tool_${action}` ``, which produced `tool_tool_viewed` in production
 * (the actions were already prefixed) and let any call site that happened to
 * pass `action` in its details invent a new event name — that is where prd's
 * `tool_split_thread` and `tool_platform_selected` came from.
 *
 * `action` is now carried as an ordinary property, so a sub-action like
 * "split_thread" segments `tool_used` instead of splitting it.
 */
function trackToolEvent(event: EventName, tool_name: ToolName, details?: ToolEventDetails) {
  trackEvent(event, {
    tool_name,
    tool_category: 'free_tools',
    ...details,
  })
}

/**
 * Track when a user views a tool page
 */
export function trackToolView(toolName: ToolName) {
  trackToolEvent(EVENTS.TOOL_VIEWED, toolName)
}

/**
 * Track when a user actually uses a tool (interacts with it)
 */
export function trackToolUsage(toolName: ToolName, details?: ToolEventDetails) {
  trackToolEvent(EVENTS.TOOL_USED, toolName, details)
}

/**
 * Track when a user copies a result. `details` says which one, when a page
 * has many (the post-ideas list copies one prompt per idea).
 */
export function trackResultCopy(toolName: ToolName, details?: ToolEventDetails) {
  trackToolEvent(EVENTS.TOOL_RESULT_COPIED, toolName, details)
}

/**
 * Track CTA clicks (conversion intent)
 */
export function trackCTAClick(toolName: ToolName, ctaType: 'top_banner' | 'bottom_cta' | 'inline' | 'prompt_copy') {
  trackToolEvent(EVENTS.TOOL_CTA_CLICKED, toolName, { cta_type: ctaType })
}

/**
 * Track related tool navigation
 */
export function trackRelatedToolClick(fromTool: ToolName, toTool: ToolName) {
  trackToolEvent(EVENTS.TOOL_RELATED_TOOL_CLICKED, fromTool, { to_tool: toTool })
}
