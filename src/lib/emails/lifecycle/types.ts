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

/**
 * Where PostHog keeps this email.
 *
 * There are two places, and the difference is load-bearing: **a workflow does
 * not reference a library template, it holds its own copy.** A `function_email`
 * step stores the whole message inline under `config.inputs.email.value`, and
 * that copy is what goes out. The content library is the thing you clone from
 * when building a step, not a live link.
 *
 * They have already drifted because of it — the "first post published" workflow
 * greets the reader by name while its library template just says "Hi,". So when
 * you change copy, change the target that actually sends.
 */
export type LifecycleTarget =
  | {
      /**
       * Written here, and nowhere in PostHog yet.
       *
       * The state between drafting an email and deciding to send it, which the
       * two kinds below could not express: both are an address, so an email
       * without one had to borrow an id it did not own or stay out of
       * `LIFECYCLE_EMAILS` entirely, where nothing renders or reviews it.
       *
       * The sync check reports these and does not count them as drift. Wiring
       * one means creating its template or workflow step in PostHog and
       * swapping this for the id that comes back.
       */
      kind: 'unpublished'
    }
  | {
      /**
       * A reusable template in the PostHog content library, addressed by
       * `/api/projects/:project/messaging_templates/:id/`.
       *
       * Does NOT send on its own. Keeping it accurate is still worth it — it is
       * what the next workflow gets cloned from — but an email whose only target
       * is this is an email nobody receives.
       */
      kind: 'messaging_template'
      id: string
    }
  | {
      /**
       * The email inside one workflow's `function_email` step, addressed by
       * `/api/projects/:project/hog_flows/:id/` and then by the step's id within
       * its `actions` array.
       *
       * This is what sends. Every workflow email is one of these, whether or not
       * a library template of the same name also exists.
       */
      kind: 'hog_flow_action'
      id: string
      actionId: string
      /** The library copy to keep in step, when there is one. */
      libraryTemplateId?: string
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
  /**
   * Who it reads as from (antwork.pen "Emails v2 · Map"): a note from Iker, a
   * notice from Antwork, or billing. Only the display name changes; the address
   * stays Iker's, so a reply always reaches him.
   */
  sender: EmailSender
  /**
   * The workflow's trigger and trigger mask, when git owns them too. The sync
   * writes them with the copy, so a change here reaches PostHog on the prd
   * deploy instead of by hand. Only on a `hog_flow_action` target.
   */
  workflow?: LifecycleWorkflow
  /**
   * The steps between the trigger and the email, and every edge, when git
   * owns them too. The sync writes them on the prd deploy like the copy, so a
   * change to the graph is reviewed here instead of made by hand in PostHog.
   * Only on a `hog_flow_action` target.
   */
  graph?: LifecycleGraph
}

/**
 * A workflow's graph without its trigger and email steps, which keep their own
 * owners (`workflow` and the copy). Filters only: PostHog compiles bytecode on save.
 */
export interface LifecycleGraph {
  steps: Array<{
    id: string
    type: 'conditional_branch' | 'wait_until_condition' | 'delay' | 'exit'
    name: string
    description: string
    config: Record<string, unknown>
  }>
  edges: Array<{ from: string; to: string; type: 'continue' | 'branch'; index?: number }>
}

/** The `hog_flows` fields the sync owns besides the email step. Filters only: PostHog compiles bytecode on save. */
export interface LifecycleWorkflow {
  trigger: {
    type: 'event'
    filters: {
      events: Array<{ id: string; name: string; type: 'events'; properties: Array<{ key: string; type: string; value: unknown; operator: string }> }>
      source: 'events'
      /** Filters on the person, beside each event's own. */
      properties?: Array<{ key: string; type: 'person'; value: unknown; operator: string }>
      filter_test_accounts: boolean
    }
  }
  trigger_masking: { hash: string; ttl: number; threshold: number | null } | null
}

export type EmailSender = 'iker' | 'antwork' | 'billing'

/** The From name for each sender. The PostHog sync writes it on every step. */
export const SENDER_NAMES: Record<EmailSender, string> = {
  iker: 'Iker González',
  antwork: 'Antwork',
  billing: 'Antwork Billing',
}
