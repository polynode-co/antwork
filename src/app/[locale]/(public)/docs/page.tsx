import { redirect } from 'next/navigation'

/**
 * The standalone docs section was retired alongside the AI-first repositioning
 * — the landing's install panel + per-client install modal cover everything the
 * old docs explained, and we no longer market to developers building on the
 * REST API. Anyone who lands here from a stale link or bookmark gets bounced
 * to the install section on the home page.
 */
export default function DocsRedirect() {
  redirect('/#install')
}
