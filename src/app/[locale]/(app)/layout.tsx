import { AppLayoutClient } from '@/components/layout/app-layout-client'
import { IntlScope } from '@/i18n/intl-scope'

// A server component so it can add the app's message scope around everything
// signed-in. The client shell (auth guard, workspace + jobs providers) is
// `AppLayoutClient`.
export default async function AppLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  return (
    <IntlScope scope="app" locale={locale}>
      <AppLayoutClient>{children}</AppLayoutClient>
    </IntlScope>
  )
}
