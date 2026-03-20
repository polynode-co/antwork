'use client'

import React, { useCallback, useState } from 'react'
import Image from 'next/image'
import { getImageUrl } from '@/lib/image-utils'
import { Sparkles, Filter, Check, Clock, AlertCircle, Info, Loader2, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ReusableTable } from '@/components/ui/reusable-table'
import { AICreditUsageRecord } from '@/app/api/user/ai-credit-usage/route'
import { useTranslations, useLocale } from 'next-intl'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

interface AICreditsData {
  current: number
  limit: number
  overage?: number
  estimatedCharge?: number
}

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
  aiCredits?: AICreditsData
  billingCycleResetDate?: string | null
  // Pay-as-you-go props
  payAsYouGoEnabled?: boolean
  isTrialing?: boolean
  isTogglingPayAsYouGo?: boolean
  onPayAsYouGoChange?: (enabled: boolean) => void
  // End trial props
  isEndingTrial?: boolean
  onEndTrialEarly?: () => void
  // Footer slot (rendered inside the table card)
  footer?: React.ReactNode
}

const formatDate = (date: Date, locale: string) => {
  const localeMap: Record<string, string> = {
    'en': 'en-US',
    'es': 'es-ES',
  }
  return new Intl.DateTimeFormat(localeMap[locale] || locale, {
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
    'image-generation': 'Image Generation',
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
  aiCredits,
  billingCycleResetDate,
  payAsYouGoEnabled = false,
  isTrialing = false,
  isTogglingPayAsYouGo = false,
  onPayAsYouGoChange,
  isEndingTrial = false,
  onEndTrialEarly,
  footer,
}: AICreditUsageTableProps) {
  const t = useTranslations('usage.aiCreditHistory')
  const tCredits = useTranslations('usage.aiCredits')
  const tPayAsYouGo = useTranslations('usage.payAsYouGo')
  const tType = useTranslations('usage.aiCreditHistory.type')
  const locale = useLocale()
  const [failedLogos, setFailedLogos] = useState<Set<string>>(new Set())

  const handleLogoError = useCallback((logoUrl: string) => {
    setFailedLogos(prev => new Set(prev).add(logoUrl))
  }, [])

  const getUsagePercentage = (current: number, limit: number): number => {
    return Math.min((current / limit) * 100, 100)
  }

  const renderRow = (record: AICreditUsageRecord) => {
    const operationName = formatOperationName(record.operation)

    return (
      <div className="flex items-center gap-4 px-5">
        {/* Date & Time */}
        <div className="flex-shrink-0" style={{ width: '180px' }}>
          <span className="text-sm text-gray-900 dark:text-palette-cream">
            {formatDate(record.createdAt, locale)}
          </span>
        </div>

        {/* Workspace */}
        <div className="flex-shrink-0" style={{ width: '160px' }}>
          {record.workspaceName ? (
            <div className="flex items-center gap-2">
              {record.workspaceLogo && !failedLogos.has(record.workspaceLogo) ? (
                <Image
                  src={getImageUrl(record.workspaceLogo) || record.workspaceLogo}
                  alt={record.workspaceName}
                  width={20}
                  height={20}
                  className="rounded object-cover flex-shrink-0"
                  unoptimized
                  onError={() => handleLogoError(record.workspaceLogo!)}
                />
              ) : (
                <div className="w-5 h-5 rounded bg-gray-200 dark:bg-gray-700 flex items-center justify-center flex-shrink-0">
                  <span className="text-[10px] font-medium text-gray-500 dark:text-gray-400">
                    {record.workspaceName.charAt(0).toUpperCase()}
                  </span>
                </div>
              )}
              <span className="text-sm text-gray-900 dark:text-palette-cream truncate">
                {record.workspaceName}
              </span>
            </div>
          ) : (
            <span className="text-sm text-gray-400 dark:text-palette-cream/50">—</span>
          )}
        </div>

        {/* Operation */}
        <div className="flex-shrink-0" style={{ width: '180px' }}>
          <span className="text-sm text-gray-900 dark:text-palette-cream">
            {operationName}
          </span>
        </div>

        {/* Type (Included / Pay as you go) */}
        <div className="flex-shrink-0" style={{ width: '120px' }}>
          {record.isOverage ? (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400">
              {tType('payAsYouGo')}
            </span>
          ) : (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400">
              {tType('included')}
            </span>
          )}
        </div>

        {/* Credits */}
        <div className="flex-shrink-0" style={{ width: '100px' }}>
          <span className="text-sm font-semibold text-gray-900 dark:text-palette-cream">
            {record.creditsUsed} {record.creditsUsed === 1 ? t('credit') : t('credits')}
          </span>
        </div>

        {/* Tokens */}
        <div className="flex-shrink-0" style={{ width: '100px' }}>
          {record.tokenUsage?.totalTokens != null ? (
            <span className="text-sm text-gray-600 dark:text-palette-cream/70">
              {record.tokenUsage.totalTokens.toLocaleString()}
            </span>
          ) : (
            <span className="text-sm text-gray-400 dark:text-palette-cream/50">—</span>
          )}
        </div>
      </div>
    )
  }

  const rowClassName = (record: AICreditUsageRecord, index: number) => {
    return `group relative py-5 transition-all duration-200 bg-white dark:bg-palette-dark hover:bg-gray-50 dark:hover:bg-palette-dark border-l-4 border-transparent ${
      index === 0 ? 'rounded-t-lg' : ''
    } ${index === records.length - 1 ? 'rounded-b-lg' : ''}`
  }

  // AI Credits summary section
  const renderCreditsSummary = () => {
    if (!aiCredits) return null

    const available = Math.max(0, aiCredits.limit - aiCredits.current)
    const usagePercentage = getUsagePercentage(aiCredits.current, aiCredits.limit)
    const hasOverage = typeof aiCredits.overage === 'number' && aiCredits.overage > 0
    const isLow = usagePercentage >= 90
    const isWarning = usagePercentage >= 75 && usagePercentage < 90

    return (
      <div className="border-b border-gray-100 dark:border-palette-cream/5">
        <div className="px-6 py-5 bg-gradient-to-r from-slate-50 via-white to-slate-50 dark:from-palette-dark-lighter dark:via-palette-dark dark:to-palette-dark-lighter">
          <div className="flex flex-col lg:flex-row lg:items-center gap-6">
            {/* Credits Display */}
            <div>
              <p className="text-xs font-medium text-gray-500 dark:text-palette-cream/50 uppercase tracking-wider mb-0.5">
                {tCredits('available')}
              </p>
              <div className="flex items-baseline gap-1.5">
                <span className={cn(
                  "text-3xl font-bold tracking-tight",
                  isLow
                    ? "text-red-600 dark:text-red-400"
                    : "text-gray-900 dark:text-palette-cream"
                )}>
                  {available.toLocaleString()}
                </span>
                <span className="text-sm font-medium text-gray-400 dark:text-palette-cream/40">
                  / {aiCredits.limit.toLocaleString()}
                </span>
              </div>
              {billingCycleResetDate && (
                <p className="text-xs text-gray-400 dark:text-palette-cream/40 mt-1 flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {tCredits('resetsOn', {
                    date: new Date(billingCycleResetDate).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric'
                    })
                  })}
                </p>
              )}
            </div>

            {/* Progress Section */}
            <div className="flex-1 min-w-0 lg:max-w-xl">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-gray-500 dark:text-palette-cream/50">
                  {tCredits('used', { count: aiCredits.current.toLocaleString() })}
                </span>
                <span className={cn(
                  "text-xs font-semibold px-2 py-0.5 rounded-full",
                  isLow
                    ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                    : isWarning
                      ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                      : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
                )}>
                  {Math.round(usagePercentage)}% {tCredits('used', { count: '' }).split(':')[0].trim()}
                </span>
              </div>
              <div className="relative">
                <div className="h-3 bg-gray-100 dark:bg-palette-dark rounded-full overflow-hidden">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all duration-700 ease-out",
                      isLow
                        ? "bg-gradient-to-r from-red-400 to-red-500"
                        : isWarning
                          ? "bg-gradient-to-r from-amber-400 to-orange-500"
                          : "bg-gradient-to-r from-emerald-400 to-teal-500"
                    )}
                    style={{ width: `${usagePercentage}%` }}
                  />
                </div>
              </div>
              {hasOverage && (
                <div className="mt-2 flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-900/20 px-2 py-1 rounded-md">
                    <AlertCircle className="w-3 h-3" />
                    {tCredits('overage', { count: aiCredits.overage!.toLocaleString() })}
                  </span>
                  {typeof aiCredits.estimatedCharge === 'number' && aiCredits.estimatedCharge > 0 && (
                    <span className="text-xs text-gray-500 dark:text-palette-cream/50">
                      {tCredits('estimatedCharge', { amount: aiCredits.estimatedCharge.toFixed(2) })}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Pay as you go toggle */}
            {onPayAsYouGoChange && (
              <div className="flex items-center gap-4 lg:pl-6 lg:border-l border-gray-200 dark:border-palette-cream/10">
                <div className="flex items-center gap-3">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-gray-700 dark:text-palette-cream">
                        {tPayAsYouGo('title')}
                      </span>
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/40 cursor-help" />
                          </TooltipTrigger>
                          <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark border border-gray-200 dark:border-palette-cream/10 shadow-xl">
                            <p className="text-sm text-gray-600 dark:text-palette-cream/80">
                              {isTrialing ? tPayAsYouGo('trialTooltip') : tPayAsYouGo('tooltip')}
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {isTogglingPayAsYouGo && (
                      <Loader2 className="h-4 w-4 animate-spin text-palette-orange" />
                    )}
                    <Switch
                      checked={payAsYouGoEnabled}
                      onCheckedChange={onPayAsYouGoChange}
                      disabled={isTrialing || isTogglingPayAsYouGo}
                      className="data-[state=checked]:bg-gradient-to-r data-[state=checked]:from-palette-orange data-[state=checked]:to-orange-500"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Warning Messages */}
        {aiCredits.current >= aiCredits.limit && (
          <div className="px-6 py-3 bg-gradient-to-r from-red-50 via-red-50/80 to-red-50 dark:from-red-950/30 dark:via-red-900/20 dark:to-red-950/30 border-t border-red-100 dark:border-red-900/30">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-red-100 dark:bg-red-900/40 flex items-center justify-center flex-shrink-0">
                  <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400" />
                </div>
                <p className="text-sm text-red-700 dark:text-red-300">
                  {isTrialing ? (
                    tCredits('allUsedTrial')
                  ) : hasOverage ? (
                    typeof aiCredits.estimatedCharge === 'number' && aiCredits.estimatedCharge > 0
                      ? tCredits('exceededWithCharge', { amount: aiCredits.estimatedCharge.toFixed(2) })
                      : tCredits('exceeded')
                  ) : (
                    tCredits('allUsed')
                  )}
                </p>
              </div>
              {isTrialing && onEndTrialEarly && (
                <Button
                  onClick={onEndTrialEarly}
                  disabled={isEndingTrial}
                  className="bg-gray-900 hover:bg-gray-800 dark:bg-orange-500  text-white flex-shrink-0"
                  size="sm"
                >
                  {isEndingTrial ? (
                    <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                  ) : (
                    <Zap className="w-4 h-4 mr-1.5" />
                  )}
                  {tCredits('activateSubscription')}
                </Button>
              )}
            </div>
          </div>
        )}
        {aiCredits.current >= aiCredits.limit * 0.9 && aiCredits.current < aiCredits.limit && (
          <div className="px-6 py-3 bg-gradient-to-r from-amber-50 via-amber-50/80 to-amber-50 dark:from-amber-950/30 dark:via-amber-900/20 dark:to-amber-950/30 border-t border-amber-100 dark:border-amber-900/30">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-amber-100 dark:bg-amber-900/40 flex items-center justify-center flex-shrink-0">
                  <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                </div>
                <p className="text-sm text-amber-700 dark:text-amber-300">
                  {tCredits('runningLow')}
                </p>
              </div>
              {isTrialing && onEndTrialEarly && (
                <Button
                  onClick={onEndTrialEarly}
                  disabled={isEndingTrial}
                  className="bg-gray-900 hover:bg-gray-800 dark:bg-orange-500  text-white flex-shrink-0"
                  size="sm"
                >
                  {isEndingTrial ? (
                    <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                  ) : (
                    <Zap className="w-4 h-4 mr-1.5" />
                  )}
                  {tCredits('activateSubscription')}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    )
  }

  // Custom headers with filter dropdowns
  const renderHeaders = () => {
    return (
      <div className="border-b border-palette-cream/10 dark:border-palette-cream/10 bg-white dark:bg-palette-dark">
        {renderCreditsSummary()}
        <div className="px-5 py-3 flex items-center gap-4">
          {/* Date & Time */}
          <div className="flex-shrink-0" style={{ width: '180px' }}>
            <span className="font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider">
              {t('headers.dateTime')}
            </span>
          </div>

          {/* Workspace */}
          <div className="flex-shrink-0 flex items-center gap-2" style={{ width: '160px' }}>
            <span className="font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider">
              {t('headers.workspace')}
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
                      "bg-white dark:bg-palette-dark border-gray-200 dark:border-palette-cream/10 min-w-[200px]",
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
                      <span className="text-sm font-medium">{t('filters.allWorkspaces')}</span>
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
          <div className="flex-shrink-0 flex items-center gap-2" style={{ width: '180px' }}>
            <span className="font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider">
              {t('headers.operation')}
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
                      "bg-white dark:bg-palette-dark border-gray-200 dark:border-palette-cream/10 min-w-[200px]",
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
                      <span className="text-sm font-medium">{t('filters.allOperations')}</span>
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

          {/* Type */}
          <div className="flex-shrink-0" style={{ width: '120px' }}>
            <span className="font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider">
              {tType('header')}
            </span>
          </div>

          {/* Credits */}
          <div className="flex-shrink-0" style={{ width: '100px' }}>
            <span className="font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider">
              {t('headers.credits')}
            </span>
          </div>

          {/* Tokens */}
          <div className="flex-shrink-0" style={{ width: '100px' }}>
            <span className="font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider">
              {t('headers.tokens')}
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
      footer={footer}
    />
  )
}
