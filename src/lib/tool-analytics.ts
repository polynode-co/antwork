// Tool-specific analytics tracking
'use client'

import { trackEvent } from '@/lib/analytics'

export type ToolName =
  | 'engagement-calculator'
  | 'character-counter'
  | 'font-generator'
  | 'image-size-guide'
  | 'username-checker'
  | 'best-time-to-post'

export type ToolAction =
  | 'tool_viewed'
  | 'tool_used'
  | 'result_copied'
  | 'cta_clicked'
  | 'signup_initiated'
  | 'related_tool_clicked'

interface ToolEventParams {
  tool_name: ToolName
  action: ToolAction
  [key: string]: string | number | boolean | undefined
}

/**
 * Track tool usage events
 */
export function trackToolEvent(params: ToolEventParams) {
  const { tool_name, action, ...additionalParams } = params
  
  trackEvent(`tool_${action}`, {
    tool_name,
    tool_category: 'free_tools',
    ...additionalParams,
  })
}

/**
 * Track when a user views a tool page
 */
export function trackToolView(toolName: ToolName) {
  trackToolEvent({
    tool_name: toolName,
    action: 'tool_viewed',
  })
}

/**
 * Track when a user actually uses a tool (interacts with it)
 */
export function trackToolUsage(toolName: ToolName, details?: Record<string, unknown>) {
  trackToolEvent({
    tool_name: toolName,
    action: 'tool_used',
    ...details,
  })
}

/**
 * Track when a user copies a result
 */
export function trackResultCopy(toolName: ToolName) {
  trackToolEvent({
    tool_name: toolName,
    action: 'result_copied',
  })
}

/**
 * Track CTA clicks (conversion intent)
 */
export function trackCTAClick(toolName: ToolName, ctaType: 'top_banner' | 'bottom_cta' | 'inline') {
  trackToolEvent({
    tool_name: toolName,
    action: 'cta_clicked',
    cta_type: ctaType,
  })
}

/**
 * Track when user clicks sign up from a tool
 */
export function trackToolSignupInitiated(toolName: ToolName, ctaLocation: string) {
  trackToolEvent({
    tool_name: toolName,
    action: 'signup_initiated',
    cta_location: ctaLocation,
  })
}

/**
 * Track related tool navigation
 */
export function trackRelatedToolClick(fromTool: ToolName, toTool: ToolName) {
  trackToolEvent({
    tool_name: fromTool,
    action: 'related_tool_clicked',
    to_tool: toTool,
  })
}

/**
 * Track conversion funnel steps
 */
export function trackConversionStep(
  toolName: ToolName,
  step: 'tool_discovered' | 'tool_used' | 'result_generated' | 'cta_viewed' | 'cta_clicked' | 'signup_started'
) {
  trackEvent('tool_conversion_funnel', {
    tool_name: toolName,
    funnel_step: step,
    timestamp: Date.now(),
  })
}
