"use client"

import React from 'react'
import { Badge } from '@/components/ui/badge'
import { X } from 'lucide-react'

interface MultiSelectChipsProps {
  options: string[]
  selected: string[]
  onChange: (selected: string[]) => void
  colorClass?: string
  bypassLimitOptions?: string[] // Options that can bypass the selection limit
}

export function MultiSelectChips({ options, selected, onChange, colorClass = 'bg-palette-navy', bypassLimitOptions = [] }: MultiSelectChipsProps) {
  const MAX_SELECTIONS = 5
  
  const toggleOption = (option: string) => {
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
    <div className="flex flex-wrap gap-2.5">
      {allItems.map((item) => {
        const isSelected = selected.includes(item)
        return (
          <Badge
            key={item}
            variant="outline"
            className={`cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 border ${
              isSelected 
                ? `${colorClass} text-white hover:brightness-110 border-transparent shadow-sm` 
                : 'bg-white border-gray-300 text-palette-navy hover:border-gray-400 hover:bg-gray-50/80 hover:shadow-sm'
            } px-3 py-1.5 text-sm font-medium`}
            onClick={() => toggleOption(item)}
          >
            {item}
            {isSelected && <X className="ml-1.5 h-3.5 w-3.5 inline-flex items-center" />}
          </Badge>
        )
      })}
    </div>
  )
}










