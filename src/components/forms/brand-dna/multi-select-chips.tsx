"use client"

import React from 'react'
import { Badge } from '@/components/ui/badge'
import { X } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

interface MultiSelectChipsProps {
  options: string[]
  selected: string[]
  onChange: (selected: string[]) => void
  colorClass?: string
  bypassLimitOptions?: string[] // Options that can bypass the selection limit
  disabledOptions?: string[] // Options that are disabled
}

export function MultiSelectChips({ options, selected, onChange, colorClass = 'bg-palette-navy', bypassLimitOptions = [], disabledOptions = [] }: MultiSelectChipsProps) {
  const MAX_SELECTIONS = 5
  
  const toggleOption = (option: string) => {
    if (disabledOptions.includes(option)) return
    
    if (selected.includes(option)) {
      onChange(selected.filter(item => item !== option))
    } else {
      // Allow adding if under the limit OR if this option bypasses the limit
      const canBypassLimit = bypassLimitOptions.includes(option)
      if (selected.length < MAX_SELECTIONS || canBypassLimit) {
        onChange([...selected, option])
      }
    }
  }

  // Combine options with custom selected items that aren't in options
  const allItems = Array.from(new Set([...options, ...selected]))

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex flex-wrap gap-2.5">
        {allItems.map((item) => {
          const isSelected = selected.includes(item)
          const isDisabled = disabledOptions.includes(item)
          return (
            <Tooltip key={item}>
              <TooltipTrigger asChild>
                <Badge
                  variant="outline"
                  className={`transition-all duration-200 border ${
                    isDisabled
                      ? 'bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed opacity-60'
                      : isSelected 
                        ? `${colorClass} text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer hover:scale-105 active:scale-95` 
                        : 'bg-white border-gray-300 text-palette-navy hover:border-gray-400 hover:bg-gray-50/80 hover:shadow-sm cursor-pointer hover:scale-105 active:scale-95'
                  } px-3 py-1.5 text-sm font-medium`}
                  onClick={() => toggleOption(item)}
                >
                  {item}
                  {isSelected && !isDisabled && <X className="ml-1.5 h-3.5 w-3.5 inline-flex items-center" />}
                </Badge>
              </TooltipTrigger>
              {isDisabled && (
                <TooltipContent className="bg-gray-800 text-white" side="top">
                  <p>Coming soon</p>
                </TooltipContent>
              )}
            </Tooltip>
          )
        })}
      </div>
    </TooltipProvider>
  )
}










