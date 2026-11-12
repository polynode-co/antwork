import { emailCode, emailHeading, emailMetaRow, emailPanel } from '../../email-layout'
import { fillSlots, lifecycleHtml } from './shell'
import type { LifecycleEmail } from './types'

/**
 * The one email behind every `admin_notice` (`src/lib/admin-notice.ts`): a
 * heads-up to Iker, not to a user. Generic on purpose: the event carries the
 * subject, label/value `lines` and an optional preformatted `body`, so a new
 * kind of notice needs no new template or workflow.
 *
 * Event values carry no Liquid escape filter: PostHog's email renderer already
 * escapes every Liquid output, so the filter escaped twice and an apostrophe
 * arrived as `&#39;` (MCP report, 2026-11-06). A stranger's name or text is
 * still escaped, once, by PostHog. No signature, no unsubscribe:
 * it is addressed to the person who wrote it.
 */
const SUBJECT = '{{ event.properties.subject }}'
/** The subject inside markup; PostHog escapes it (see above). */
const SUBJECT_HTML = '{{ event.properties.subject }}'

const LINES_HTML = `{% for line in event.properties.lines %}${emailMetaRow(
  '{{ line.label }}',
  '{{ line.value }}'
)}{% endfor %}`

const BODY_HTML = `{% if event.properties.body %}${emailCode(
  '<span style="white-space:pre-wrap;">{{ event.properties.body }}</span>'
)}{% endif %}`

const html = fillSlots(
  lifecycleHtml('PREHEADERSLOT', [emailHeading(SUBJECT_HTML), emailPanel(LINES_HTML), BODY_HTML].join('\n')),
  // The shell escapes the preheader, which would mangle the Liquid quotes.
  { PREHEADERSLOT: SUBJECT_HTML }
)

const text = [
  SUBJECT,
  '',
  '{% for line in event.properties.lines %}{{ line.label }}: {{ line.value }}\n{% endfor %}',
  '{% if event.properties.body %}{{ event.properties.body }}{% endif %}',
].join('\n')

export const adminNotice: LifecycleEmail = {
  sender: 'antwork',
  key: 'admin-notice',
  name: 'Admin notices',
  target: {
    kind: 'hog_flow_action',
    id: '01a16d08-795a-0000-b2c3-a4b3ae72a5f0',
    actionId: 'email_iker',
  },
  subject: SUBJECT,
  preheader: SUBJECT,
  html,
  text,
}
