/**
 * The five lifecycle emails PostHog sends, as code.
 *
 * These are not sent from this repo. PostHog stores each one's rendered markup
 * and sends it when a workflow fires, which is right: the decision to send is a
 * behavioural one and nothing here blocks on the result. What was wrong is that
 * PostHog also *owned* the markup — pasted by hand into Unlayer, unreviewable,
 * and already drifted from `../../email-layout`.
 *
 * So the copy lives here, renders through the same shell as every Resend email,
 * and is pushed to PostHog from the generated artifact. See
 * `scripts/sync-posthog-email-templates.mjs`.
 */

/** Where PostHog keeps this email. */
export type LifecycleTarget =
  | {
      /**
       * A reusable template in the PostHog content library, addressed by
       * `/api/projects/:project/messaging_templates/:id/`.
       */
      kind: 'messaging_template'
      id: string
    }
  | {
      /**
       * An email composed inline in one workflow's `function_email` node,
       * addressed by `/api/projects/:project/hog_flows/:id/` and then by the
       * action's id within its `actions` array.
       *
       * Not a mistake to fix by moving it into the library: this is the only
       * lifecycle email whose copy reads from `event.properties`, so it is bound
       * to the one workflow that carries those properties.
       */
      kind: 'hog_flow_action'
      id: string
      actionId: string
    }

export interface LifecycleEmail {
  /** Stable key. Names the entry in the generated artifact; never sent. */
  key: string
  /** The name shown in PostHog, kept in step so the two are recognisably one thing. */
  name: string
  target: LifecycleTarget
  subject: string
  /** What the inbox previews. PostHog stores this next to the body, not inside it. */
  preheader: string
  /**
   * The shell markup PostHog stores in its single Unlayer `html` block.
   *
   * Deliberately not a whole document: Unlayer supplies `<html>` itself and
   * re-renders this block into the message it sends.
   */
  html: string
  /** The plain-text alternative. PostHog keeps one per email; the shell has none. */
  text: string
}
