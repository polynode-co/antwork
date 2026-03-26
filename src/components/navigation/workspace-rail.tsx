"use client"

import * as React from "react"
import { useState, useEffect, useMemo, useCallback } from "react"
import { useRouter } from "@/i18n/routing"
import { useSafePathname } from "@/hooks/use-safe-pathname"
import { Plus, LogOut, TrendingUp, CreditCard, Settings } from "lucide-react"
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useAuth } from "@/components/auth/auth-context"
import { useWorkspace } from "@/contexts/workspace-context"
import { useTranslations } from "next-intl"
import { getImageUrl } from "@/lib/image-utils"
import { BrandDNA } from "@/types/database"
import { getDoc, doc } from "firebase/firestore"
import { db } from "@/lib/firebase"

function CreateWorkspaceButton() {
  const router = useRouter()

  return (
    <button
      onClick={() => router.push('/workspace/new')}
      className="flex items-center justify-center w-10 h-10 rounded-[10px] border border-dashed border-[#2a2a2a] hover:border-[#444] hover:bg-[#111] transition-all"
      title="Create workspace"
    >
      <Plus className="h-4 w-4 text-[#4B5563]" />
    </button>
  )
}

function UserAvatarMenu() {
  const { user, userProfile, logout } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const router = useRouter()
  const t = useTranslations('navigation')
  const [logoutLoading, setLogoutLoading] = useState(false)

  const displayName = userProfile?.displayName || user?.displayName || 'User'
  const userEmail = user?.email || ''
  const userAvatar = userProfile?.photoURL || user?.photoURL || ''

  const getInitials = (name: string) =>
    name.split(' ').map(w => w.charAt(0)).join('').toUpperCase().slice(0, 2)

  const handleLogout = async () => {
    if (logoutLoading) return
    setLogoutLoading(true)
    try {
      await logout()
      router.push('/')
    } catch {
      router.push('/')
    } finally {
      setLogoutLoading(false)
    }
  }

  if (!user) return null

  const menuItemClasses = "cursor-pointer font-jetbrains text-[11px] text-[#9CA3AF] hover:!bg-[#1a1a1a] focus:!bg-[#1a1a1a] hover:!text-[#FAFAFA] focus:!text-[#FAFAFA] py-2 px-3 gap-2.5 [&>svg]:size-3.5 [&>svg]:text-[#4B5563]"

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex items-center justify-center hover:opacity-80 transition-opacity">
          <Avatar className="w-8 h-8 rounded-full border border-[#2a2a2a]">
            {userAvatar ? (
              <AvatarImage src={userAvatar} alt={displayName} />
            ) : null}
            <AvatarFallback className="bg-[#1a1a1a] text-[#9CA3AF] font-jetbrains text-[10px] font-semibold">
              {getInitials(displayName)}
            </AvatarFallback>
          </Avatar>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="right"
        align="end"
        sideOffset={8}
        className="min-w-52 rounded-none shadow-2xl border-[#2a2a2a] bg-[#0F0F0F] p-0"
      >
        <div className="flex items-center gap-2.5 px-3 py-3 border-b border-[#1a1a1a]">
          <Avatar className="h-7 w-7 rounded border border-[#2a2a2a]">
            {userAvatar ? (
              <AvatarImage src={userAvatar} alt={displayName} />
            ) : null}
            <AvatarFallback className="rounded bg-[#1a1a1a] text-[#4B5563] font-jetbrains text-[10px] font-semibold">
              {getInitials(displayName)}
            </AvatarFallback>
          </Avatar>
          <div className="grid flex-1 text-left leading-tight">
            <span className="truncate font-jetbrains text-[11px] font-semibold text-[#FAFAFA]">{displayName}</span>
            <span className="truncate font-jetbrains text-[10px] text-[#4B5563]">{userEmail}</span>
          </div>
        </div>
        <div className="py-1">
          <DropdownMenuItem
            onClick={() => router.push(currentWorkspace ? `/workspace/${currentWorkspace.id}/usage` : '/usage')}
            className={menuItemClasses}
          >
            <TrendingUp />
            {t('usage')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => router.push('/billing')}
            className={menuItemClasses}
          >
            <CreditCard />
            {t('billing')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => router.push(currentWorkspace ? `/workspace/${currentWorkspace.id}/settings` : '/settings')}
            className={menuItemClasses}
          >
            <Settings />
            {t('settings')}
          </DropdownMenuItem>
        </div>
        <div className="border-t border-[#1a1a1a]">
          <DropdownMenuItem
            onClick={handleLogout}
            disabled={logoutLoading}
            className={`${menuItemClasses} my-1 hover:!text-red-400 focus:!text-red-400`}
          >
            <LogOut />
            {logoutLoading ? t('loggingOut') : t('signOut')}
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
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

  const getIcon = (name: string) => {
    if (name.length <= 2) return name.toUpperCase()
    return name.substring(0, 1).toUpperCase()
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          ref={setNodeRef}
          style={style}
          {...attributes}
          {...listeners}
          onClick={onClick}
          className={`relative flex items-center justify-center w-10 h-10 rounded-[10px] transition-all touch-none cursor-grab active:cursor-grabbing ${
            isActive
              ? 'bg-[#1a1a1a] border-2 border-palette-orange'
              : 'bg-[#1a1a1a] border border-[#2a2a2a] hover:border-[#444] hover:bg-[#222]'
          }`}
        >
          <Avatar className="w-full h-full rounded-[8px]">
            {logo ? (
              <AvatarImage
                src={getImageUrl(logo)}
                alt={ws.name}
                className="object-contain p-1"
              />
            ) : null}
            <AvatarFallback className={`rounded-[8px] font-jetbrains text-sm font-bold ${
              isActive
                ? 'bg-transparent text-palette-orange'
                : 'bg-transparent text-[#6B7280]'
            }`}>
              {getIcon(ws.name)}
            </AvatarFallback>
          </Avatar>
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" className="bg-[#0F0F0F] text-[#FAFAFA] border-[#2a2a2a] font-jetbrains text-xs">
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

  const [workspaceLogos, setWorkspaceLogos] = useState<Record<string, string | null>>({})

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
    updateUserProfile({ workspaceOrder: newOrder }).catch(e =>
      console.error('Failed to save workspace order:', e)
    )
  }, [localOrder, updateUserProfile])

  // Load logos for workspaces that don't have one cached yet
  useEffect(() => {
    const wsIds = workspaces.map(ws => ws.id)
    const missing = wsIds.filter(id => !(id in workspaceLogos))
    if (missing.length === 0) return

    const loadLogos = async () => {
      const newLogos: Record<string, string | null> = {}
      await Promise.all(
        missing.map(async (id) => {
          try {
            const brandDoc = await getDoc(doc(db, 'brand_dna', id))
            if (brandDoc.exists()) {
              const brandDna = brandDoc.data() as BrandDNA
              newLogos[id] = brandDna.brandIdentity?.branding?.logo || null
            } else {
              newLogos[id] = null
            }
          } catch {
            newLogos[id] = null
          }
        })
      )
      setWorkspaceLogos(prev => ({ ...prev, ...newLogos }))
    }
    loadLogos()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaces.map(w => w.id).join(',')])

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
    <div className="hidden md:flex flex-col items-center w-[56px] flex-shrink-0 bg-[#0A0A0A] border-r border-[#1a1a1a] py-3 gap-2 h-svh">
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
          <div className="w-5 h-px bg-[#2a2a2a] my-1" />
        )}

        {/* Add workspace */}
        <CreateWorkspaceButton />
      </div>

      {/* User avatar with dropdown */}
      <UserAvatarMenu />
    </div>
  )
}
