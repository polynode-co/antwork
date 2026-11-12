import { getChangelog } from '@/lib/changelog'
import { RequestFeatureView, type ShippedItem } from '@/components/support/request-feature-view'

/**
 * Request a feature (antwork.pen f8N8NO; wnzWV once sent). Its own page since
 * Help v3, so ideas do not queue behind bug reports, beside the last five
 * changelog entries so a request can see what already shipped. The changelog
 * is read here on the server (it lives on disk); the form is the client view.
 */
export default async function RequestFeaturePage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params
  const entries = getChangelog(locale)
  const shipped: ShippedItem[] = (entries.length ? entries : getChangelog('en'))
    .slice(0, 5)
    .map(({ slug, date, title }) => ({ slug, date, title }))
  return <RequestFeatureView shipped={shipped} />
}
