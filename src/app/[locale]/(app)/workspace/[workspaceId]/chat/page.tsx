import { redirect } from 'next/navigation'

export default function AgentPage({
  params,
}: {
  params: { locale: string; workspaceId: string }
}) {
  redirect(`/${params.locale}/workspace/${params.workspaceId}/compose`)
}
