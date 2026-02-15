'use client'

import React, { createContext, useContext, useState, useCallback, ReactNode } from 'react'
import { CampaignPostsSidebar, CampaignPostsSidebarProps } from './campaign-posts-sidebar'

// Split into two contexts to prevent re-rendering consumers that only need the setter
const SidebarPropsContext = createContext<CampaignPostsSidebarProps | null>(null)
const SidebarSetterContext = createContext<((props: CampaignPostsSidebarProps | null) => void) | null>(null)

export function useCampaignSidebar() {
  const setSidebarProps = useContext(SidebarSetterContext)
  if (!setSidebarProps) {
    throw new Error('useCampaignSidebar must be used within CampaignSidebarProvider')
  }
  return { setSidebarProps }
}

// Component that renders the sidebar based on props from pages
export function CampaignSidebarRenderer() {
  const sidebarProps = useContext(SidebarPropsContext)

  if (!sidebarProps) {
    return null
  }

  // Render the sidebar directly - it replaces AppSidebar in the sidebar slot
  // CampaignPostsSidebar has its own fixed positioning and styling
  return <CampaignPostsSidebar {...sidebarProps} />
}

export function CampaignSidebarProvider({ children }: { children: ReactNode }) {
  const [sidebarProps, setSidebarProps] = useState<CampaignPostsSidebarProps | null>(null)

  // Stable setter that never changes identity
  const stableSetter = useCallback((props: CampaignPostsSidebarProps | null) => {
    setSidebarProps(props)
  }, [])

  return (
    <SidebarSetterContext.Provider value={stableSetter}>
      <SidebarPropsContext.Provider value={sidebarProps}>
        {children}
      </SidebarPropsContext.Provider>
    </SidebarSetterContext.Provider>
  )
}
