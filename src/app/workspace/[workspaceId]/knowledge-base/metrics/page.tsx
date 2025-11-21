"use client"

import React, { useState, useEffect } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { DatabaseService } from '@/services/database-service'
import { BrandDNA, KnowledgeBase, BusinessMetric } from '@/types/database'
import { toast } from 'sonner'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { TrendingUp, Plus, Edit, Trash2, ArrowUp, ArrowDown, ArrowUpDown, RefreshCw } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'

type SortColumn = 'description'
type SortOrder = 'asc' | 'desc'

export default function MetricsPage() {
  const { currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [websiteUrl, setWebsiteUrl] = useState<string>('')
  const [metrics, setMetrics] = useState<BusinessMetric[]>([])
  const [sortBy, setSortBy] = useState<SortColumn>('description')
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [metricForm, setMetricForm] = useState<BusinessMetric>({ description: '' })

  useEffect(() => {
    const loadMetrics = async () => {
      if (!currentWorkspace) return
      
      setIsLoading(true)
      try {
        // Load website URL from brand_dna
        const brandDnaDoc = await DatabaseService.getDoc(
          `brand_dna/${currentWorkspace.id}`
        )
        
        if (brandDnaDoc.exists()) {
          const brandDna = brandDnaDoc.data() as BrandDNA
          if (brandDna.brandIdentity?.website) {
            setWebsiteUrl(brandDna.brandIdentity.website)
          }
        }

        // Load metrics from knowledge_base collection
        const kbDoc = await DatabaseService.getDoc(
          `knowledge_base/${currentWorkspace.id}`
        )
        
        if (kbDoc.exists()) {
          const kb = kbDoc.data() as KnowledgeBase
          setMetrics(Array.isArray(kb.metrics) ? kb.metrics : [])
        }
      } catch (error) {
        console.error('Error loading metrics:', error)
        toast.error('Failed to load metrics')
      } finally {
        setIsLoading(false)
      }
    }

    loadMetrics()
  }, [currentWorkspace])

  // Sync metrics from website
  const handleSyncFromWebsite = async () => {
    if (!currentWorkspace || !user || !websiteUrl) {
      toast.error('Website URL is required. Please add it in Brand DNA settings.')
      return
    }

    setIsSyncing(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/knowledge-base/sync', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          website: websiteUrl,
          workspaceId: currentWorkspace.id,
        }),
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to sync metrics')
      }

      const result = await response.json()
      const extractedMetrics = result.data.metrics || []

      if (extractedMetrics.length === 0) {
        toast.info('No metrics found on your website')
        return
      }

      // Merge with existing metrics (don't overwrite duplicates)
      const existingDescriptions = new Set(metrics.map(m => m.description.toLowerCase()))
      const newMetrics = extractedMetrics.filter((m: BusinessMetric) => !existingDescriptions.has(m.description.toLowerCase()))

      if (newMetrics.length === 0) {
        toast.info('All metrics from your website already exist in your knowledge base')
        return
      }

      setMetrics([...metrics, ...newMetrics])
      await handleSave()
      
      toast.success(`Added ${newMetrics.length} new metric${newMetrics.length > 1 ? 's' : ''} from your website`)
    } catch (error) {
      console.error('Error syncing metrics:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to sync metrics')
    } finally {
      setIsSyncing(false)
    }
  }

  const handleSave = async () => {
    if (!currentWorkspace) return

    setIsSaving(true)
    try {
      const kbDoc = await DatabaseService.getDoc(
        `knowledge_base/${currentWorkspace.id}`
      )
      
      let kb: Partial<KnowledgeBase> = {
        workspaceId: currentWorkspace.id,
        updatedAt: new Date(),
      }

      if (kbDoc.exists()) {
        kb = kbDoc.data() as KnowledgeBase
        kb.updatedAt = new Date()
      } else {
        kb.createdAt = new Date()
      }

      if (metrics.length > 0) kb.metrics = metrics
      else delete kb.metrics

      await DatabaseService.setDoc(
        `knowledge_base/${currentWorkspace.id}`,
        kb as unknown as Record<string, unknown>
      )

      toast.success('Metrics saved successfully!')
    } catch (error) {
      console.error('Error saving metrics:', error)
      toast.error('Failed to save metrics')
    } finally {
      setIsSaving(false)
    }
  }

  const handleOpenAddDialog = () => {
    setEditingIndex(null)
    setMetricForm({ description: '' })
    setDialogOpen(true)
  }

  const handleOpenEditDialog = (index: number) => {
    setEditingIndex(index)
    setMetricForm(metrics[index])
    setDialogOpen(true)
  }

  const handleDelete = async (index: number) => {
    if (!confirm('Are you sure you want to delete this metric?')) return

    try {
      const updated = metrics.filter((_, i) => i !== index)
      setMetrics(updated)
      await handleSave()
      toast.success('Metric deleted successfully')
    } catch {
      toast.error('Failed to delete metric')
    }
  }

  const handleFormSubmit = async () => {
    if (!metricForm.description) {
      toast.error('Please enter a metric description')
      return
    }

    setIsSaving(true)
    try {
      if (editingIndex !== null) {
        const updated = [...metrics]
        updated[editingIndex] = metricForm
        setMetrics(updated)
      } else {
        setMetrics([...metrics, metricForm])
      }
      
      await handleSave()
      setDialogOpen(false)
      setEditingIndex(null)
      setMetricForm({ description: '' })
    } catch {
      toast.error('Failed to save metric')
    } finally {
      setIsSaving(false)
    }
  }

  const sortedMetrics = [...metrics].sort((a, b) => {
    const comparison = String(a.description).localeCompare(String(b.description), undefined, { numeric: true, sensitivity: 'base' })
    return sortOrder === 'asc' ? comparison : -comparison
  })

  const handleSortChange = (column: SortColumn) => {
    if (sortBy === column) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')
    } else {
      setSortBy(column)
      setSortOrder('asc')
    }
  }

  const getSortIcon = (column: SortColumn) => {
    if (sortBy !== column) {
      return <ArrowUpDown className="h-4 w-4 text-gray-400" />
    }
    return sortOrder === 'asc' 
      ? <ArrowUp className="h-4 w-4 text-palette-navy" />
      : <ArrowDown className="h-4 w-4 text-palette-navy" />
  }

  if (!currentWorkspace || isLoading) {
    return <BrandedLoading variant="inline" />
  }

  // Calculate statistics
  const totalMetrics = metrics.length
  const avgLength = metrics.length > 0 
    ? metrics.reduce((sum, m) => sum + (m.description?.length || 0), 0) / metrics.length 
    : 0

  return (
    <div className="flex-1 overflow-auto px-8 xl:px-12 2xl:px-16 py-6 bg-sidebar relative">
      <div className="max-w-[1600px] mx-auto space-y-8">
        {/* Header */}
        <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-palette-navy flex items-center gap-3">
                <TrendingUp className="h-6 w-6 text-purple-600" />
                Key Metrics & Statistics
              </h1>
              <p className="text-gray-600 mt-2">
                Manage your business metrics and statistics.
              </p>
            </div>
          </div>
        </div>

        {/* Scorecards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="bg-white border border-gray-200">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">Total Metrics</p>
                  <p className="text-3xl font-bold text-palette-navy">{totalMetrics}</p>
                </div>
                <div className="p-3 bg-purple-100 rounded-lg">
                  <TrendingUp className="h-6 w-6 text-purple-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white border border-gray-200">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">Avg Length</p>
                  <p className="text-3xl font-bold text-palette-navy">{Math.round(avgLength)}</p>
                </div>
                <div className="p-3 bg-blue-100 rounded-lg">
                  <TrendingUp className="h-6 w-6 text-blue-600" />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Metrics Table */}
        <Card className="border-gray-200 bg-white shadow-sm overflow-hidden">
          <CardContent className="p-0">
            <div className="p-6 border-b border-gray-200 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-palette-navy">All Metrics</h2>
              <div className="flex items-center gap-2">
                {websiteUrl && (
                  <Button 
                    onClick={handleSyncFromWebsite} 
                    disabled={isSyncing}
                    variant="outline"
                    className="gap-2"
                  >
                    <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
                    {isSyncing ? 'Syncing...' : 'Sync from Website'}
                  </Button>
                )}
                <Button onClick={handleOpenAddDialog} className="gap-2">
                  <Plus className="h-4 w-4" />
                  Add Metric
                </Button>
              </div>
            </div>
            <Table>
              <TableHeader>
                <TableRow className="border-b border-gray-200 bg-gradient-to-r from-gray-50 to-gray-50/80">
                  <TableHead 
                    className="px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                    onClick={() => handleSortChange('description')}
                  >
                    <div className="flex items-center gap-2">
                      <span>Metric</span>
                      {getSortIcon('description')}
                    </div>
                  </TableHead>
                  <TableHead className="w-[150px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedMetrics.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={2} className="text-center py-12 text-gray-500">
                      No metrics yet. Click &quot;Add Metric&quot; to get started.
                    </TableCell>
                  </TableRow>
                ) : (
                  sortedMetrics.map((metric, index) => {
                    const originalIndex = metrics.findIndex(m => m === metric)
                    return (
                      <TableRow 
                        key={index}
                        className="border-b border-gray-100 hover:bg-gradient-to-r hover:from-blue-50/30 hover:to-purple-50/20 transition-all duration-200 group"
                      >
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm text-gray-900">
                            {metric.description}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-purple-50 hover:text-purple-600 rounded-md"
                              onClick={(e) => {
                                e.stopPropagation()
                                handleOpenEditDialog(originalIndex)
                              }}
                              title="Edit Metric"
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-50 hover:text-red-600 rounded-md"
                              onClick={(e) => {
                                e.stopPropagation()
                                handleDelete(originalIndex)
                              }}
                              title="Delete Metric"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* Add/Edit Dialog */}
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {editingIndex !== null ? 'Edit Metric' : 'Add Metric'}
              </DialogTitle>
              <DialogDescription>
                {editingIndex !== null 
                  ? 'Update the metric information below.'
                  : 'Enter a key metric or statistic for your business.'}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <Label>Metric Description *</Label>
                <Input
                  value={metricForm.description}
                  onChange={(e) => setMetricForm({ description: e.target.value })}
                  placeholder="e.g., 10,000+ customers, 40% cost reduction, 99.9% uptime"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6">
              <Button variant="outline" onClick={() => {
                setDialogOpen(false)
                setEditingIndex(null)
                setMetricForm({ description: '' })
              }}>
                Cancel
              </Button>
              <Button onClick={handleFormSubmit} disabled={isSaving}>
                {isSaving ? 'Saving...' : editingIndex !== null ? 'Update' : 'Save'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  )
}

