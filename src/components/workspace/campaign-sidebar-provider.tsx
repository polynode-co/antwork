'use client'

import React, { createContext, useContext, useState, ReactNode } from 'react'
import { CampaignPostsSidebar, CampaignPostsSidebarProps } from './campaign-posts-sidebar'

interface CampaignSidebarContextValue {
  sidebarProps: CampaignPostsSidebarProps | null
  setSidebarProps: (props: CampaignPostsSidebarProps | null) => void
}

const CampaignSidebarContext = createContext<CampaignSidebarContextValue | null>(null)

export function useCampaignSidebar() {
  const context = useContext(CampaignSidebarContext)
  if (!context) {
    throw new Error('useCampaignSidebar must be used within CampaignSidebarProvider')
  }
  return context
}

// Component that renders the sidebar based on props from pages
export function CampaignSidebarRenderer() {
  const { sidebarProps } = useCampaignSidebar()

  if (!sidebarProps) {
    return null
  }

  // Render the sidebar directly - it replaces AppSidebar in the sidebar slot
  // CampaignPostsSidebar has its own fixed positioning and styling
  return <CampaignPostsSidebar {...sidebarProps} />
}

export function CampaignSidebarProvider({ children }: { children: ReactNode }) {
  const [sidebarProps, setSidebarProps] = useState<CampaignPostsSidebarProps | null>(null)

  return (
    <CampaignSidebarContext.Provider value={{ sidebarProps, setSidebarProps }}>
      {children}
    </CampaignSidebarContext.Provider>
  )
}























