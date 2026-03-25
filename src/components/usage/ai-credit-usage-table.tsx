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
      <div className="flex items-center px-5">
        {/* Date & Time */}
        <div className="flex-shrink-0" style={{ width: '180px' }}>
          <span className="font-jetbrains text-[11px] text-[#9CA3AF]">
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
                  width={18}
                  height={18}
                  className="rounded flex-shrink-0 object-cover"
                  unoptimized
                  onError={() => handleLogoError(record.workspaceLogo!)}
                />
              ) : (
                <div className="w-[18px] h-[18px] rounded bg-[#1a1a1a] border border-[#2a2a2a] flex items-center justify-center flex-shrink-0">
                  <span className="font-jetbrains text-[9px] font-semibold text-[#666666]">
                    {record.workspaceName.charAt(0).toUpperCase()}
                  </span>
                </div>
              )}
              <span className="font-jetbrains text-[11px] text-[#FAFAFA] truncate">
                {record.workspaceName}
              </span>
            </div>
          ) : (
            <span className="font-jetbrains text-[11px] text-[#4B5563]">—</span>
          )}
        </div>

        {/* Operation */}
        <div className="flex-shrink-0" style={{ width: '180px' }}>
          <span className="font-jetbrains text-[11px] text-[#9CA3AF]">
            {operationName}
          </span>
        </div>

        {/* Type (Included / Pay as you go) */}
        <div className="flex-shrink-0" style={{ width: '120px' }}>
          {record.isOverage ? (
            <span className="inline-flex items-center px-2 py-0.5 font-jetbrains text-[9px] font-semibold bg-[#FF6D1F22] text-[#FF6D1F]">
              {tType('payAsYouGo')}
            </span>
          ) : (
            <span className="inline-flex items-center px-2 py-0.5 font-jetbrains text-[9px] font-semibold bg-[#22C55E22] text-[#22C55E]">
              {tType('included')}
            </span>
          )}
        </div>

        {/* Credits */}
        <div className="flex-shrink-0" style={{ width: '100px' }}>
          <span className="font-jetbrains text-[11px] font-semibold text-[#FAFAFA]">
            {record.creditsUsed}
          </span>
        </div>

        {/* Tokens */}
        <div className="flex-shrink-0" style={{ width: '100px' }}>
          {record.tokenUsage?.totalTokens != null ? (
            <span className="font-jetbrains text-[11px] text-[#6B7280]">
              {record.tokenUsage.totalTokens.toLocaleString()}
            </span>
          ) : (
            <span className="font-jetbrains text-[11px] text-[#4B5563]">—</span>
          )}
        </div>
      </div>
    )
  }

  const rowClassName = (_record: AICreditUsageRecord, index: number) => {
    return `group relative py-3 transition-colors bg-[#0F0F0F] hover:bg-[#141414] ${
      index !== records.length - 1 ? 'border-b border-[#1a1a1a]' : ''
    }`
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
      <div className="border-b border-[#1a1a1a]">
        <div className="px-5 py-4 bg-[#0F0F0F]">
          <div className="flex flex-col lg:flex-row lg:items-center gap-6">
            {/* Credits Display */}
            <div>
              <p className="font-jetbrains text-[9px] font-semibold text-[#4B5563] uppercase tracking-[1.2px] mb-0.5">
                {tCredits('available')}
              </p>
              <div className="flex items-baseline gap-1.5">
                <span className={cn(
                  "font-jetbrains text-[28px] font-bold tracking-tight",
                  isLow ? "text-red-400" : "text-[#FAFAFA]"
                )}>
                  {available.toLocaleString()}
                </span>
                <span className="font-jetbrains text-[13px] font-medium text-[#4B5563]">
                  / {aiCredits.limit.toLocaleString()}
                </span>
              </div>
              {billingCycleResetDate && (
                <p className="font-jetbrains text-[9px] text-[#4B5563] mt-1 flex items-center gap-1">
                  <Clock className="w-2.5 h-2.5" />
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
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-jetbrains text-[9px] font-medium text-[#4B5563]">
                  {tCredits('used', { count: aiCredits.current.toLocaleString() })}
                </span>
                <span className={cn(
                  "font-jetbrains text-[9px] font-semibold px-2 py-0.5 rounded-full",
                  isLow
                    ? "bg-red-900/30 text-red-400"
                    : isWarning
                      ? "bg-amber-900/30 text-amber-400"
                      : "bg-[#22C55E22] text-[#22C55E]"
                )}>
                  {Math.round(usagePercentage)}%
                </span>
              </div>
              <div className="h-1.5 bg-[#1a1a1a] rounded-full overflow-hidden">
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
              {hasOverage && (
                <div className="mt-1.5 flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 font-jetbrains text-[9px] font-semibold text-orange-400 bg-orange-900/20 px-2 py-0.5 rounded">
                    <AlertCircle className="w-2.5 h-2.5" />
                    {tCredits('overage', { count: aiCredits.overage!.toLocaleString() })}
                  </span>
                  {typeof aiCredits.estimatedCharge === 'number' && aiCredits.estimatedCharge > 0 && (
                    <span className="font-jetbrains text-[9px] text-[#4B5563]">
                      {tCredits('estimatedCharge', { amount: aiCredits.estimatedCharge.toFixed(2) })}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Pay as you go toggle */}
            {onPayAsYouGoChange && (
              <div className="flex items-center gap-3 lg:pl-6 lg:border-l border-[#1a1a1a]">
                <div className="flex items-center gap-3">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-jetbrains text-[11px] font-semibold text-[#FAFAFA]">
                        {tPayAsYouGo('title')}
                      </span>
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Info className="h-3 w-3 text-[#4B5563] cursor-help" />
                          </TooltipTrigger>
                          <TooltipContent side="top" className="max-w-xs bg-[#0F0F0F] border border-[#2a2a2a] shadow-xl">
                            <p className="font-jetbrains text-xs text-[#9CA3AF]">
                              {isTrialing ? tPayAsYouGo('trialTooltip') : tPayAsYouGo('tooltip')}
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {isTogglingPayAsYouGo && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-palette-orange" />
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
          <div className="px-5 py-2.5 bg-red-950/30 border-t border-red-900/30">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />
                <p className="font-jetbrains text-xs text-red-300">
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
                  className="bg-orange-500 hover:bg-orange-600 text-white flex-shrink-0 font-jetbrains text-xs"
                  size="sm"
                >
                  {isEndingTrial ? (
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <Zap className="w-3.5 h-3.5 mr-1.5" />
                  )}
                  {tCredits('activateSubscription')}
                </Button>
              )}
            </div>
          </div>
        )}
        {aiCredits.current >= aiCredits.limit * 0.9 && aiCredits.current < aiCredits.limit && (
          <div className="px-5 py-2.5 bg-amber-950/30 border-t border-amber-900/30">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                <p className="font-jetbrains text-xs text-amber-300">
                  {tCredits('runningLow')}
                </p>
              </div>
              {isTrialing && onEndTrialEarly && (
                <Button
                  onClick={onEndTrialEarly}
                  disabled={isEndingTrial}
                  className="bg-orange-500 hover:bg-orange-600 text-white flex-shrink-0 font-jetbrains text-xs"
                  size="sm"
                >
                  {isEndingTrial ? (
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <Zap className="w-3.5 h-3.5 mr-1.5" />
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
    const dropdownClasses = "bg-[#0F0F0F] border-[#2a2a2a] min-w-[200px] shadow-lg"
    const dropdownItemClasses = "cursor-pointer flex items-center justify-between px-3 py-2 hover:bg-[#1a1a1a] transition-colors text-[#FAFAFA] font-jetbrains text-xs"

    return (
      <div className="bg-[#0F0F0F]">
        {/* Title row */}
        {(title || billingCycleResetDate) && (
          <div className="flex items-center justify-between px-5 py-4 border-b border-[#1a1a1a]">
            <div>
              {title && (
                <h3 className="font-jetbrains text-sm font-bold text-[#FAFAFA]">
                  {'// '}{title.toLowerCase()}
                </h3>
              )}
              {description && (
                <p className="font-jetbrains text-[10px] text-[#4B5563] mt-0.5">{description.toLowerCase()}</p>
              )}
            </div>
            {billingCycleResetDate && (
              <div className="flex items-center gap-1.5 px-3 py-1.5 border border-[#2a2a2a] bg-[#0A0A0A]">
                <Clock className="w-3 h-3 text-[#4B5563]" />
                <span className="font-jetbrains text-[10px] text-[#4B5563]">
                  {tCredits('resetsOn', {
                    date: new Date(billingCycleResetDate).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric'
                    })
                  })}
                </span>
              </div>
            )}
          </div>
        )}
        {renderCreditsSummary()}
        <div className="px-5 py-2.5 flex items-center border-b border-[#1a1a1a] bg-[#0A0A0A]">
          {/* Date & Time */}
          <div className="flex-shrink-0" style={{ width: '180px' }}>
            <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] uppercase tracking-[1px]">
              {t('headers.dateTime')}
            </span>
          </div>

          {/* Workspace */}
          <div className="flex-shrink-0 flex items-center gap-1.5" style={{ width: '160px' }}>
            <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] uppercase tracking-[1px]">
              {t('headers.workspace')}
            </span>
            {onWorkspaceFilterChange && availableWorkspaces.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-5 w-5 p-0 hover:bg-[#1a1a1a]"
                  >
                    <Filter className={cn("h-2.5 w-2.5 text-[#4B5563]", workspaceFilter.length > 0 && "text-palette-orange")} />
                  </Button>
                </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className={dropdownClasses}>
                    <DropdownMenuItem
                      onClick={(e) => { e.preventDefault(); onWorkspaceFilterChange([]) }}
                      className={cn(dropdownItemClasses, workspaceFilter.length === 0 && "bg-palette-orange/10")}
                    >
                      <span>{t('filters.allWorkspaces')}</span>
                      {workspaceFilter.length === 0 && <Check className="h-3 w-3 text-palette-orange" />}
                    </DropdownMenuItem>
                    {availableWorkspaces.map((workspace) => {
                      const isSelected = workspaceFilter.includes(workspace)
                      return (
                        <DropdownMenuItem
                          key={workspace}
                          onClick={(e) => {
                            e.preventDefault()
                            onWorkspaceFilterChange(isSelected ? workspaceFilter.filter(w => w !== workspace) : [...workspaceFilter, workspace])
                          }}
                          className={cn(dropdownItemClasses, isSelected && "bg-palette-orange/10")}
                        >
                          <span className="truncate">{workspace}</span>
                          {isSelected && <Check className="h-3 w-3 text-palette-orange" />}
                        </DropdownMenuItem>
                      )
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
          </div>

          {/* Operation */}
          <div className="flex-shrink-0 flex items-center gap-1.5" style={{ width: '180px' }}>
            <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] uppercase tracking-[1px]">
              {t('headers.operation')}
            </span>
            {onOperationFilterChange && availableOperations.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-5 w-5 p-0 hover:bg-[#1a1a1a]"
                  >
                    <Filter className={cn("h-2.5 w-2.5 text-[#4B5563]", operationFilter.length > 0 && "text-palette-orange")} />
                  </Button>
                </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className={dropdownClasses}>
                    <DropdownMenuItem
                      onClick={(e) => { e.preventDefault(); onOperationFilterChange([]) }}
                      className={cn(dropdownItemClasses, operationFilter.length === 0 && "bg-palette-orange/10")}
                    >
                      <span>{t('filters.allOperations')}</span>
                      {operationFilter.length === 0 && <Check className="h-3 w-3 text-palette-orange" />}
                    </DropdownMenuItem>
                    {availableOperations.map((operation) => {
                      const isSelected = operationFilter.includes(operation)
                      return (
                        <DropdownMenuItem
                          key={operation}
                          onClick={(e) => {
                            e.preventDefault()
                            onOperationFilterChange(isSelected ? operationFilter.filter(o => o !== operation) : [...operationFilter, operation])
                          }}
                          className={cn(dropdownItemClasses, isSelected && "bg-palette-orange/10")}
                        >
                          <span className="truncate">{formatOperationName(operation)}</span>
                          {isSelected && <Check className="h-3 w-3 text-palette-orange" />}
                        </DropdownMenuItem>
                      )
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
          </div>

          {/* Type */}
          <div className="flex-shrink-0" style={{ width: '120px' }}>
            <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] uppercase tracking-[1px]">
              {tType('header')}
            </span>
          </div>

          {/* Credits */}
          <div className="flex-shrink-0" style={{ width: '100px' }}>
            <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] uppercase tracking-[1px]">
              {t('headers.credits')}
            </span>
          </div>

          {/* Tokens */}
          <div className="flex-shrink-0" style={{ width: '100px' }}>
            <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] uppercase tracking-[1px]">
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
      isLoading={isLoading}
      renderRow={renderRow}
      rowClassName={rowClassName}
      cardClassName="border-[#1a1a1a] bg-[#0F0F0F] shadow-none"
      emptyState={{
        icon: <Sparkles className="w-12 h-12 mx-auto mb-4 opacity-50" />,
        message: t('noRecords') || 'No AI credit usage recorded yet',
      }}
      customHeaders={renderHeaders()}
      footer={footer}
    />
  )
}
