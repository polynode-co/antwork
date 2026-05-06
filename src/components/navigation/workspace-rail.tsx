"use client"

import * as React from "react"
import { useState, useEffect, useMemo, useCallback } from "react"
import { useRouter } from "@/i18n/routing"
import { useSafePathname } from "@/hooks/use-safe-pathname"
import { Plus, LogOut, CreditCard, Settings } from "lucide-react"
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
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import { useAuth } from "@/components/auth/auth-context"
import { useTranslations } from "next-intl"
import { useWorkspace } from "@/contexts/workspace-context"
import { getImageUrl } from "@/lib/image-utils"
import { BrandDNA } from "@/types/database"
import { getDoc, doc } from "firebase/firestore"
import { db } from "@/lib/firebase"
import { UserSettingsModal } from "@/components/settings/user-settings-modal"

const getInitials = (name: string) =>
  name
    .split(" ")
    .map((word) => word.charAt(0))
    .join("")
    .toUpperCase()
    .slice(0, 2)

function UserAvatarMenu() {
  const { user, userProfile, logout } = useAuth()
  const router = useRouter()
  const tNav = useTranslations("navigation")
  const [logoutLoading, setLogoutLoading] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const displayName = userProfile?.displayName || user?.displayName || "User"
  const userEmail = user?.email || ""
  const avatarUrl = userProfile?.photoURL || user?.photoURL || ""

  const handleLogout = async () => {
    if (logoutLoading) return
    setLogoutLoading(true)
    try {
      await logout()
      router.push("/")
    } catch {
      router.push("/")
    } finally {
      setLogoutLoading(false)
    }
  }

  if (!user) return null

  const dropdownItemClasses =
    "cursor-pointer font-sans text-[13px] rounded-none text-[#1A1A1A] dark:text-[#1A1A1A] focus:bg-[#FAF7F1] focus:text-[#1A1A1A] hover:bg-[#FAF7F1] dark:focus:bg-[#FAF7F1] dark:focus:text-[#1A1A1A] dark:hover:bg-[#FAF7F1] py-2.5 px-3.5 gap-2.5 [&_svg]:size-3.5 [&_svg]:text-[#6B6B6B] dark:[&_svg]:text-[#6B6B6B]"

  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label={displayName}
          className="flex items-center justify-center w-10 h-10 rounded-[10px] border border-[#E5E2DC] hover:border-[#C4BFB6] hover:bg-[#F5F2EC] transition-all overflow-hidden"
        >
          <Avatar className="w-full h-full rounded-[8px]">
            {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
            <AvatarFallback className="rounded-[8px] bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[11px] font-semibold">
              {getInitials(displayName)}
            </AvatarFallback>
          </Avatar>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="right"
        align="end"
        sideOffset={8}
        className="w-64 rounded-none border border-[#E5E2DC] dark:border-[#E5E2DC] bg-[#FDFCF9] dark:bg-[#FDFCF9] text-[#1A1A1A] dark:text-[#1A1A1A] p-0 shadow-[0_18px_50px_-12px_rgba(26,26,26,0.18)]"
      >
        <DropdownMenuLabel className="p-0 font-normal">
          <div className="flex items-center gap-2.5 px-3 py-3 border-b border-[#E5E2DC]">
            <Avatar className="h-8 w-8 border border-[#E5E2DC]">
              {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
              <AvatarFallback className="bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[10px] font-semibold">
                {getInitials(displayName)}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0 leading-tight">
              <div className="truncate font-sans text-[13px] font-semibold text-[#1A1A1A]">
                {displayName}
              </div>
              {userEmail && (
                <div className="truncate font-sans text-[11px] text-[#777777]">
                  {userEmail}
                </div>
              )}
            </div>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuGroup className="py-1.5">
          <DropdownMenuItem
            onClick={() => setSettingsOpen(true)}
            className={dropdownItemClasses}
          >
            <Settings />
            {tNav("settings")}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => router.push("/billing")}
            className={dropdownItemClasses}
          >
            <CreditCard />
            {tNav("billing")}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator className="bg-[#E5E2DC] dark:bg-[#E5E2DC] my-0" />
        <DropdownMenuItem
          onClick={handleLogout}
          disabled={logoutLoading}
          className={cn(
            dropdownItemClasses,
            "my-1.5 hover:!text-[#B91C1C] focus:!text-[#B91C1C] dark:hover:!text-[#B91C1C] dark:focus:!text-[#B91C1C] [&_svg]:hover:!text-[#B91C1C] [&_svg]:focus:!text-[#B91C1C]"
          )}
        >
          <LogOut />
          {logoutLoading ? tNav("loggingOut") : tNav("signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <UserSettingsModal open={settingsOpen} onOpenChange={setSettingsOpen} />
    </>
  )
}

function CreateWorkspaceButton() {
  const router = useRouter()

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          onClick={() => router.push('/workspace/new')}
          className="flex items-center justify-center w-10 h-10 rounded-[10px] border border-dashed border-[#C4BFB6] hover:border-[#777777] hover:bg-[#F5F2EC] transition-all"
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
      ? 'bg-[#FDFCF9] border-2 border-[#FF6D1F]'
      : 'bg-[#FF6D1F] border-2 border-[#FF6D1F]'
    : 'bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#C4BFB6] hover:bg-[#F5F2EC]'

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
          className={`relative flex items-center justify-center w-10 h-10 rounded-[10px] transition-all touch-none cursor-grab active:cursor-grabbing ${buttonClass}`}
        >
          <Avatar className="w-full h-full rounded-[8px]">
            {logo ? (
              <AvatarImage
                src={getImageUrl(logo)}
                alt={ws.name}
                className="object-contain p-1"
              />
            ) : null}
            <AvatarFallback className={`rounded-[8px] font-sans text-[13px] font-bold ${fallbackClass}`}>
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
    <div className="hidden md:flex flex-col items-center w-[56px] flex-shrink-0 bg-[#FAF7F1] border-r border-[#E5E2DC] py-3 gap-2 h-svh">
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
          <div className="w-5 h-px bg-[#E5E2DC] my-1" />
        )}

        {/* Add workspace */}
        <CreateWorkspaceButton />
      </div>

      {/* User avatar with dropdown */}
      <UserAvatarMenu />
    </div>
  )
}
