"use client"

import React, { useState, useEffect } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { DatabaseService } from '@/services/database-service'
import { BrandDNA, KnowledgeBase, RecentNews } from '@/types/database'
import { toast } from 'sonner'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Newspaper, Plus, Edit, Trash2, ArrowUp, ArrowDown, ArrowUpDown, RefreshCw } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'

type SortColumn = 'date' | 'headline'
type SortOrder = 'asc' | 'desc'

export default function NewsPage() {
  const { currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [websiteUrl, setWebsiteUrl] = useState<string>('')
  const [recentNews, setRecentNews] = useState<RecentNews[]>([])
  const [sortBy, setSortBy] = useState<SortColumn>('date')
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [newsForm, setNewsForm] = useState<RecentNews>({ date: '', headline: '', details: '' })

  useEffect(() => {
    const loadNews = async () => {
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

        // Load news from knowledge_base collection
        const kbDoc = await DatabaseService.getDoc(
          `knowledge_base/${currentWorkspace.id}`
        )
        
        if (kbDoc.exists()) {
          const kb = kbDoc.data() as KnowledgeBase
          setRecentNews(Array.isArray(kb.recentNews) ? kb.recentNews : [])
        }
      } catch (error) {
        console.error('Error loading news:', error)
        toast.error('Failed to load news')
      } finally {
        setIsLoading(false)
      }
    }

    loadNews()
  }, [currentWorkspace])

  // Sync news from website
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
        throw new Error(errorData.error || 'Failed to sync news')
      }

      const result = await response.json()
      const extractedNews = result.data.recentNews || []

      if (extractedNews.length === 0) {
        toast.info('No news found on your website')
        return
      }

      // Merge with existing news (don't overwrite duplicates)
      const existingHeadlines = new Set(recentNews.map(n => n.headline.toLowerCase()))
      const newNews = extractedNews.filter((n: RecentNews) => !existingHeadlines.has(n.headline.toLowerCase()))

      if (newNews.length === 0) {
        toast.info('All news from your website already exists in your knowledge base')
        return
      }

      setRecentNews([...recentNews, ...newNews])
      await handleSave()
      
      toast.success(`Added ${newNews.length} new news item${newNews.length > 1 ? 's' : ''} from your website`)
    } catch (error) {
      console.error('Error syncing news:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to sync news')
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

      if (recentNews.length > 0) kb.recentNews = recentNews
      else delete kb.recentNews

      await DatabaseService.setDoc(
        `knowledge_base/${currentWorkspace.id}`,
        kb as unknown as Record<string, unknown>
      )

      toast.success('News saved successfully!')
    } catch (error) {
      console.error('Error saving news:', error)
      toast.error('Failed to save news')
    } finally {
      setIsSaving(false)
    }
  }

  const handleOpenAddDialog = () => {
    setEditingIndex(null)
    setNewsForm({ date: '', headline: '', details: '' })
    setDialogOpen(true)
  }

  const handleOpenEditDialog = (index: number) => {
    setEditingIndex(index)
    setNewsForm(recentNews[index])
    setDialogOpen(true)
  }

  const handleDelete = async (index: number) => {
    if (!confirm('Are you sure you want to delete this news item?')) return

    try {
      const updated = recentNews.filter((_, i) => i !== index)
      setRecentNews(updated)
      await handleSave()
      toast.success('News item deleted successfully')
    } catch {
      toast.error('Failed to delete news item')
    }
  }

  const handleFormSubmit = async () => {
    if (!newsForm.headline || !newsForm.details) {
      toast.error('Please fill in Headline and Details')
      return
    }

    setIsSaving(true)
    try {
      if (editingIndex !== null) {
        const updated = [...recentNews]
        updated[editingIndex] = newsForm
        setRecentNews(updated)
      } else {
        setRecentNews([...recentNews, newsForm])
      }
      
      await handleSave()
      setDialogOpen(false)
      setEditingIndex(null)
      setNewsForm({ date: '', headline: '', details: '' })
    } catch {
      toast.error('Failed to save news item')
    } finally {
      setIsSaving(false)
    }
  }

  const sortedNews = [...recentNews].sort((a, b) => {
    let aValue: string | number = ''
    let bValue: string | number = ''
    
    if (sortBy === 'date') {
      aValue = a.date || ''
      bValue = b.date || ''
    } else {
      aValue = a.headline
      bValue = b.headline
    }
    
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
  const totalNews = recentNews.length
  const newsWithDates = recentNews.filter(n => n.date && n.date.trim() !== '').length
  const avgDetailsLength = recentNews.length > 0 
    ? recentNews.reduce((sum, n) => sum + (n.details?.length || 0), 0) / recentNews.length 
    : 0

  return (
    <div className="flex-1 overflow-auto px-8 xl:px-12 2xl:px-16 py-6 bg-sidebar relative">
      <div className="max-w-[1600px] mx-auto space-y-8">
        {/* Header */}
        <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-palette-navy flex items-center gap-3">
                <Newspaper className="h-6 w-6 text-orange-600" />
                Recent News & Milestones
              </h1>
              <p className="text-gray-600 mt-2">
                Manage your company news and milestones.
              </p>
            </div>
          </div>
        </div>

        {/* Scorecards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card className="bg-white border border-gray-200">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">Total News Items</p>
                  <p className="text-3xl font-bold text-palette-navy">{totalNews}</p>
                </div>
                <div className="p-3 bg-orange-100 rounded-lg">
                  <Newspaper className="h-6 w-6 text-orange-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white border border-gray-200">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">With Dates</p>
                  <p className="text-3xl font-bold text-palette-navy">{newsWithDates}</p>
                </div>
                <div className="p-3 bg-green-100 rounded-lg">
                  <Newspaper className="h-6 w-6 text-green-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white border border-gray-200">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">Avg Details Length</p>
                  <p className="text-3xl font-bold text-palette-navy">{Math.round(avgDetailsLength)}</p>
                </div>
                <div className="p-3 bg-blue-100 rounded-lg">
                  <Newspaper className="h-6 w-6 text-blue-600" />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* News Table */}
        <Card className="border-gray-200 bg-white shadow-sm overflow-hidden">
          <CardContent className="p-0">
            <div className="p-6 border-b border-gray-200 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-palette-navy">All News Items</h2>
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
                  Add News
                </Button>
              </div>
            </div>
            <Table>
              <TableHeader>
                <TableRow className="border-b border-gray-200 bg-gradient-to-r from-gray-50 to-gray-50/80">
                  <TableHead 
                    className="w-[150px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                    onClick={() => handleSortChange('date')}
                  >
                    <div className="flex items-center gap-2">
                      <span>Date</span>
                      {getSortIcon('date')}
                    </div>
                  </TableHead>
                  <TableHead 
                    className="px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                    onClick={() => handleSortChange('headline')}
                  >
                    <div className="flex items-center gap-2">
                      <span>Headline</span>
                      {getSortIcon('headline')}
                    </div>
                  </TableHead>
                  <TableHead className="px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">Details</TableHead>
                  <TableHead className="w-[150px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedNews.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center py-12 text-gray-500">
                      No news items yet. Click &quot;Add News&quot; to get started.
                    </TableCell>
                  </TableRow>
                ) : (
                  sortedNews.map((news, index) => {
                    const originalIndex = recentNews.findIndex(n => n === news)
                    return (
                      <TableRow 
                        key={index}
                        className="border-b border-gray-100 hover:bg-gradient-to-r hover:from-blue-50/30 hover:to-purple-50/20 transition-all duration-200 group"
                      >
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm text-gray-700">
                            {news.date || <span className="text-gray-400">—</span>}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm font-medium text-gray-900">
                            {news.headline}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm text-gray-700 line-clamp-2 max-w-[400px]">
                            {news.details || <span className="text-gray-400 italic">No details</span>}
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
                              title="Edit News"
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
                              title="Delete News"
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
                {editingIndex !== null ? 'Edit News/Milestone' : 'Add News/Milestone'}
              </DialogTitle>
              <DialogDescription>
                {editingIndex !== null 
                  ? 'Update the news information below.'
                  : 'Fill in the details to add a new news item or milestone.'}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Date</Label>
                  <Input
                    type="date"
                    value={newsForm.date}
                    onChange={(e) => setNewsForm({ ...newsForm, date: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Headline *</Label>
                  <Input
                    value={newsForm.headline}
                    onChange={(e) => setNewsForm({ ...newsForm, headline: e.target.value })}
                    placeholder="e.g., Company raises $10M Series A"
                  />
                </div>
              </div>
              <div>
                <Label>Details *</Label>
                <Textarea
                  value={newsForm.details}
                  onChange={(e) => setNewsForm({ ...newsForm, details: e.target.value })}
                  placeholder="Provide more context"
                  className="min-h-[80px]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6">
              <Button variant="outline" onClick={() => {
                setDialogOpen(false)
                setEditingIndex(null)
                setNewsForm({ date: '', headline: '', details: '' })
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

