'use client'

import { AgentChat } from '@/components/agent/agent-chat'

export default function AgentPage() {
  return (
    <div className="relative flex flex-col flex-1 h-[calc(100svh-3.5rem)] overflow-hidden">
      <AgentChat />
    </div>
  )
}
