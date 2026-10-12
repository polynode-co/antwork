'use client'

import { useMemo } from 'react'
import { NextIntlClientProvider, useLocale, useMessages } from 'next-intl'
import { mergeMessages, type Messages } from './merge-messages'

/**
 * Adds a route segment's namespaces to the ones its parents already provide.
 *
 * `NextIntlClientProvider` does not merge: a nested provider's `messages`
 * REPLACE the parent's (see `IntlProvider` in use-intl). So the merge happens
 * here, on the client, from the parent context. That way each payload carries
 * only its own namespaces once, rather than every segment re-sending the base
 * set merged in on the server.
 */
export function ScopedMessagesProvider({
  messages,
  children,
}: {
  messages: Messages
  children: React.ReactNode
}) {
  const parent = useMessages() as Messages
  const locale = useLocale()
  const merged = useMemo(() => mergeMessages(parent, messages), [parent, messages])
  return (
    <NextIntlClientProvider locale={locale} messages={merged}>
      {children}
    </NextIntlClientProvider>
  )
}
