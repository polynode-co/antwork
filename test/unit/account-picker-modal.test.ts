import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * The picker is a modal on Connections, and the wiring that makes that true.
 *
 * It was a route the OAuth callback redirected to, whose every exit —
 * cancel, an empty result, a failed load, a bad session — did
 * `router.push('/analytics')`. Backing out of "which LinkedIn pages do you
 * want" landed you on a chart. The pieces below are what stop that being true
 * again, and each of them is a one-line edit away from being wrong in a way
 * nothing else would notice.
 */

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

const MODAL = read('src/components/connections/account-picker-modal.tsx')
/** Comments stripped, so "does not do X" assertions read code, not prose. */
const MODAL_CODE = MODAL.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
const CONNECTIONS = read(
  'src/app/[locale]/(app)/workspace/[workspaceId]/connections/page.tsx'
)
const OLD_ROUTE = read(
  'src/app/[locale]/(app)/workspace/[workspaceId]/socials/[platform]/select/page.tsx'
)

describe('account picker modal', () => {
  it.each(['linkedin', 'youtube'])('%s callback lands on Connections', (platform) => {
    // These two are the only callbacks that hand off to a picker; the rest save
    // the account themselves.
    const source = read(`src/app/api/socials/${platform}/callback/route.ts`)
    expect(source).toContain(`connections?select=${platform}&sessionId=`)
    expect(source).not.toContain(`socials/${platform}/select?sessionId=`)
  })

  it('keeps the old route alive as a redirect', () => {
    // A `sessionId` handed out before the deploy is already in someone's
    // browser, and its `oauth_sessions` document is good for ten minutes.
    // Deleting the route turns that into a 404 mid-connect.
    expect(OLD_ROUTE).toContain('redirect(')
    expect(OLD_ROUTE).toContain('/connections?')
    expect(OLD_ROUTE).toContain('query.set(\'sessionId\', sessionId)')
    // And it must carry the locale rather than dumping an /es user on /en.
    expect(OLD_ROUTE).toContain('locale,')
  })

  it('opens from the URL but does not stay open from it', () => {
    // The params are how it OPENS — the OAuth round trip leaves the app, so no
    // component state survives to do it. Keeping it open from them would mean a
    // navigation just to close a dialog, and a reload would reopen a checkout
    // session already spent.
    expect(CONNECTIONS).toContain("searchParams.get('select')")
    expect(CONNECTIONS).toContain("searchParams.get('sessionId')")
    expect(CONNECTIONS).toContain('setPicker({ platform: selectParam, sessionId: sessionIdParam })')
    expect(CONNECTIONS).toContain('clearPickerParams()')
  })

  it('reports success through the channel SocialsTab already owns', () => {
    // `useSearchParams` does not observe a `replaceState`, so the toast and the
    // account reload need a real navigation or they never happen.
    expect(CONNECTIONS).toContain('router.replace(`${pathname}?success=${platform}_connected`')
    // ...while the clear stays a replaceState, because nothing needs to react
    // to it and this page polls on a timer.
    expect(CONNECTIONS).toContain('window.history.replaceState')
  })

  it('never sends the user somewhere unrelated', () => {
    // The whole reason for the move. No exit from the picker may navigate.
    // Not "no mention of analytics" — the module imports `trackFlowFailure`
    // from `@/lib/analytics`. The claim is that it performs no route
    // navigation at all: closing is closing.
    expect(MODAL_CODE).not.toMatch(/router\.(push|replace)\(/)
    expect(MODAL_CODE).not.toContain('useRouter')
    expect(MODAL_CODE).not.toContain('/analytics`')
  })

  it('promises checkout only when checkout is what happens', () => {
    // The bug this pins: "does this cost money" and "is a payment step coming"
    // are different questions, and the button asked the first one. A subscribed
    // user past the allowance was told "Continue to payment" and then watched
    // four accounts connect with no payment step — with a card on file the
    // seats are added to the existing subscription and prorated, which is the
    // frictionless path, not a missing one.
    expect(MODAL).toContain("subscription?.hasAccountSubscription === true")
    expect(MODAL).toContain('const goesToCheckout = billedCount > 0 && !hasCardOnFile')
    expect(MODAL).toContain("goesToCheckout ? t('continueToPayment') : t('connect')")
    // The price is still stated in both worlds — only the verb changes.
    expect(MODAL).toContain("t('priceOnSubscription'")
    expect(MODAL).toContain("t('priceBilled'")
  })

  it('learns about the card from the server, not from a guess', () => {
    const route = read('src/app/api/user/subscription/route.ts')
    expect(route).toContain('hasAccountSubscription: await hasAccountSubscription(userId)')
    expect(route).toContain('accountSubscriptionId')
    const context = read('src/contexts/subscription-context.tsx')
    expect(context).toContain('hasAccountSubscription?: boolean')
  })

  it('still goes to checkout when the selection is a purchase', () => {
    // 402 carries a Stripe URL. That is the one navigation the modal makes, and
    // losing it would silently turn a purchase into a refusal.
    expect(MODAL).toContain('response.status === 402')
    expect(MODAL).toContain('body?.paywallUrl ?? body?.checkoutUrl')
    expect(MODAL).toContain('window.location.href = next')
  })

  it('cannot be dismissed mid-save', () => {
    // Radix routes Esc, the overlay click and the X through `onOpenChange`, so
    // this one guard covers all three.
    expect(MODAL).toContain("onOpenChange={(next) => !saving && !next && dismiss('escape_or_overlay')}")
  })

  it('counts every way the user walks away from it', () => {
    // A picker closed without connecting was invisible: the attempt simply
    // stopped. Each user-driven exit goes through `dismiss`, which emits
    // `social_picker_dismissed` and then closes.
    expect(MODAL_CODE).toContain("onClick={() => dismiss('close_button')}")
    expect(MODAL_CODE).toContain("onClick={() => dismiss('cancel')}")
    expect(MODAL_CODE).toContain("dismiss('escape_or_overlay')")
    expect(MODAL_CODE).toContain('activation.socialPickerDismissed({')
    for (const prop of ['reason,', 'platform,', 'selected_count: selected.size', 'account_count:']) {
      expect(MODAL_CODE).toContain(prop)
    }
    // No exit may bypass it...
    expect(MODAL_CODE).not.toContain('onClick={onClose}')
    // ...except the failed load, which closes on the user's behalf and is
    // already a `flow_failure`, not a dismissal.
    const loadFailure = MODAL_CODE.slice(MODAL_CODE.indexOf("'accounts_fetch_failed'"))
    expect(loadFailure.slice(0, 400)).toContain('onClose()')
  })

  it('bounds the accounts fetch', () => {
    // A hung request must not leave the modal on its spinner with no way out.
    expect(MODAL).toContain('AbortController')
    expect(MODAL).toContain('ACCOUNTS_FETCH_TIMEOUT_MS')
    expect(MODAL).toContain('accounts_fetch_timeout')
  })

  it('wears the house modal shell', () => {
    for (const token of [
      'bg-paper border-[1.5px] border-ink rounded-[4px]',
      'shadow-[0_6px_0_0_theme(colors.lift)]',
      'border-b-[1.5px] border-ink',
      'bg-band border-t-[1.5px] border-ink',
      'font-ibm-plex text-[20px] font-bold',
    ]) {
      expect(MODAL).toContain(token)
    }
    // The scroll belongs to the body, so the footer — which carries the price —
    // is never below the fold.
    expect(MODAL).toContain('flex-1 min-h-0 overflow-auto')
    // And DialogContent's own floating close button stays hidden; the design
    // puts one in the header.
    expect(MODAL).toContain('[&>button:last-child]:hidden')
  })

  it('ships its copy in both locales', () => {
    for (const locale of ['en', 'es']) {
      const messages = JSON.parse(read(`src/messages/${locale}.json`))
      const copy = messages.socials.picker
      for (const key of [
        'title',
        'subtitle',
        'loading',
        'connect',
        'connecting',
        'continueToPayment',
        'cancel',
        'close',
        'alreadyConnected',
        'priceIncluded',
        'priceBilled',
        'priceOnSubscription',
      ]) {
        expect(typeof copy[key]).toBe('string')
      }
      for (const platform of ['linkedin', 'youtube', 'facebook']) {
        expect(typeof copy.tips[platform]).toBe('string')
      }
    }
  })

  it('has no hardcoded English left in it', () => {
    // The page it replaces had its headings, section labels, tips and button
    // labels written inline, so half the surface ignored the locale.
    for (const phrase of [
      'Continue to payment',
      'Connect selected',
      'Already connected',
      'Personal account',
      'Organization pages',
    ]) {
      expect(MODAL_CODE).not.toContain(phrase)
    }
  })
})
