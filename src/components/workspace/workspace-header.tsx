'use client'

import React, { useState, useEffect } from 'react'
import { Search, Grid, HelpCircle, Bell, Settings, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'

export function WorkspaceHeader() {
  const [searchQuery, setSearchQuery] = useState('')
  const [mounted, setMounted] = useState(false)
  const router = useRouter()
  const { currentWorkspace } = useWorkspace()

  useEffect(() => {
    setMounted(true)
  }, [])

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    // Implement search functionality here
    console.log('Search:', searchQuery)
  }

  // Don't render until mounted to avoid SSR/hydration issues
  if (!mounted) {
    return (
      <header className="sticky top-0 z-40 w-full bg-white">
        <div className="flex h-14 items-center justify-between px-16 xl:px-20 2xl:px-24">
          <div className="flex items-center flex-1 max-w-md">
            <div className="w-full h-9 rounded-md" style={{ backgroundColor: '#f5f6f8' }} />
          </div>
          <div className="flex items-center gap-1 md:gap-2">
            <div className="h-9 w-9 rounded-md bg-gray-100" />
            <div className="h-9 w-9 rounded-md bg-gray-100" />
            <div className="h-9 w-9 rounded-md bg-gray-100" />
            <div className="h-9 w-9 rounded-md bg-gray-100" />
            <div className="h-9 w-9 rounded-full bg-gray-100" />
          </div>
        </div>
      </header>
    )
  }

  return (
    <header className="sticky top-0 z-40 w-full bg-white">
      <div className="flex h-14 items-center justify-between px-16 xl:px-20 2xl:px-24">
        {/* Left: Search Bar */}
        <div className="flex items-center flex-1 max-w-md">
          <form onSubmit={handleSearch} className="relative w-full">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              type="search"
              placeholder="Search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 h-9 border-gray-200 focus:bg-white placeholder:text-gray-500"
              style={{ backgroundColor: '#f5f6f8' }}
            />
          </form>
        </div>

        {/* Right: Action Icons */}
        <div className="flex items-center gap-1 md:gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 text-gray-600 hover:text-gray-900 hover:bg-gray-100"
            title="Grid view"
          >
            <Grid className="h-5 w-5" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 text-gray-600 hover:text-gray-900 hover:bg-gray-100"
            title="Support"
            onClick={() => {
              if (currentWorkspace) {
                router.push(`/workspace/${currentWorkspace.id}/support`)
              }
            }}
          >
            <HelpCircle className="h-5 w-5" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 text-gray-600 hover:text-gray-900 hover:bg-gray-100 relative"
            title="Notifications"
          >
            <Bell className="h-5 w-5" />
            {/* Optional notification badge */}
            {/* <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-blue-500" /> */}
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 text-gray-600 hover:text-gray-900 hover:bg-gray-100"
            title="Settings"
            onClick={() => {
              if (currentWorkspace) {
                router.push(`/workspace/${currentWorkspace.id}/settings`)
              }
            }}
          >
            <Settings className="h-5 w-5" />
          </Button>

          <Button
            size="icon"
            className="h-9 w-9 bg-blue-600 hover:bg-blue-700 text-white rounded-full ml-1"
            title="Create new"
          >
            <Plus className="h-5 w-5" />
          </Button>
        </div>
      </div>
    </header>
  )
}

