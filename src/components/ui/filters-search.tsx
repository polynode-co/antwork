'use client'

import React from 'react'
import Image from 'next/image'
import { Search, Filter, X, Check, Clock, FileText, CheckCircle2, AlertCircle, PlayCircle, Pause, Lightbulb, Eye } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useTranslations } from 'next-intl'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { cn } from '@/lib/utils'

export interface FilterOption {
  value: string
  label: string
  icon?: string // Optional icon path for platform logos
}

// Helper function to get platform logo path
const getPlatformLogo = (platform: string): string | null => {
  switch (platform) {
    case 'linkedin':
      return '/linkedin-logo.svg'
    case 'x':
      return '/x-logo.svg'
    case 'facebook':
      return '/facebook-logo.svg'
    case 'threads':
      return '/threads-logo.webp'
    case 'youtube':
      return '/youtube-logo.svg'
    case 'instagram':
      return '/instagram-logo.png'
    case 'tiktok':
      return '/tiktok-logo.svg'
    case 'pinterest':
      return '/pinterest-logo.svg'
    default:
      return null
  }
}

export interface SortOption {
  value: string
  label: string
}

export interface FiltersSearchProps {
  // Search
  searchPlaceholder?: string
  searchValue: string
  onSearchChange: (value: string) => void
  
  // Filters
  statusFilter?: {
    options: FilterOption[]
    selected: string[]
    onSelectionChange: (selected: string[]) => void
  }
  platformFilter?: {
    options: FilterOption[]
    selected: string[]
    onSelectionChange: (selected: string[]) => void
  }
  campaignFilter?: {
    options: FilterOption[]
    selected: string[]
    onSelectionChange: (selected: string[]) => void
  }
  customFilters?: Array<{
    label: string
    allLabel?: string // Optional custom label for "All" state (e.g., "All Type" instead of "All Type")
    options: FilterOption[]
    selected: string[]
    onSelectionChange: (selected: string[]) => void
  }>
  
  // Sort
  sortOptions?: SortOption[]
  sortValue?: string
  onSortChange?: (value: string) => void
  sortByLabel?: string // Optional label for "Sort By" (defaults to "Sort By")
  
  // Actions
  onClearFilters?: () => void
  showClearButton?: boolean
  className?: string
  hideCardWrapper?: boolean
  hideSearchBar?: boolean
  hideTitle?: boolean
  selectedLabel?: string // Optional label for "X selected" text (defaults to "selected")
}

