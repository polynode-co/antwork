"use client"

import * as React from "react"
import { useState, useEffect, useMemo, useCallback } from "react"
import { useRouter } from "@/i18n/routing"
import { useSafePathname } from "@/hooks/use-safe-pathname"
import { Plus } from "lucide-react"
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { restrictToVerticalAxis, restrictToParentElement } from "@dnd-kit/modifiers"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { useAuth } from "@/components/auth/auth-context"
import { useWorkspace } from "@/contexts/workspace-context"
import { getImageUrl } from "@/lib/image-utils"
import { UserMenu } from "@/components/navigation/user-menu"



function CreateWorkspaceButton() {
  const router = useRouter()

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          onClick={() => router.push('/workspace/new')}
          className="flex items-center justify-center w-10 h-10  border border-dashed border-[#C4BFB6] hover:border-[#777777] hover:bg-[#F5F2EC] transition-all"
          aria-label="Create workspace"
        >
          <Plus className="h-4 w-4 text-[#777777]" strokeWidth={1.75} />
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" className="bg-[#1A1A1A] text-[#FDFCF9] border-[#1A1A1A] font-sans text-[12px]">
        <p>Create workspace</p>
      </TooltipContent>
    </Tooltip>
  )
}

function SortableWorkspaceItem({
  ws,
  isActive,
  logo,
  onClick,
}: {
  ws: { id: string; name: string }
  isActive: boolean
  logo: string | null
  onClick: () => void
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: ws.id })

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 10 : undefined,
    cursor: isDragging ? 'grabbing' : 'grab',
  }

  const initial = ws.name.charAt(0).toUpperCase()

  // Active state visuals: orange border + (orange-fill bg if no logo, white bg if logo).
  // Inactive: subtle cream surface that hover-lifts; matches the sidebar palette.
  const buttonClass = isActive
    ? logo
      ? 'bg-flame-tint border-[1.5px] border-ink'
      : 'bg-flame border-[1.5px] border-ink'
    : 'bg-paper border border-rule hover:border-ink hover:bg-band'

  const fallbackClass = isActive
    ? logo
      ? 'bg-transparent text-[#FF6D1F]'
      : 'bg-transparent text-[#1A1A1A]'
    : 'bg-transparent text-[#777777]'

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          ref={setNodeRef}
          style={style}
          {...attributes}
          {...listeners}
          onClick={onClick}
          className={`relative flex items-center justify-center w-10 h-10  transition-all touch-none cursor-grab active:cursor-grabbing ${buttonClass}`}
        >
          <Avatar className="w-full h-full ">
            {logo ? (
              <AvatarImage
                src={getImageUrl(logo)}
                alt={ws.name}
                className="object-contain p-1"
              />
            ) : null}
            <AvatarFallback className={` font-sans text-[13px] font-bold ${fallbackClass}`}>
              {initial}
            </AvatarFallback>
          </Avatar>
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" className="bg-[#1A1A1A] text-[#FDFCF9] border-[#1A1A1A] font-sans text-[12px]">
        <p>{ws.name}</p>
      </TooltipContent>
    </Tooltip>
  )
}

export function WorkspaceRail() {
  const { userProfile, updateUserProfile } = useAuth()
  const router = useRouter()
  const pathname = useSafePathname()
  const {
    currentWorkspace,
    workspaces,
    setCurrentWorkspace,
  } = useWorkspace()

  // Local order state — updated optimistically on drag, synced to Firestore
  const [localOrder, setLocalOrder] = useState<string[]>([])

  // Sync local order from profile + workspaces
  useEffect(() => {
    const savedOrder = userProfile?.workspaceOrder || []
    const wsIds = workspaces.map(w => w.id)
    // Keep saved order for existing workspaces, append new ones at end
    const ordered = savedOrder.filter(id => wsIds.includes(id))
    const newIds = wsIds.filter(id => !ordered.includes(id))
    setLocalOrder([...ordered, ...newIds])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaces.map(w => w.id).join(','), userProfile?.workspaceOrder?.join(',')])

  const orderedWorkspaces = useMemo(() => {
    const wsMap = new Map(workspaces.map(w => [w.id, w]))
    return localOrder.map(id => wsMap.get(id)).filter(Boolean) as typeof workspaces
  }, [workspaces, localOrder])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  )

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return

    const oldIndex = localOrder.indexOf(active.id as string)
    const newIndex = localOrder.indexOf(over.id as string)
    if (oldIndex === -1 || newIndex === -1) return

    const newOrder = arrayMove(localOrder, oldIndex, newIndex)
    // Update local state immediately (no snap-back)
    setLocalOrder(newOrder)

    // Persist to Firestore in background
    // error-reporting: log-only — a background preference write; the UI already
    // updated optimistically and the next load recomputes
    updateUserProfile({ workspaceOrder: newOrder }).catch(e =>
      console.error('Failed to save workspace order:', e)
    )
  }, [localOrder, updateUserProfile])

  // Logos live directly on the workspace doc now — no per-workspace fetch needed.
  const workspaceLogos = useMemo(() => {
    const out: Record<string, string | null> = {}
    for (const w of workspaces) out[w.id] = w.logoUrl ?? null
    return out
  }, [workspaces])

  const handleWorkspaceClick = async (workspace: typeof workspaces[0]) => {
    await setCurrentWorkspace(workspace)
    const pathParts = pathname ? pathname.split('/') : []
    const workspaceIndex = pathParts.indexOf('workspace')
    let pagePath = 'compose'
    if (workspaceIndex !== -1 && pathParts.length > workspaceIndex + 2) {
      pagePath = pathParts.slice(workspaceIndex + 2).join('/')
    }
    router.push(`/workspace/${workspace.id}/${pagePath}`)
  }

  return (
    <div className="hidden md:flex flex-col items-center w-[56px] flex-shrink-0 bg-[#F0ECE3] py-3 gap-2 h-svh">
      {/* Workspace icons — draggable */}
      <div className="flex flex-col items-center gap-2 flex-1 overflow-y-auto scrollbar-hide">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          modifiers={[restrictToVerticalAxis, restrictToParentElement]}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={orderedWorkspaces.map(w => w.id)} strategy={verticalListSortingStrategy}>
            {orderedWorkspaces.map((ws) => (
              <SortableWorkspaceItem
                key={ws.id}
                ws={ws}
                isActive={currentWorkspace?.id === ws.id}
                logo={workspaceLogos[ws.id] || null}
                onClick={() => handleWorkspaceClick(ws)}
              />
            ))}
          </SortableContext>
        </DndContext>

        {/* Divider */}
        {workspaces.length > 0 && (
          <div className="w-5 h-px bg-rule my-1" />
        )}

        {/* Add workspace */}
        <CreateWorkspaceButton />
      </div>

      {/* User avatar with dropdown */}
      <UserMenu />
    </div>
  )
}
