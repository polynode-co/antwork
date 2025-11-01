'use client'

import React from 'react'
import { Search, Filter, X, Check } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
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
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'

export interface FilterOption {
  value: string
  label: string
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
    options: FilterOption[]
    selected: string[]
    onSelectionChange: (selected: string[]) => void
  }>
  
  // Sort
  sortOptions?: SortOption[]
  sortValue?: string
  onSortChange?: (value: string) => void
  
  // Actions
  onClearFilters?: () => void
  showClearButton?: boolean
  className?: string
}

export function FiltersSearch({
  searchPlaceholder = 'Search...',
  searchValue,
  onSearchChange,
  statusFilter,
  platformFilter,
  campaignFilter,
  customFilters = [],
  sortOptions,
  sortValue,
  onSortChange,
  onClearFilters,
  showClearButton = true,
  className,
}: FiltersSearchProps) {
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
    options: FilterOption[]
    selected: string[]
    onSelectionChange: (selected: string[]) => void
  }>

  return (
    <Card className={cn(
      "border-gray-300 bg-white shadow-sm",
      "hover:shadow-md transition-shadow duration-200",
      className
    )}>
      <CardHeader className="pb-4 bg-gradient-to-r from-palette-cream/30 via-white to-palette-cream/20 border-b border-palette-navy/10">
        <div className="flex items-center justify-between">
          <CardTitle className="text-lg font-bold text-palette-navy flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-gradient-to-br from-palette-gold/20 to-palette-gold/10 border border-palette-gold/30">
              <Filter className="h-4 w-4 text-palette-navy" />
            </div>
            Filters & Search
          </CardTitle>
          {showClearButton && hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleClear}
              className="text-palette-navy/70 hover:text-palette-navy hover:bg-palette-gold/10 h-8 px-3"
            >
              <X className="h-3.5 w-3.5 mr-1.5" />
              Clear all
            </Button>
          )}
        </div>
      </CardHeader>
      
      <CardContent className="pt-6 space-y-5">
        {/* Search Bar */}
        <div className="relative group">
          <div className="absolute inset-0 bg-gradient-to-r from-palette-gold/5 via-transparent to-palette-gold/5 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity duration-200" />
          <div className="relative">
            <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 h-4 w-4 text-palette-navy/50 group-hover:text-palette-navy transition-colors" />
            <Input
              placeholder={searchPlaceholder}
              value={searchValue}
              onChange={(e) => onSearchChange(e.target.value)}
              className={cn(
                "pl-11 pr-4 h-11 border-gray-300 bg-white",
                "focus:border-palette-gold focus:ring-2 focus:ring-palette-gold/20",
                "transition-all duration-200",
                "placeholder:text-gray-400",
                searchValue && "border-palette-gold/50 bg-palette-cream/20"
              )}
            />
          </div>
        </div>

        {/* Filter Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {allFilters.map((filter, index) => (
            <div key={index} className="space-y-2">
              <Label className="text-sm font-semibold text-palette-navy flex items-center gap-1.5">
                <div className="w-1 h-4 bg-gradient-to-b from-palette-gold to-palette-gold/50 rounded-full" />
                {filter.label}
              </Label>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn(
                      "w-full justify-between h-10 border-gray-300 bg-white",
                      "hover:border-palette-gold/50 hover:bg-palette-cream/20",
                      "transition-all duration-200",
                      filter.selected.length > 0 && "border-palette-gold/50 bg-palette-gold/5"
                    )}
                  >
                    <span className="truncate text-sm">
                      {filter.selected.length === 0
                        ? `All ${filter.label}`
                        : `${filter.selected.length} selected`}
                    </span>
                    <svg
                      className="ml-2 h-4 w-4 shrink-0 opacity-50"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className={cn(
                    "bg-white border-gray-300 min-w-[200px]",
                    "shadow-lg shadow-palette-navy/5"
                  )}
                >
                  {filter.options.map((option) => {
                    const isSelected = filter.selected.includes(option.value)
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
                          "hover:bg-palette-cream/50 transition-colors",
                          isSelected && "bg-palette-gold/10"
                        )}
                      >
                        <Label className="cursor-pointer text-sm capitalize font-medium">
                          {option.label}
                        </Label>
                        {isSelected && (
                          <Check className="h-4 w-4 text-palette-navy" />
                        )}
                      </DropdownMenuItem>
                    )
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
              
              {/* Active filter chips */}
              {filter.selected.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {filter.selected.slice(0, 2).map((selectedValue) => {
                    const option = filter.options.find((o) => o.value === selectedValue)
                    return (
                      <span
                        key={selectedValue}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-md bg-gradient-to-r from-palette-gold/20 to-palette-gold/10 text-palette-navy border border-palette-gold/30"
                      >
                        {option?.label}
                      </span>
                    )
                  })}
                  {filter.selected.length > 2 && (
                    <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-md bg-palette-navy/10 text-palette-navy/70 border border-palette-navy/20">
                      +{filter.selected.length - 2}
                    </span>
                  )}
                </div>
              )}
            </div>
          ))}

          {/* Sort By */}
          {sortOptions && onSortChange && (
            <div className="space-y-2">
              <Label className="text-sm font-semibold text-palette-navy flex items-center gap-1.5">
                <div className="w-1 h-4 bg-gradient-to-b from-palette-gold to-palette-gold/50 rounded-full" />
                Sort By
              </Label>
              <Select value={sortValue} onValueChange={onSortChange}>
                <SelectTrigger
                  className={cn(
                    "h-10 border-gray-300 bg-white",
                    "hover:border-palette-gold/50 hover:bg-palette-cream/20",
                    "transition-all duration-200",
                    "focus:border-palette-gold focus:ring-2 focus:ring-palette-gold/20"
                  )}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-white border-gray-300 shadow-lg shadow-palette-navy/5">
                  {sortOptions.map((option) => (
                    <SelectItem
                      key={option.value}
                      value={option.value}
                      className="hover:bg-palette-cream/50 focus:bg-palette-cream/50"
                    >
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