export function FiltersSearch({
  searchPlaceholder,
  searchValue,
  onSearchChange,
  statusFilter,
  platformFilter,
  campaignFilter,
  customFilters = [],
  sortOptions,
  sortValue,
  onSortChange,
  sortByLabel,
  onClearFilters,
  showClearButton = true,
  className,
  hideCardWrapper = false,
  hideSearchBar = false,
  hideTitle = false,
  selectedLabel = 'selected',
}: FiltersSearchProps) {
  const t = useTranslations('common')
  const defaultSearchPlaceholder = searchPlaceholder || t('searchPlaceholder')
  const hasActiveFilters = 
    (statusFilter?.selected.length ?? 0) > 0 ||
    (platformFilter?.selected.length ?? 0) > 0 ||
    (campaignFilter?.selected.length ?? 0) > 0 ||
    customFilters.some(f => f.selected.length > 0) ||
    searchValue.trim().length > 0

  const handleClear = () => {
    onSearchChange('')
    statusFilter?.onSelectionChange([])
    platformFilter?.onSelectionChange([])
    campaignFilter?.onSelectionChange([])
    customFilters.forEach(f => f.onSelectionChange([]))
    onClearFilters?.()
  }

  const allFilters = [
    statusFilter && { label: 'Status', ...statusFilter },
    platformFilter && { label: 'Platform', ...platformFilter },
    campaignFilter && { label: 'Campaign', ...campaignFilter },
    ...customFilters,
  ].filter(Boolean) as Array<{
    label: string
    allLabel?: string
    options: FilterOption[]
    selected: string[]
    onSelectionChange: (selected: string[]) => void
  }>

  const filtersContent = (
    <>
      {/* Search Bar */}
      {!hideSearchBar && (
        <div className="relative group">
          <div className="absolute inset-0 bg-gradient-to-r from-palette-orange/5 via-transparent to-palette-orange/5 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity duration-200" />
          <div className="relative">
            <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 h-4 w-4 text-palette-navy/50 dark:text-palette-cream/50 group-hover:text-palette-navy dark:group-hover:text-palette-cream transition-colors" />
            <Input
              placeholder={defaultSearchPlaceholder}
              value={searchValue}
              onChange={(e) => onSearchChange(e.target.value)}
              className={cn(
                "pl-11 pr-4 h-11 border-gray-300 dark:border-palette-cream/10 bg-gray-100 dark:bg-palette-dark-lighter",
                "focus:border-gray-400 dark:focus:border-palette-cream/20 focus:ring-2 focus:ring-gray-200 dark:focus:ring-palette-orange/20",
                "transition-all duration-200",
                "placeholder:text-gray-400 dark:placeholder:text-palette-cream/50",
                "text-palette-navy dark:text-palette-cream",
                searchValue && "border-gray-400 dark:border-palette-cream/20 bg-gray-100 dark:bg-palette-dark-lighter/80"
              )}
            />
          </div>
        </div>
      )}

      {/* Filter Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {allFilters.map((filter, index) => (
            <div key={index} className="space-y-2">
              <Label className="text-sm font-semibold text-palette-navy dark:text-palette-cream flex items-center gap-1.5">
                <div className="w-1 h-4 bg-gradient-to-b from-palette-orange to-palette-orange/50 rounded-full" />
                {filter.label}
              </Label>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className={cn(
                      "flex w-full items-center justify-between rounded-md border h-10 px-4 py-2",
                      "border-gray-300 dark:border-palette-cream/10 bg-gray-100 dark:bg-palette-dark-lighter",
                      "hover:border-gray-400 dark:hover:border-palette-cream/20 hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/80",
                      "transition-all duration-200",
                      "focus:border-gray-400 dark:focus:border-palette-cream/20 focus:ring-2 focus:ring-gray-200 dark:focus:ring-palette-orange/20",
                      "text-palette-navy dark:text-palette-cream text-sm",
                      "shadow-sm",
                      "focus:outline-none",
                      filter.selected.length > 0 && "border-gray-400 dark:border-palette-cream/20 bg-gray-100 dark:bg-palette-dark-lighter/80"
                    )}
                  >
                    <span className="truncate">
                      {filter.selected.length === 0
                        ? (filter.allLabel || `All ${filter.label}`)
                        : `${filter.selected.length} ${selectedLabel}`}
                    </span>
                    <svg
                      className="h-4 w-4 shrink-0 opacity-50"
                      xmlns="http://www.w3.org/2000/svg"
                      width="24"
                      height="24"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className={cn(
                    "bg-gray-100 dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 min-w-[200px]",
                    "shadow-lg shadow-palette-navy/5",
                    "text-gray-900 dark:text-palette-cream"
                  )}
                >
                  {filter.options.map((option) => {
                    const isSelected = filter.selected.includes(option.value)
                    const isPlatformFilter = filter.label === 'Platform'
                    const isStatusFilter = filter.label === 'Status'
                    const logoPath = isPlatformFilter ? (option.icon || getPlatformLogo(option.value)) : null
                    
                    // Get status icon
                    const getStatusIcon = (status: string) => {
                      switch (status.toLowerCase()) {
                        case 'planning':
                          return <Lightbulb className="h-4 w-4 text-yellow-600" />
                        case 'in review':
                          return <Eye className="h-4 w-4 text-purple-600" />
                        case 'scheduled':
                          return <Clock className="h-4 w-4 text-blue-600" />
                        case 'running':
                          return <PlayCircle className="h-4 w-4 text-orange-600" />
                        case 'finished':
                          return <CheckCircle2 className="h-4 w-4 text-green-600" />
                        case 'paused':
                          return <Pause className="h-4 w-4 text-gray-600" />
                        case 'draft':
                          return <FileText className="h-4 w-4 text-gray-600" />
                        case 'published':
                          return <CheckCircle2 className="h-4 w-4 text-green-600" />
                        case 'failed':
                          return <AlertCircle className="h-4 w-4 text-red-600" />
                        default:
                          return null
                      }
                    }
                    
                    return (
                      <DropdownMenuItem
                        key={option.value}
                        onClick={(e) => {
                          e.preventDefault()
                          if (isSelected) {
                            filter.onSelectionChange(
                              filter.selected.filter((s) => s !== option.value)
                            )
                          } else {
                            filter.onSelectionChange([...filter.selected, option.value])
                          }
                        }}
                        className={cn(
                          "cursor-pointer flex items-center justify-between px-3 py-2",
                          "hover:bg-gray-50 dark:hover:bg-white/10 focus:bg-gray-50 dark:focus:bg-white/10 transition-colors",
                          "text-gray-900 dark:text-palette-cream",
                          isSelected && "bg-palette-orange/10 dark:bg-palette-orange/20"
                        )}
                      >
                        <div className="flex items-center gap-2">
                          {logoPath && (
                            <div className="w-4 h-4 flex items-center justify-center flex-shrink-0">
                              <Image
                                src={logoPath}
                                alt={option.label}
                                width={16}
                                height={16}
                                className="object-contain w-full h-full"
                              />
                            </div>
                          )}
                          {isStatusFilter && !logoPath && (
                            <div className="w-4 h-4 flex items-center justify-center flex-shrink-0">
                              {getStatusIcon(option.value)}
                            </div>
                          )}
                          <Label className="cursor-pointer text-sm capitalize font-medium text-gray-900 dark:text-palette-cream">
                            {option.label}
                          </Label>
                        </div>
                          {isSelected && (
                            <Check className="h-4 w-4 text-palette-navy dark:text-palette-orange dark:text-orange-400" />
                          )}
                      </DropdownMenuItem>
                    )
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
              
              {/* Active filter chips */}
              {filter.selected.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {filter.selected.map((selectedValue) => {
                    const option = filter.options.find((o) => o.value === selectedValue)
                    const isPlatformFilter = filter.label === 'Platform'
                    const isStatusFilter = filter.label === 'Status'
                    const logoPath = isPlatformFilter && option ? (option.icon || getPlatformLogo(option.value)) : null
                    
                    // Get status icon for chips
                    const getStatusIconForChip = (status: string) => {
                      switch (status.toLowerCase()) {
                        case 'scheduled':
                          return <Clock className="h-3.5 w-3.5 text-blue-600" />
                        case 'draft':
                          return <FileText className="h-3.5 w-3.5 text-gray-600" />
                        case 'published':
                          return <CheckCircle2 className="h-3.5 w-3.5 text-green-600" />
                        case 'failed':
                          return <AlertCircle className="h-3.5 w-3.5 text-red-600" />
                        default:
                          return null
                      }
                    }
                    
                    return (
                      <span
                        key={selectedValue}
                        className={cn(
                          "inline-flex items-center rounded-md bg-gray-100 dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10",
                          "text-palette-navy dark:text-palette-cream",
                          (logoPath || (isStatusFilter && option)) ? "p-1.5" : "px-2 py-0.5 gap-1"
                        )}
                        title={option?.label}
                      >
                        {logoPath ? (
                          <div className="w-4 h-4 flex items-center justify-center flex-shrink-0">
                            <Image
                              src={logoPath}
                              alt={option?.label || ''}
                              width={16}
                              height={16}
                              className="object-contain w-full h-full"
                            />
                          </div>
                        ) : isStatusFilter && option ? (
                          <div className="w-3.5 h-3.5 flex items-center justify-center flex-shrink-0">
                            {getStatusIconForChip(option.value)}
                          </div>
                        ) : (
                          <>
                            <span className="text-xs font-medium text-palette-navy dark:text-palette-cream">
                              {option?.label}
                            </span>
                          </>
                        )}
                      </span>
                    )
                  })}
                </div>
              )}
            </div>
          ))}

          {/* Sort By */}
          {sortOptions && onSortChange && (
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-palette-navy dark:text-palette-cream flex items-center gap-1.5">
                <div className="w-1 h-4 bg-gradient-to-b from-palette-orange to-palette-orange/50 rounded-full" />
                {sortByLabel || 'Sort By'}
              </Label>
              <Select value={sortValue} onValueChange={onSortChange}>
                <SelectTrigger
                  className={cn(
                    "w-full justify-between h-10 px-4 py-2 border-gray-300 dark:border-palette-cream/10 bg-gray-100 dark:bg-palette-dark-lighter",
                    "hover:border-gray-400 dark:hover:border-palette-cream/20 hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/80",
                    "transition-all duration-200",
                    "focus:border-gray-400 dark:focus:border-palette-cream/20 focus:ring-2 focus:ring-gray-200 dark:focus:ring-palette-orange/20",
                    "text-palette-navy dark:text-palette-cream text-sm",
                    "shadow-sm",
                    "data-[placeholder]:text-gray-400 dark:data-[placeholder]:text-palette-cream/50",
                    "focus:outline-none"
                  )}
                >
                  <SelectValue className="truncate" />
                </SelectTrigger>
                <SelectContent className="bg-gray-100 dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 shadow-lg shadow-palette-navy/5 text-gray-900 dark:text-palette-cream">
                  {sortOptions.map((option) => (
                    <SelectItem
                      key={option.value}
                      value={option.value}
                      className="hover:bg-gray-50 dark:hover:bg-white/10 focus:bg-gray-50 dark:focus:bg-white/10 text-gray-900 dark:text-palette-cream"
                    >
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
    </>
  )

  const headerContent = !hideTitle ? (
      <div className="flex items-center justify-between">
        <div className="text-lg font-bold text-palette-navy dark:text-palette-cream flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-gradient-to-br from-palette-orange/20 to-palette-orange/10 border border-palette-orange/30">
            <Filter className="h-4 w-4 text-palette-navy dark:text-palette-orange" />
          </div>
          Filters & Search
        </div>
        {showClearButton && hasActiveFilters && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleClear}
            className="text-palette-navy/70 dark:text-palette-cream/70 hover:text-palette-navy dark:hover:text-palette-cream hover:bg-palette-orange/10 h-8 px-3"
          >
            <X className="h-3.5 w-3.5 mr-1.5" />
            Clear all
          </Button>
        )}
      </div>
    ) : showClearButton && hasActiveFilters ? (
      <div className="flex items-center justify-end">
        <Button
          variant="ghost"
          size="sm"
          onClick={handleClear}
          className="text-palette-navy/70 dark:text-palette-cream/70 hover:text-palette-navy dark:hover:text-palette-cream hover:bg-palette-orange/10 h-8 px-3"
        >
          <X className="h-3.5 w-3.5 mr-1.5" />
          Clear all
        </Button>
      </div>
  ) : null

  if (hideCardWrapper) {
    return (
      <div className={className}>
        {headerContent && (
          <div className="pb-4 px-6 pt-6">
            {headerContent}
          </div>
        )}
        <div className={cn("px-6 pb-4", headerContent ? "space-y-5" : "pt-0 space-y-5")}>
          {filtersContent}
        </div>
      </div>
    )
  }

  return (
    <Card className={cn(
      "border-transparent bg-transparent shadow-none",
      className
    )}>
      {headerContent && (
        <CardHeader className="pb-4 bg-transparent">
          {headerContent}
        </CardHeader>
      )}
      
      <CardContent className={cn("space-y-5", headerContent ? "pt-6" : "pt-0")}>
        {filtersContent}
      </CardContent>
    </Card>
  )
}

