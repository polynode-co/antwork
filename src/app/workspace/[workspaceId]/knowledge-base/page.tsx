"use client"

import React, { useState, useEffect, useMemo } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { DatabaseService } from '@/services/database-service'
import { BrandDNA, KnowledgeBase, ProductService, CaseStudy, BusinessMetric, RecentNews, ContentAsset } from '@/types/database'
import { toast } from 'sonner'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { BusinessContextForm } from '@/components/forms/brand-dna/business-context-form'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { FiltersSearch } from '@/components/ui/filters-search'
import { PageHeader } from '@/components/ui/page-header'
import { Globe, Package, Award, TrendingUp, Newspaper, FileText, Database } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

export default function KnowledgeBasePage() {
  const { currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  const [isLoading, setIsLoading] = useState(true)
  const [, setIsSaving] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [syncPreviewOpen, setSyncPreviewOpen] = useState(false)
  const [syncPreviewData, setSyncPreviewData] = useState<{
    products: ProductService[]
    caseStudies: CaseStudy[]
    metrics: BusinessMetric[]
    recentNews: RecentNews[]
    contentAssets: ContentAsset[]
  } | null>(null)
  const [websiteUrl, setWebsiteUrl] = useState<string>('')
  
  // Business Context form data
  const [products, setProducts] = useState<ProductService[]>([])
  const [caseStudies, setCaseStudies] = useState<CaseStudy[]>([])
  const [metrics, setMetrics] = useState<BusinessMetric[]>([])
  const [recentNews, setRecentNews] = useState<RecentNews[]>([])
  const [contentAssets, setContentAssets] = useState<ContentAsset[]>([])

  // Filter state
  const [searchQuery, setSearchQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<string[]>([])
  const [sortBy, setSortBy] = useState<'type' | 'title' | 'date'>('type')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc')

  // Load knowledge base data from knowledge_base collection
  useEffect(() => {
    const loadKnowledgeBase = async () => {
      if (!currentWorkspace) return
      
      setIsLoading(true)
      try {
        // Load website URL from brand_dna (still stored there)
        try {
          const brandDnaDoc = await DatabaseService.getDoc(
            `brand_dna/${currentWorkspace.id}`
          )
          
          if (brandDnaDoc.exists()) {
            const brandDna = brandDnaDoc.data() as BrandDNA
            if (brandDna.brandIdentity?.website) {
              setWebsiteUrl(brandDna.brandIdentity.website)
            }
          }
        } catch (error) {
          // Brand DNA might not exist yet, that's okay
          console.warn('Could not load brand DNA (this is okay if it doesn\'t exist yet):', error)
        }

        // Load knowledge base data from knowledge_base collection
        // It's normal for this document not to exist yet - no error if missing
        try {
          const kbDoc = await DatabaseService.getDoc(
            `knowledge_base/${currentWorkspace.id}`
          )
          
          if (kbDoc.exists()) {
            const kb = kbDoc.data() as KnowledgeBase
            setProducts(Array.isArray(kb.products) ? kb.products : [])
            setCaseStudies(Array.isArray(kb.caseStudies) ? kb.caseStudies : [])
            setMetrics(Array.isArray(kb.metrics) ? kb.metrics : [])
            setRecentNews(Array.isArray(kb.recentNews) ? kb.recentNews : [])
            setContentAssets(Array.isArray(kb.contentAssets) ? kb.contentAssets : [])
          }
          // If document doesn't exist, that's fine - just start with empty arrays
        } catch (error) {
          // Only log actual errors (permissions, network, etc.), not missing documents
          console.error('Error loading knowledge base:', error)
          // Check if it's a permission error vs missing document
          if (error instanceof Error && error.message.includes('permission')) {
            toast.error('Permission denied: Unable to access knowledge base')
          } else {
            // For other errors, show a warning but don't block the UI
            console.warn('Could not load knowledge base (will start with empty data):', error)
          }
        }
      } catch (error) {
        // Catch-all for unexpected errors
        console.error('Unexpected error loading knowledge base:', error)
        // Don't show error toast - missing data is handled gracefully
      } finally {
        setIsLoading(false)
      }
    }

    loadKnowledgeBase()
  }, [currentWorkspace])

  // Sync knowledge base from website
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
        throw new Error(errorData.error || 'Failed to sync knowledge base')
      }

      const result = await response.json()
      const extractedData = result.data

      // Show preview dialog
      setSyncPreviewData(extractedData)
      setSyncPreviewOpen(true)
      
      toast.success(`Found ${extractedData.products.length} products, ${extractedData.caseStudies.length} case studies, ${extractedData.metrics.length} metrics, ${extractedData.recentNews.length} news items, and ${extractedData.contentAssets.length} assets`)
    } catch (error) {
      console.error('Error syncing knowledge base:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to sync knowledge base')
    } finally {
      setIsSyncing(false)
    }
  }

  // Apply synced data and auto-save to knowledge_base collection
  const handleApplySyncData = async () => {
    if (!syncPreviewData || !currentWorkspace) return

    setIsSaving(true)
    try {
      // Merge with existing data (don't overwrite, add new items)
      const existingProductNames = new Set(products.map(p => p.name.toLowerCase()))
      const existingCaseStudyNames = new Set(caseStudies.map(cs => cs.customerName.toLowerCase()))
      const existingMetrics = new Set(metrics.map(m => m.description.toLowerCase()))
      const existingNewsHeadlines = new Set(recentNews.map(n => n.headline.toLowerCase()))
      const existingAssetTitles = new Set(contentAssets.map(a => a.title.toLowerCase()))

      const newProducts = syncPreviewData.products.filter(p => !existingProductNames.has(p.name.toLowerCase()))
      const newCaseStudies = syncPreviewData.caseStudies.filter(cs => !existingCaseStudyNames.has(cs.customerName.toLowerCase()))
      const newMetrics = syncPreviewData.metrics.filter(m => !existingMetrics.has(m.description.toLowerCase()))
      const newNews = syncPreviewData.recentNews.filter(n => !existingNewsHeadlines.has(n.headline.toLowerCase()))
      const newAssets = syncPreviewData.contentAssets.filter(a => !existingAssetTitles.has(a.title.toLowerCase()))

      // Update state
      const updatedProducts = [...products, ...newProducts]
      const updatedCaseStudies = [...caseStudies, ...newCaseStudies]
      const updatedMetrics = [...metrics, ...newMetrics]
      const updatedNews = [...recentNews, ...newNews]
      const updatedAssets = [...contentAssets, ...newAssets]

      setProducts(updatedProducts)
      setCaseStudies(updatedCaseStudies)
      setMetrics(updatedMetrics)
      setRecentNews(updatedNews)
      setContentAssets(updatedAssets)

      // Auto-save to knowledge_base collection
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

      // Update knowledge base fields with merged data
      if (updatedProducts.length > 0) kb.products = updatedProducts
      else delete kb.products
      
      if (updatedCaseStudies.length > 0) kb.caseStudies = updatedCaseStudies
      else delete kb.caseStudies
      
      if (updatedMetrics.length > 0) kb.metrics = updatedMetrics
      else delete kb.metrics
      
      if (updatedNews.length > 0) kb.recentNews = updatedNews
      else delete kb.recentNews
      
      if (updatedAssets.length > 0) kb.contentAssets = updatedAssets
      else delete kb.contentAssets

      // Save to knowledge_base collection
      await DatabaseService.setDoc(
        `knowledge_base/${currentWorkspace.id}`,
        kb as unknown as Record<string, unknown>
      )

      setSyncPreviewOpen(false)
      setSyncPreviewData(null)
      
      toast.success(`Added and saved ${newProducts.length} products, ${newCaseStudies.length} case studies, ${newMetrics.length} metrics, ${newNews.length} news items, and ${newAssets.length} assets`)
    } catch (error) {
      console.error('Error applying sync data:', error)
      toast.error('Failed to save synced data')
    } finally {
      setIsSaving(false)
    }
  }

  // Save knowledge base data to knowledge_base collection
  const handleSave = async () => {
    if (!currentWorkspace) return

    setIsSaving(true)
    try {
      // Load existing knowledge base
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

      // Update knowledge base fields
      if (products.length > 0) kb.products = products
      else delete kb.products
      
      if (caseStudies.length > 0) kb.caseStudies = caseStudies
      else delete kb.caseStudies
      
      if (metrics.length > 0) kb.metrics = metrics
      else delete kb.metrics
      
      if (recentNews.length > 0) kb.recentNews = recentNews
      else delete kb.recentNews
      
      if (contentAssets.length > 0) kb.contentAssets = contentAssets
      else delete kb.contentAssets

      // Save to knowledge_base collection
      await DatabaseService.setDoc(
        `knowledge_base/${currentWorkspace.id}`,
        kb as unknown as Record<string, unknown>
      )

      toast.success('Knowledge base saved successfully!')
    } catch (error) {
      console.error('Error saving knowledge base:', error)
      toast.error('Failed to save knowledge base')
    } finally {
      setIsSaving(false)
    }
  }

  // Calculate statistics
  const totalEntries = useMemo(() => {
    return products.length + caseStudies.length + metrics.length + recentNews.length + contentAssets.length
  }, [products, caseStudies, metrics, recentNews, contentAssets])

  if (!currentWorkspace || isLoading) {
    return <BrandedLoading variant="inline" />
  }

  return (
    <div className="flex-1 overflow-auto bg-palette-cream">
      <div className="max-w-[1600px] mx-auto py-4 sm:py-6 md:py-8">
        {/* Header */}
        <PageHeader
          title="Knowledge Base"
          subtitle="Manage your business context data used for AI content generation. Add products, customer stories, metrics, and more to ground your content in real business data."
          icon={Database}
        />

        {!websiteUrl && (
          <div className="mb-6 p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
            <div className="flex items-start gap-2">
              <Globe className="h-5 w-5 text-yellow-600 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-yellow-800">Website URL Required</p>
                <p className="text-sm text-yellow-700 mt-1">
                  Add your website URL in Brand DNA settings to enable automatic syncing of knowledge base data.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Scorecards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
          <Card className="bg-white border border-gray-200">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">Total Entries</p>
                  <p className="text-3xl font-bold text-palette-navy">{totalEntries}</p>
                </div>
                <div className="p-3 bg-blue-100 rounded-lg">
                  <Database className="h-6 w-6 text-blue-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white border border-gray-200">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">Products</p>
                  <p className="text-3xl font-bold text-palette-navy">{products.length}</p>
                </div>
                <div className="p-3 bg-blue-100 rounded-lg">
                  <Package className="h-6 w-6 text-blue-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white border border-gray-200">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">Case Studies</p>
                  <p className="text-3xl font-bold text-palette-navy">{caseStudies.length}</p>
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
                  <p className="text-sm text-gray-600 mb-1">Metrics</p>
                  <p className="text-3xl font-bold text-palette-navy">{metrics.length}</p>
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
                  <p className="text-sm text-gray-600 mb-1">News Items</p>
                  <p className="text-3xl font-bold text-palette-navy">{recentNews.length}</p>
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
                  <p className="text-sm text-gray-600 mb-1">Content Assets</p>
                  <p className="text-3xl font-bold text-palette-navy">{contentAssets.length}</p>
                </div>
                <div className="p-3 bg-indigo-100 rounded-lg">
                  <FileText className="h-6 w-6 text-indigo-600" />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Filters */}
        <FiltersSearch
          searchPlaceholder="Search entries by name, description, or content..."
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          customFilters={[
            {
              label: 'Type',
              options: [
                { value: 'product', label: 'Product/Service' },
                { value: 'caseStudy', label: 'Case Study' },
                { value: 'metric', label: 'Metric' },
                { value: 'news', label: 'News' },
                { value: 'asset', label: 'Content Asset' },
              ],
              selected: typeFilter,
              onSelectionChange: setTypeFilter,
            },
          ]}
          sortOptions={[
            { value: 'type-asc', label: 'Type (A-Z)' },
            { value: 'type-desc', label: 'Type (Z-A)' },
            { value: 'title-asc', label: 'Title (A-Z)' },
            { value: 'title-desc', label: 'Title (Z-A)' },
            { value: 'date-asc', label: 'Date (Oldest)' },
            { value: 'date-desc', label: 'Date (Newest)' },
          ]}
          sortValue={`${sortBy}-${sortOrder}`}
          onSortChange={(value) => {
            const [field, order] = value.split('-')
            setSortBy(field as 'type' | 'title' | 'date')
            setSortOrder(order as 'asc' | 'desc')
          }}
        />

        {/* Business Context Form */}
        <BusinessContextForm
          products={products}
          caseStudies={caseStudies}
          metrics={metrics}
          recentNews={recentNews}
          contentAssets={contentAssets}
          onProductsChange={(newProducts) => {
            setProducts(newProducts)
          }}
          onCaseStudiesChange={(newCaseStudies) => {
            setCaseStudies(newCaseStudies)
          }}
          onMetricsChange={(newMetrics) => {
            setMetrics(newMetrics)
          }}
          onRecentNewsChange={(newNews) => {
            setRecentNews(newNews)
          }}
          onContentAssetsChange={(newAssets) => {
            setContentAssets(newAssets)
          }}
          onSave={handleSave}
          searchQuery={searchQuery}
          typeFilter={typeFilter}
          sortBy={sortBy}
          sortOrder={sortOrder}
          onSyncFromWebsite={websiteUrl ? handleSyncFromWebsite : undefined}
          isSyncing={isSyncing}
        />

        {/* Sync Preview Dialog */}
        <Dialog open={syncPreviewOpen} onOpenChange={setSyncPreviewOpen}>
          <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Review Synced Data</DialogTitle>
              <DialogDescription>
                Review the data extracted from your website. New items will be added to your existing knowledge base.
              </DialogDescription>
            </DialogHeader>
            {syncPreviewData && (
              <div className="space-y-6 mt-4">
                <div>
                  <h3 className="font-semibold text-sm mb-2">Products ({syncPreviewData.products.length})</h3>
                  {syncPreviewData.products.length > 0 ? (
                    <div className="space-y-2 max-h-32 overflow-y-auto">
                      {syncPreviewData.products.slice(0, 5).map((p, idx) => (
                        <div key={idx} className="text-sm text-gray-700 p-2 bg-gray-50 rounded">
                          <span className="font-medium">{p.name}</span>
                          {p.description && <span className="text-gray-500 ml-2">- {p.description.substring(0, 50)}...</span>}
                        </div>
                      ))}
                      {syncPreviewData.products.length > 5 && (
                        <p className="text-xs text-gray-500">+{syncPreviewData.products.length - 5} more</p>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-500">No products found</p>
                  )}
                </div>

                <div>
                  <h3 className="font-semibold text-sm mb-2">Case Studies ({syncPreviewData.caseStudies.length})</h3>
                  {syncPreviewData.caseStudies.length > 0 ? (
                    <div className="space-y-2 max-h-32 overflow-y-auto">
                      {syncPreviewData.caseStudies.slice(0, 5).map((cs, idx) => (
                        <div key={idx} className="text-sm text-gray-700 p-2 bg-gray-50 rounded">
                          <span className="font-medium">{cs.customerName}</span>
                          {cs.industry && <span className="text-gray-500 ml-2">- {cs.industry}</span>}
                        </div>
                      ))}
                      {syncPreviewData.caseStudies.length > 5 && (
                        <p className="text-xs text-gray-500">+{syncPreviewData.caseStudies.length - 5} more</p>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-500">No case studies found</p>
                  )}
                </div>

                <div>
                  <h3 className="font-semibold text-sm mb-2">Metrics ({syncPreviewData.metrics.length})</h3>
                  {syncPreviewData.metrics.length > 0 ? (
                    <div className="space-y-2 max-h-32 overflow-y-auto">
                      {syncPreviewData.metrics.slice(0, 5).map((m, idx) => (
                        <div key={idx} className="text-sm text-gray-700 p-2 bg-gray-50 rounded">
                          {m.description}
                        </div>
                      ))}
                      {syncPreviewData.metrics.length > 5 && (
                        <p className="text-xs text-gray-500">+{syncPreviewData.metrics.length - 5} more</p>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-500">No metrics found</p>
                  )}
                </div>

                <div>
                  <h3 className="font-semibold text-sm mb-2">News ({syncPreviewData.recentNews.length})</h3>
                  {syncPreviewData.recentNews.length > 0 ? (
                    <div className="space-y-2 max-h-32 overflow-y-auto">
                      {syncPreviewData.recentNews.slice(0, 5).map((n, idx) => (
                        <div key={idx} className="text-sm text-gray-700 p-2 bg-gray-50 rounded">
                          <span className="font-medium">{n.headline}</span>
                        </div>
                      ))}
                      {syncPreviewData.recentNews.length > 5 && (
                        <p className="text-xs text-gray-500">+{syncPreviewData.recentNews.length - 5} more</p>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-500">No news found</p>
                  )}
                </div>

                <div>
                  <h3 className="font-semibold text-sm mb-2">Content Assets ({syncPreviewData.contentAssets.length})</h3>
                  {syncPreviewData.contentAssets.length > 0 ? (
                    <div className="space-y-2 max-h-32 overflow-y-auto">
                      {syncPreviewData.contentAssets.slice(0, 5).map((a, idx) => (
                        <div key={idx} className="text-sm text-gray-700 p-2 bg-gray-50 rounded">
                          <span className="font-medium">{a.title}</span>
                          <span className="text-gray-500 ml-2">({a.type})</span>
                        </div>
                      ))}
                      {syncPreviewData.contentAssets.length > 5 && (
                        <p className="text-xs text-gray-500">+{syncPreviewData.contentAssets.length - 5} more</p>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-500">No assets found</p>
                  )}
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2 mt-6">
              <Button variant="outline" onClick={() => {
                setSyncPreviewOpen(false)
                setSyncPreviewData(null)
              }}>
                Cancel
              </Button>
              <Button onClick={handleApplySyncData}>
                Apply Changes
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  )
}

