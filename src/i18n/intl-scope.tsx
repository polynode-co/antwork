import enMessages from '@/messages/en.json'
import esMessages from '@/messages/es.json'
import { INTL_SCOPES, type IntlScopeName } from './client-namespaces'
import { pickMessages, type Messages } from './merge-messages'
import { ScopedMessagesProvider } from './scoped-messages-provider'

/**
 * Server side of the scoped client catalog. Never import this from a client
 * component: it imports both full catalogs, which would then ship as JS.
 */
export function scopeMessages(locale: string, scope: IntlScopeName): Messages {
  return pickMessages(locale === 'es' ? esMessages : enMessages, INTL_SCOPES[scope])
}

/**
 * Adds `scope`'s namespaces to the client messages for everything inside it.
 * Make it the OUTERMOST element a layout or page returns, so the layout's own
 * client chrome is inside it too (the guard test assumes so).
 */
export function IntlScope({
  scope,
  locale,
  children,
}: {
  scope: IntlScopeName
  locale: string
  children: React.ReactNode
}) {
  return <ScopedMessagesProvider messages={scopeMessages(locale, scope)}>{children}</ScopedMessagesProvider>
}

/** A layout that does nothing but add a scope. `export default scopedLayout('x')`. */
export function scopedLayout(scope: IntlScopeName) {
  return async function ScopedLayout({
    children,
    params,
  }: {
    children: React.ReactNode
    params: Promise<{ locale: string }>
  }) {
    const { locale } = await params
    return (
      <IntlScope scope={scope} locale={locale}>
        {children}
      </IntlScope>
    )
  }
}
