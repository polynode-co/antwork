'use client'

import React from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'

export interface TableRowData {
  id: string
  [key: string]: unknown
}

export interface TableColumn {
  key: string
  label?: string
  render?: (row: TableRowData, index: number) => React.ReactNode
  className?: string
}

export interface TableHeaderColumn {
  label: string
  className?: string
  width?: string
}

export interface ReusableTableProps<T extends TableRowData> {
  data: T[]
  columns: TableColumn[]
  title?: string
  description?: string
  selectedItems?: Set<string>
  onSelectItem?: (itemId: string, checked: boolean) => void
  onSelectAll?: (checked: boolean) => void
  showCheckboxes?: boolean
  onRowClick?: (row: T) => void
  emptyState?: {
    icon?: React.ReactNode
    message: string
  }
  isLoading?: boolean
  renderRow?: (row: T, index: number, columns: TableColumn[]) => React.ReactNode
  rowClassName?: (row: T, index: number) => string
  headers?: TableHeaderColumn[]
  customHeaders?: React.ReactNode
}

export function ReusableTable<T extends TableRowData>({
  data,
  columns,
  title,
  description,
  selectedItems = new Set(),
  onSelectItem,
  onSelectAll,
  showCheckboxes = false,
  onRowClick,
  emptyState,
  isLoading = false,
  renderRow,
  rowClassName,
  headers,
  customHeaders,
}: ReusableTableProps<T>) {
  const allSelected = data.length > 0 && selectedItems.size === data.length

  if (isLoading) {
    return (
      <Card className="border-palette-cream/10 dark:border-palette-cream/10 bg-palette-dark-lighter dark:bg-palette-dark-lighter shadow-sm">
        {(title || showCheckboxes) && (
          <CardHeader className="border-b border-palette-cream/10 dark:border-palette-cream/10 bg-palette-dark-lighter dark:bg-palette-dark-lighter">
            <div className="flex items-center justify-between">
              {title && (
                <CardTitle className="text-lg font-semibold text-palette-cream dark:text-palette-cream">
                  {title}
                </CardTitle>
              )}
              {showCheckboxes && onSelectAll && (
                <div className="flex items-center gap-2">
                  <Checkbox
                    checked={allSelected}
                    onCheckedChange={onSelectAll}
                  />
                  <span className="text-sm text-palette-cream/70 dark:text-palette-cream/70 font-medium">Select All</span>
                </div>
              )}
            </div>
            {description && (
              <CardDescription className="text-sm text-palette-cream/70 dark:text-palette-cream/70 mt-1">
                {description}
              </CardDescription>
            )}
          </CardHeader>
        )}
        <CardContent className="p-8">
          <div className="text-center">
            <div className="animate-pulse space-y-4">
              <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-32 mx-auto"></div>
              <div className="h-20 bg-gray-200 dark:bg-gray-700 rounded"></div>
            </div>
          </div>
        </CardContent>
      </Card>
    )
  }

  if (data.length === 0 && emptyState) {
    return (
      <Card className="border-palette-cream/10 dark:border-palette-cream/10 bg-palette-dark-lighter dark:bg-palette-dark-lighter shadow-sm">
        {(title || showCheckboxes) && (
          <CardHeader className="border-b border-palette-cream/10 dark:border-palette-cream/10 bg-palette-dark-lighter dark:bg-palette-dark-lighter">
            <div className="flex items-center justify-between">
              {title && (
                <CardTitle className="text-lg font-semibold text-palette-cream dark:text-palette-cream">
                  {title}
                </CardTitle>
              )}
              {showCheckboxes && onSelectAll && (
                <div className="flex items-center gap-2">
                  <Checkbox
                    checked={allSelected}
                    onCheckedChange={onSelectAll}
                  />
                  <span className="text-sm text-palette-cream/70 dark:text-palette-cream/70 font-medium">Select All</span>
                </div>
              )}
            </div>
            {description && (
              <CardDescription className="text-sm text-palette-cream/70 dark:text-palette-cream/70 mt-1">
                {description}
              </CardDescription>
            )}
          </CardHeader>
        )}
        <CardContent className="p-8 text-center text-palette-cream/60 dark:text-palette-cream/60">
          {emptyState.icon}
          <p className="mt-4">{emptyState.message}</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="border-palette-cream/10 dark:border-palette-cream/10 bg-palette-dark-lighter dark:bg-palette-dark-lighter shadow-sm">
      {(title || showCheckboxes) && (
        <CardHeader className="border-b border-palette-cream/10 dark:border-palette-cream/10 bg-palette-dark-lighter dark:bg-palette-dark-lighter">
          <div className="flex items-center justify-between">
            {title && (
              <CardTitle className="text-lg font-semibold text-palette-cream dark:text-palette-cream">
                {title}
              </CardTitle>
            )}
            {showCheckboxes && onSelectAll && (
              <div className="flex items-center gap-2">
                <Checkbox
                  checked={allSelected}
                  onCheckedChange={onSelectAll}
                />
                <span className="text-sm text-palette-cream/70 dark:text-palette-cream/70 font-medium">Select All</span>
              </div>
            )}
          </div>
          {description && (
            <CardDescription className="text-sm text-palette-cream/70 dark:text-palette-cream/70 mt-1">
              {description}
            </CardDescription>
          )}
        </CardHeader>
      )}
      <CardContent className="p-0">
        {customHeaders ? (
          customHeaders
        ) : headers && headers.length > 0 ? (
          <div className="border-b border-palette-cream/10 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
            <div className="px-5 py-3 flex items-center gap-4">
              {headers.map((header, index) => (
                <div
                  key={index}
                  className={header.className || 'flex-shrink-0'}
                  style={header.width ? { width: header.width } : undefined}
                >
                  <span className="font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider">
                    {header.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
        <div className="divide-y divide-palette-cream/10 dark:divide-palette-cream/10">
          {data.map((row, index) => {
            const isSelected = selectedItems.has(row.id)
            const className = rowClassName 
              ? rowClassName(row, index)
              : `group relative p-5 transition-all duration-200 ${
                  isSelected 
                    ? 'bg-palette-orange/10 border-l-4 border-palette-orange dark:bg-palette-orange/10 dark:border-palette-orange' 
                    : 'hover:bg-gray-50 dark:hover:bg-palette-dark border-l-4 border-transparent'
                } ${index === 0 ? 'rounded-t-lg' : ''} ${index === data.length - 1 ? 'rounded-b-lg' : ''}`

            if (renderRow) {
              return (
                <div key={row.id} className={className}>
                  {renderRow(row, index, columns)}
                </div>
              )
            }

            return (
              <div
                key={row.id}
                className={className}
                onClick={() => onRowClick?.(row)}
              >
                <div className="flex items-start gap-4">
                  {showCheckboxes && onSelectItem && (
                    <div className="pt-1">
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={(checked) => onSelectItem(row.id, !!checked)}
                        className="transition-all"
                      />
                    </div>
                  )}
                  
                  <div className={`flex-1 ${onRowClick ? 'cursor-pointer' : ''} min-w-0 ${!showCheckboxes ? 'ml-0' : ''}`}>
                    <div className="flex items-start justify-between gap-4">
                      {columns.map((column) => (
                        <div key={column.key} className={column.className || 'flex-1 min-w-0'}>
                          {column.render ? column.render(row, index) : (row[column.key] as React.ReactNode)}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}
