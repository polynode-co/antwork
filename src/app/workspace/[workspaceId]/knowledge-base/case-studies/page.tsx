"use client"

import React, { useState, useEffect } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { DatabaseService } from '@/services/database-service'
import { BrandDNA, KnowledgeBase, CaseStudy } from '@/types/database'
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
import { Award, Plus, Edit, Trash2, ArrowUp, ArrowDown, ArrowUpDown, RefreshCw } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'

type SortColumn = 'customer' | 'industry'
type SortOrder = 'asc' | 'desc'

export default function CaseStudiesPage() {
  const { currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [websiteUrl, setWebsiteUrl] = useState<string>('')
  const [caseStudies, setCaseStudies] = useState<CaseStudy[]>([])
  const [sortBy, setSortBy] = useState<SortColumn>('customer')
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [caseStudyForm, setCaseStudyForm] = useState<CaseStudy>({ 
    customerName: '', 
    industry: '', 
    problem: '', 
    solution: '', 
    results: '' 
  })

  useEffect(() => {
    const loadCaseStudies = async () => {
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

        // Load case studies from knowledge_base collection
        const kbDoc = await DatabaseService.getDoc(
          `knowledge_base/${currentWorkspace.id}`
        )
        
        if (kbDoc.exists()) {
          const kb = kbDoc.data() as KnowledgeBase
          setCaseStudies(Array.isArray(kb.caseStudies) ? kb.caseStudies : [])
        }
      } catch (error) {
        console.error('Error loading case studies:', error)
        toast.error('Failed to load case studies')
      } finally {
        setIsLoading(false)
      }
    }

    loadCaseStudies()
  }, [currentWorkspace])

  // Sync case studies from website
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
        throw new Error(errorData.error || 'Failed to sync case studies')
      }

      const result = await response.json()
      const extractedCaseStudies = result.data.caseStudies || []

      if (extractedCaseStudies.length === 0) {
        toast.info('No case studies found on your website')
        return
      }

      // Merge with existing case studies
      const existingNames = new Set(caseStudies.map(cs => cs.customerName.toLowerCase()))
      const newCaseStudies = extractedCaseStudies.filter((cs: CaseStudy) => !existingNames.has(cs.customerName.toLowerCase()))

      if (newCaseStudies.length === 0) {
        toast.info('All case studies from your website already exist')
        return
      }

      setCaseStudies([...caseStudies, ...newCaseStudies])
      await handleSave()
      
      toast.success(`Added ${newCaseStudies.length} new case ${newCaseStudies.length > 1 ? 'studies' : 'study'}`)
    } catch (error) {
      console.error('Error syncing case studies:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to sync case studies')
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

      if (caseStudies.length > 0) kb.caseStudies = caseStudies
      else delete kb.caseStudies

      await DatabaseService.setDoc(
        `knowledge_base/${currentWorkspace.id}`,
        kb as unknown as Record<string, unknown>
      )

      toast.success('Case studies saved successfully!')
    } catch (error) {
      console.error('Error saving case studies:', error)
      toast.error('Failed to save case studies')
    } finally {
      setIsSaving(false)
    }
  }

  const handleOpenAddDialog = () => {
    setEditingIndex(null)
    setCaseStudyForm({ customerName: '', industry: '', problem: '', solution: '', results: '' })
    setDialogOpen(true)
  }

  const handleOpenEditDialog = (index: number) => {
    setEditingIndex(index)
    setCaseStudyForm(caseStudies[index])
    setDialogOpen(true)
  }

  const handleDelete = async (index: number) => {
    if (!confirm('Are you sure you want to delete this case study?')) return

    try {
      const updated = caseStudies.filter((_, i) => i !== index)
      setCaseStudies(updated)
      await handleSave()
      toast.success('Case study deleted successfully')
    } catch {
      toast.error('Failed to delete case study')
    }
  }

  const handleFormSubmit = async () => {
    if (!caseStudyForm.customerName || !caseStudyForm.industry || !caseStudyForm.problem || !caseStudyForm.solution || !caseStudyForm.results) {
      toast.error('Please fill in all required fields')
      return
    }

    setIsSaving(true)
    try {
      if (editingIndex !== null) {
        const updated = [...caseStudies]
        updated[editingIndex] = caseStudyForm
        setCaseStudies(updated)
      } else {
        setCaseStudies([...caseStudies, caseStudyForm])
      }
      
      await handleSave()
      setDialogOpen(false)
      setEditingIndex(null)
      setCaseStudyForm({ customerName: '', industry: '', problem: '', solution: '', results: '' })
    } catch {
      toast.error('Failed to save case study')
    } finally {
      setIsSaving(false)
    }
  }

  const sortedCaseStudies = [...caseStudies].sort((a, b) => {
    const aValue = sortBy === 'customer' ? a.customerName : a.industry
    const bValue = sortBy === 'customer' ? b.customerName : b.industry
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
  const totalCaseStudies = caseStudies.length
  const uniqueIndustries = new Set(caseStudies.map(cs => cs.industry)).size
  const avgResultsLength = caseStudies.length > 0 
    ? caseStudies.reduce((sum, cs) => sum + (cs.results?.length || 0), 0) / caseStudies.length 
    : 0

  return (
    <div className="flex-1 overflow-auto px-8 xl:px-12 2xl:px-16 py-6 bg-sidebar relative">
      <div className="max-w-[1600px] mx-auto space-y-8">
        {/* Header */}
        <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-palette-navy flex items-center gap-3">
                <Award className="h-6 w-6 text-green-600" />
                Customer Success Stories
              </h1>
              <p className="text-gray-600 mt-2">
                Manage your case studies and customer success stories.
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
                  <p className="text-sm text-gray-600 mb-1">Total Stories</p>
                  <p className="text-3xl font-bold text-palette-navy">{totalCaseStudies}</p>
                </div>
                <div className="p-3 bg-green-100 rounded-lg">
                  <Award className="h-6 w-6 text-green-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white border border-gray-200">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">Industries</p>
                  <p className="text-3xl font-bold text-palette-navy">{uniqueIndustries}</p>
                </div>
                <div className="p-3 bg-blue-100 rounded-lg">
                  <Award className="h-6 w-6 text-blue-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white border border-gray-200">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">Avg Results Length</p>
                  <p className="text-3xl font-bold text-palette-navy">{Math.round(avgResultsLength)}</p>
                </div>
                <div className="p-3 bg-purple-100 rounded-lg">
                  <Award className="h-6 w-6 text-purple-600" />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Case Studies Table */}
        <Card className="border-gray-200 bg-white shadow-sm overflow-hidden">
          <CardContent className="p-0">
            <div className="p-6 border-b border-gray-200 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-palette-navy">All Case Studies</h2>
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
                  Add Case Study
                </Button>
              </div>
            </div>
            <Table>
              <TableHeader>
                <TableRow className="border-b border-gray-200 bg-gradient-to-r from-gray-50 to-gray-50/80">
                  <TableHead 
                    className="w-[200px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                    onClick={() => handleSortChange('customer')}
                  >
                    <div className="flex items-center gap-2">
                      <span>Customer</span>
                      {getSortIcon('customer')}
                    </div>
                  </TableHead>
                  <TableHead 
                    className="w-[150px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                    onClick={() => handleSortChange('industry')}
                  >
                    <div className="flex items-center gap-2">
                      <span>Industry</span>
                      {getSortIcon('industry')}
                    </div>
                  </TableHead>
                  <TableHead className="px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">Problem</TableHead>
                  <TableHead className="px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">Solution</TableHead>
                  <TableHead className="px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">Results</TableHead>
                  <TableHead className="w-[150px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedCaseStudies.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-12 text-gray-500">
                      No case studies yet. Click &quot;Add Case Study&quot; to get started.
                    </TableCell>
                  </TableRow>
                ) : (
                  sortedCaseStudies.map((study, index) => {
                    const originalIndex = caseStudies.findIndex(cs => cs === study)
                    return (
                      <TableRow 
                        key={index}
                        className="border-b border-gray-100 hover:bg-gradient-to-r hover:from-blue-50/30 hover:to-purple-50/20 transition-all duration-200 group"
                      >
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm font-medium text-gray-900">
                            {study.customerName}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm text-gray-700">
                            {study.industry}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm text-gray-700 line-clamp-2 max-w-[200px]">
                            {study.problem || <span className="text-gray-400 italic">No problem</span>}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm text-gray-700 line-clamp-2 max-w-[200px]">
                            {study.solution || <span className="text-gray-400 italic">No solution</span>}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm text-gray-700 line-clamp-2 max-w-[200px]">
                            {study.results || <span className="text-gray-400 italic">No results</span>}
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
                              title="Edit Case Study"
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
                              title="Delete Case Study"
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
                {editingIndex !== null ? 'Edit Case Study' : 'Add Case Study'}
              </DialogTitle>
              <DialogDescription>
                {editingIndex !== null 
                  ? 'Update the case study information below.'
                  : 'Fill in the details to add a new customer success story.'}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Customer Name/Company *</Label>
                  <Input
                    value={caseStudyForm.customerName}
                    onChange={(e) => setCaseStudyForm({ ...caseStudyForm, customerName: e.target.value })}
                    placeholder="e.g., Acme Corp"
                  />
                </div>
                <div>
                  <Label>Industry *</Label>
                  <Input
                    value={caseStudyForm.industry}
                    onChange={(e) => setCaseStudyForm({ ...caseStudyForm, industry: e.target.value })}
                    placeholder="e.g., SaaS, Healthcare"
                  />
                </div>
              </div>
              <div>
                <Label>Problem They Faced *</Label>
                <Textarea
                  value={caseStudyForm.problem}
                  onChange={(e) => setCaseStudyForm({ ...caseStudyForm, problem: e.target.value })}
                  placeholder="Describe the challenge"
                  className="min-h-[80px]"
                />
              </div>
              <div>
                <Label>How You Solved It *</Label>
                <Textarea
                  value={caseStudyForm.solution}
                  onChange={(e) => setCaseStudyForm({ ...caseStudyForm, solution: e.target.value })}
                  placeholder="Describe your solution"
                  className="min-h-[80px]"
                />
              </div>
              <div>
                <Label>Results (with metrics) *</Label>
                <Textarea
                  value={caseStudyForm.results}
                  onChange={(e) => setCaseStudyForm({ ...caseStudyForm, results: e.target.value })}
                  placeholder="e.g., Reduced costs by 40%, Increased revenue by 25%"
                  className="min-h-[80px]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6">
              <Button variant="outline" onClick={() => {
                setDialogOpen(false)
                setEditingIndex(null)
                setCaseStudyForm({ customerName: '', industry: '', problem: '', solution: '', results: '' })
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

