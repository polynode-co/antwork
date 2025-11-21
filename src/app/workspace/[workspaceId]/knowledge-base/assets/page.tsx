"use client"

import React, { useState, useEffect } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { DatabaseService } from '@/services/database-service'
import { BrandDNA, KnowledgeBase, ContentAsset } from '@/types/database'
import { toast } from 'sonner'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FileText, Plus, Edit, Trash2, ArrowUp, ArrowDown, ArrowUpDown, ExternalLink, RefreshCw } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'

type SortColumn = 'type' | 'title'
type SortOrder = 'asc' | 'desc'

export default function AssetsPage() {
  const { currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [websiteUrl, setWebsiteUrl] = useState<string>('')
  const [contentAssets, setContentAssets] = useState<ContentAsset[]>([])
  const [sortBy, setSortBy] = useState<SortColumn>('title')
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [assetForm, setAssetForm] = useState<ContentAsset>({ type: 'blog', title: '', summary: '' })

  useEffect(() => {
    const loadAssets = async () => {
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

        // Load assets from knowledge_base collection
        const kbDoc = await DatabaseService.getDoc(
          `knowledge_base/${currentWorkspace.id}`
        )
        
        if (kbDoc.exists()) {
          const kb = kbDoc.data() as KnowledgeBase
          setContentAssets(Array.isArray(kb.contentAssets) ? kb.contentAssets : [])
        }
      } catch (error) {
        console.error('Error loading assets:', error)
        toast.error('Failed to load assets')
      } finally {
        setIsLoading(false)
      }
    }

    loadAssets()
  }, [currentWorkspace])

  // Sync assets from website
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
        throw new Error(errorData.error || 'Failed to sync assets')
      }

      const result = await response.json()
      const extractedAssets = result.data.contentAssets || []

      if (extractedAssets.length === 0) {
        toast.info('No content assets found on your website')
        return
      }

      // Merge with existing assets (don't overwrite duplicates)
      const existingTitles = new Set(contentAssets.map(a => a.title.toLowerCase()))
      const newAssets = extractedAssets.filter((a: ContentAsset) => !existingTitles.has(a.title.toLowerCase()))

      if (newAssets.length === 0) {
        toast.info('All assets from your website already exist in your knowledge base')
        return
      }

      setContentAssets([...contentAssets, ...newAssets])
      await handleSave()
      
      toast.success(`Added ${newAssets.length} new asset${newAssets.length > 1 ? 's' : ''} from your website`)
    } catch (error) {
      console.error('Error syncing assets:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to sync assets')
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

      if (contentAssets.length > 0) kb.contentAssets = contentAssets
      else delete kb.contentAssets

      await DatabaseService.setDoc(
        `knowledge_base/${currentWorkspace.id}`,
        kb as unknown as Record<string, unknown>
      )

      toast.success('Assets saved successfully!')
    } catch (error) {
      console.error('Error saving assets:', error)
      toast.error('Failed to save assets')
    } finally {
      setIsSaving(false)
    }
  }

  const handleOpenAddDialog = () => {
    setEditingIndex(null)
    setAssetForm({ type: 'blog', title: '', summary: '' })
    setDialogOpen(true)
  }

  const handleOpenEditDialog = (index: number) => {
    setEditingIndex(index)
    setAssetForm(contentAssets[index])
    setDialogOpen(true)
  }

  const handleDelete = async (index: number) => {
    if (!confirm('Are you sure you want to delete this asset?')) return

    try {
      const updated = contentAssets.filter((_, i) => i !== index)
      setContentAssets(updated)
      await handleSave()
      toast.success('Asset deleted successfully')
    } catch {
      toast.error('Failed to delete asset')
    }
  }

  const handleFormSubmit = async () => {
    if (!assetForm.title || !assetForm.summary) {
      toast.error('Please fill in Title and Summary')
      return
    }

    setIsSaving(true)
    try {
      if (editingIndex !== null) {
        const updated = [...contentAssets]
        updated[editingIndex] = assetForm
        setContentAssets(updated)
      } else {
        setContentAssets([...contentAssets, assetForm])
      }
      
      await handleSave()
      setDialogOpen(false)
      setEditingIndex(null)
      setAssetForm({ type: 'blog', title: '', summary: '' })
    } catch {
      toast.error('Failed to save asset')
    } finally {
      setIsSaving(false)
    }
  }

  const sortedAssets = [...contentAssets].sort((a, b) => {
    const aValue = sortBy === 'type' ? a.type : a.title
    const bValue = sortBy === 'type' ? b.type : b.title
    const comparison = String(aValue).localeCompare(String(bValue), undefined, { numeric: true, sensitivity: 'base' })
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
  const totalAssets = contentAssets.length
  const assetsByType = contentAssets.reduce((acc, asset) => {
    acc[asset.type] = (acc[asset.type] || 0) + 1
    return acc
  }, {} as Record<string, number>)
  const assetsWithUrls = contentAssets.filter(a => a.url && a.url.trim() !== '').length
  const avgSummaryLength = contentAssets.length > 0 
    ? contentAssets.reduce((sum, a) => sum + (a.summary?.length || 0), 0) / contentAssets.length 
    : 0

  return (
    <div className="flex-1 overflow-auto px-8 xl:px-12 2xl:px-16 py-6 bg-sidebar relative">
      <div className="max-w-[1600px] mx-auto space-y-8">
        {/* Header */}
        <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-palette-navy flex items-center gap-3">
                <FileText className="h-6 w-6 text-indigo-600" />
                Content Assets
              </h1>
              <p className="text-gray-600 mt-2">
                Manage your content assets like blog posts, videos, and whitepapers.
              </p>
            </div>
          </div>
        </div>

        {/* Scorecards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="bg-white border border-gray-200">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">Total Assets</p>
                  <p className="text-3xl font-bold text-palette-navy">{totalAssets}</p>
                </div>
                <div className="p-3 bg-indigo-100 rounded-lg">
                  <FileText className="h-6 w-6 text-indigo-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white border border-gray-200">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">Blog Posts</p>
                  <p className="text-3xl font-bold text-palette-navy">{assetsByType['blog'] || 0}</p>
                </div>
                <div className="p-3 bg-blue-100 rounded-lg">
                  <FileText className="h-6 w-6 text-blue-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white border border-gray-200">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">With URLs</p>
                  <p className="text-3xl font-bold text-palette-navy">{assetsWithUrls}</p>
                </div>
                <div className="p-3 bg-green-100 rounded-lg">
                  <FileText className="h-6 w-6 text-green-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white border border-gray-200">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">Avg Summary Length</p>
                  <p className="text-3xl font-bold text-palette-navy">{Math.round(avgSummaryLength)}</p>
                </div>
                <div className="p-3 bg-purple-100 rounded-lg">
                  <FileText className="h-6 w-6 text-purple-600" />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Assets Table */}
        <Card className="border-gray-200 bg-white shadow-sm overflow-hidden">
          <CardContent className="p-0">
            <div className="p-6 border-b border-gray-200 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-palette-navy">All Assets</h2>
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
                  Add Asset
                </Button>
              </div>
            </div>
            <Table>
              <TableHeader>
                <TableRow className="border-b border-gray-200 bg-gradient-to-r from-gray-50 to-gray-50/80">
                  <TableHead 
                    className="w-[150px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                    onClick={() => handleSortChange('type')}
                  >
                    <div className="flex items-center gap-2">
                      <span>Type</span>
                      {getSortIcon('type')}
                    </div>
                  </TableHead>
                  <TableHead 
                    className="px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                    onClick={() => handleSortChange('title')}
                  >
                    <div className="flex items-center gap-2">
                      <span>Title</span>
                      {getSortIcon('title')}
                    </div>
                  </TableHead>
                  <TableHead className="px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">Summary</TableHead>
                  <TableHead className="px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">URL</TableHead>
                  <TableHead className="w-[150px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedAssets.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center py-12 text-gray-500">
                      No assets yet. Click &quot;Add Asset&quot; to get started.
                    </TableCell>
                  </TableRow>
                ) : (
                  sortedAssets.map((asset, index) => {
                    const originalIndex = contentAssets.findIndex(a => a === asset)
                    return (
                      <TableRow 
                        key={index}
                        className="border-b border-gray-100 hover:bg-gradient-to-r hover:from-blue-50/30 hover:to-purple-50/20 transition-all duration-200 group"
                      >
                        <TableCell className="px-5 py-2.5">
                          <Badge variant="outline" className="capitalize">
                            {asset.type}
                          </Badge>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm font-medium text-gray-900">
                            {asset.title}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm text-gray-700 line-clamp-2 max-w-[400px]">
                            {asset.summary || <span className="text-gray-400 italic">No summary</span>}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          {asset.url ? (
                            <a 
                              href={asset.url} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              className="text-sm text-blue-600 hover:text-blue-800 flex items-center gap-1"
                            >
                              <ExternalLink className="h-3 w-3" />
                              View
                            </a>
                          ) : (
                            <span className="text-sm text-gray-400">—</span>
                          )}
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
                              title="Edit Asset"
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
                              title="Delete Asset"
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
                {editingIndex !== null ? 'Edit Content Asset' : 'Add Content Asset'}
              </DialogTitle>
              <DialogDescription>
                {editingIndex !== null 
                  ? 'Update the asset information below.'
                  : 'Fill in the details to add a new content asset.'}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Type *</Label>
                  <Select
                    value={assetForm.type}
                    onValueChange={(value) => setAssetForm({ ...assetForm, type: value as ContentAsset['type'] })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="blog">Blog Post</SelectItem>
                      <SelectItem value="whitepaper">Whitepaper</SelectItem>
                      <SelectItem value="video">Video</SelectItem>
                      <SelectItem value="testimonial">Testimonial</SelectItem>
                      <SelectItem value="report">Report</SelectItem>
                      <SelectItem value="other">Other</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Title *</Label>
                  <Input
                    value={assetForm.title}
                    onChange={(e) => setAssetForm({ ...assetForm, title: e.target.value })}
                    placeholder="e.g., The Future of AI in Marketing"
                  />
                </div>
              </div>
              <div>
                <Label>URL (optional)</Label>
                <Input
                  type="url"
                  value={assetForm.url || ''}
                  onChange={(e) => setAssetForm({ ...assetForm, url: e.target.value })}
                  placeholder="https://example.com/article"
                />
              </div>
              <div>
                <Label>Summary *</Label>
                <Textarea
                  value={assetForm.summary}
                  onChange={(e) => setAssetForm({ ...assetForm, summary: e.target.value })}
                  placeholder="Brief summary of key points"
                  className="min-h-[80px]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6">
              <Button variant="outline" onClick={() => {
                setDialogOpen(false)
                setEditingIndex(null)
                setAssetForm({ type: 'blog', title: '', summary: '' })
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

