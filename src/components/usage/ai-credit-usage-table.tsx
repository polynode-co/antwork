'use client'

import React from 'react'
import { Sparkles, Filter, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ReusableTable } from '@/components/ui/reusable-table'
import { AICreditUsageRecord } from '@/app/api/user/ai-credit-usage/route'
import { useTranslations } from 'next-intl'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

interface AICreditUsageTableProps {
  records: AICreditUsageRecord[]
  isLoading?: boolean
  title?: string
  description?: string
  workspaceFilter?: string[]
  operationFilter?: string[]
  onWorkspaceFilterChange?: (selected: string[]) => void
  onOperationFilterChange?: (selected: string[]) => void
  availableWorkspaces?: string[]
  availableOperations?: string[]
}

const formatDate = (date: Date) => {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

const formatOperationName = (operation?: string): string => {
  if (!operation) return 'Unknown Operation'
  
  // Map operation names to user-friendly labels
  const operationMap: Record<string, string> = {
    'generate-text': 'Generate Text',
    'generate-image': 'Generate Image',
    'generate-post': 'Generate Post',
    'intelligent-map-website': 'Intelligent Map Website',
    'brand-setup-initialize': 'Brand Setup',
    'campaign-plan': 'Campaign Plan',
    'chat-base': 'AI Chat',
    'chat-brand-search': 'Brand Search Chat',
    'chat-web-search': 'Web Search Chat',
  }
  
  return operationMap[operation] || operation
    .replace(/-/g, ' ')
    .replace(/\b\w/g, l => l.toUpperCase())
}

export function AICreditUsageTable({
  records,
  isLoading = false,
  title,
  description,
  workspaceFilter = [],
  operationFilter = [],
  onWorkspaceFilterChange,
  onOperationFilterChange,
  availableWorkspaces = [],
  availableOperations = [],
}: AICreditUsageTableProps) {
  const t = useTranslations('usage.aiCreditHistory')
  const renderRow = (record: AICreditUsageRecord) => {
    const operationName = formatOperationName(record.operation)

    return (
      <div className="flex items-center gap-4 px-5">
        {/* Date & Time */}
        <div className="flex-shrink-0" style={{ width: '200px' }}>
          <span className="text-sm text-palette-cream dark:text-palette-cream">
            {formatDate(record.createdAt)}
          </span>
        </div>

        {/* Workspace */}
        <div className="flex-shrink-0" style={{ width: '200px' }}>
          {record.workspaceName ? (
            <span className="text-sm text-palette-cream dark:text-palette-cream">
              {record.workspaceName}
            </span>
          ) : (
            <span className="text-sm text-palette-cream/50 dark:text-palette-cream/50">—</span>
          )}
        </div>

        {/* Operation */}
        <div className="flex-shrink-0" style={{ width: '200px' }}>
          <span className="text-sm text-palette-cream dark:text-palette-cream">
            {operationName}
          </span>
        </div>

        {/* Credits */}
        <div className="flex-shrink-0" style={{ width: '120px' }}>
          <span className="text-sm font-semibold text-palette-cream dark:text-palette-cream">
            {record.creditsUsed} {record.creditsUsed === 1 ? 'credit' : 'credits'}
          </span>
        </div>

        {/* Tokens */}
        <div className="flex-shrink-0" style={{ width: '120px' }}>
          {record.tokenUsage ? (
            <span className="text-sm text-palette-cream/70 dark:text-palette-cream/70">
              {record.tokenUsage.totalTokens.toLocaleString()}
            </span>
          ) : (
            <span className="text-sm text-palette-cream/50 dark:text-palette-cream/50">—</span>
          )}
        </div>
      </div>
    )
  }

  const rowClassName = (record: AICreditUsageRecord, index: number) => {
    return `group relative py-5 transition-all duration-200 hover:bg-gray-50 dark:hover:bg-palette-dark border-l-4 border-transparent ${
      index === 0 ? 'rounded-t-lg' : ''
    } ${index === records.length - 1 ? 'rounded-b-lg' : ''}`
  }

  // Custom headers with filter dropdowns
  const renderHeaders = () => {
    return (
      <div className="border-b border-palette-cream/10 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
        <div className="px-5 py-3 flex items-center gap-4">
          {/* Date & Time */}
          <div className="flex-shrink-0" style={{ width: '200px' }}>
            <span className="font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider">
              Date & Time
            </span>
          </div>

          {/* Workspace */}
          <div className="flex-shrink-0 flex items-center gap-2" style={{ width: '200px' }}>
            <span className="font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider">
              Workspace
            </span>
            {onWorkspaceFilterChange && availableWorkspaces.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 p-0 hover:bg-gray-100 dark:hover:bg-palette-dark-lighter/50"
                  >
                    <Filter className={cn("h-3.5 w-3.5 text-palette-dark/70 dark:text-palette-cream/70", workspaceFilter.length > 0 && "text-palette-orange")} />
                  </Button>
                </DropdownMenuTrigger>
                  <DropdownMenuContent 
                    align="end" 
                    className={cn(
                      "bg-white dark:bg-palette-dark-lighter border-gray-200 dark:border-palette-cream/10 min-w-[200px]",
                      "shadow-lg shadow-palette-navy/5"
                    )}
                  >
                    <DropdownMenuItem
                      onClick={(e) => {
                        e.preventDefault()
                        onWorkspaceFilterChange([])
                      }}
                      className={cn(
                        "cursor-pointer flex items-center justify-between px-3 py-2",
                        "hover:bg-gray-100 dark:hover:bg-palette-dark-lighter/50 transition-colors text-palette-dark dark:text-palette-cream",
                        workspaceFilter.length === 0 && "bg-palette-orange/10"
                      )}
                    >
                      <span className="text-sm font-medium">All Workspaces</span>
                      {workspaceFilter.length === 0 && (
                        <Check className="h-4 w-4 text-palette-orange" />
                      )}
                    </DropdownMenuItem>
                    {availableWorkspaces.map((workspace) => {
                      const isSelected = workspaceFilter.includes(workspace)
                      return (
                        <DropdownMenuItem
                          key={workspace}
                          onClick={(e) => {
                            e.preventDefault()
                            if (isSelected) {
                              onWorkspaceFilterChange(workspaceFilter.filter(w => w !== workspace))
                            } else {
                              onWorkspaceFilterChange([...workspaceFilter, workspace])
                            }
                          }}
                          className={cn(
                            "cursor-pointer flex items-center justify-between px-3 py-2",
                            "hover:bg-gray-100 dark:hover:bg-palette-dark-lighter/50 transition-colors text-palette-dark dark:text-palette-cream",
                            isSelected && "bg-palette-orange/10"
                          )}
                        >
                          <span className="text-sm font-medium truncate">{workspace}</span>
                          {isSelected && (
                            <Check className="h-4 w-4 text-palette-orange" />
                          )}
                        </DropdownMenuItem>
                      )
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
          </div>

          {/* Operation */}
          <div className="flex-shrink-0 flex items-center gap-2" style={{ width: '200px' }}>
            <span className="font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider">
              Operation
            </span>
            {onOperationFilterChange && availableOperations.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 p-0 hover:bg-gray-100 dark:hover:bg-palette-dark-lighter/50"
                  >
                    <Filter className={cn("h-3.5 w-3.5 text-palette-dark/70 dark:text-palette-cream/70", operationFilter.length > 0 && "text-palette-orange")} />
                  </Button>
                </DropdownMenuTrigger>
                  <DropdownMenuContent 
                    align="end" 
                    className={cn(
                      "bg-white dark:bg-palette-dark-lighter border-gray-200 dark:border-palette-cream/10 min-w-[200px]",
                      "shadow-lg shadow-palette-navy/5"
                    )}
                  >
                    <DropdownMenuItem
                      onClick={(e) => {
                        e.preventDefault()
                        onOperationFilterChange([])
                      }}
                      className={cn(
                        "cursor-pointer flex items-center justify-between px-3 py-2",
                        "hover:bg-gray-100 dark:hover:bg-palette-dark-lighter/50 transition-colors text-palette-dark dark:text-palette-cream",
                        operationFilter.length === 0 && "bg-palette-orange/10"
                      )}
                    >
                      <span className="text-sm font-medium">All Operations</span>
                      {operationFilter.length === 0 && (
                        <Check className="h-4 w-4 text-palette-orange" />
                      )}
                    </DropdownMenuItem>
                    {availableOperations.map((operation) => {
                      const isSelected = operationFilter.includes(operation)
                      const operationName = formatOperationName(operation)
                      return (
                        <DropdownMenuItem
                          key={operation}
                          onClick={(e) => {
                            e.preventDefault()
                            if (isSelected) {
                              onOperationFilterChange(operationFilter.filter(o => o !== operation))
                            } else {
                              onOperationFilterChange([...operationFilter, operation])
                            }
                          }}
                          className={cn(
                            "cursor-pointer flex items-center justify-between px-3 py-2",
                            "hover:bg-gray-100 dark:hover:bg-palette-dark-lighter/50 transition-colors text-palette-dark dark:text-palette-cream",
                            isSelected && "bg-palette-orange/10"
                          )}
                        >
                          <span className="text-sm font-medium truncate">{operationName}</span>
                          {isSelected && (
                            <Check className="h-4 w-4 text-palette-orange" />
                          )}
                        </DropdownMenuItem>
                      )
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
          </div>

          {/* Credits */}
          <div className="flex-shrink-0" style={{ width: '120px' }}>
            <span className="font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider">
              Credits
            </span>
          </div>

          {/* Tokens */}
          <div className="flex-shrink-0" style={{ width: '120px' }}>
            <span className="font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider">
              Tokens
            </span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <ReusableTable<AICreditUsageRecord>
      data={records}
      columns={[]}
      title={title}
      description={description}
      isLoading={isLoading}
      renderRow={renderRow}
      rowClassName={rowClassName}
      emptyState={{
        icon: <Sparkles className="w-12 h-12 mx-auto mb-4 opacity-50" />,
        message: t('noRecords') || 'No AI credit usage recorded yet',
      }}
      customHeaders={renderHeaders()}
    />
  )
}
