"use client"

import React, { useState, useEffect, useMemo } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { DatabaseService } from '@/services/database-service'
import { BrandDNA, KnowledgeBase, ProductService, CaseStudy, BusinessMetric, RecentNews, ContentAsset } from '@/types/database'
import { toast } from 'sonner'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { BusinessContextForm } from '@/components/forms/brand-dna/business-context-form'
import { Card, CardContent } from '@/components/ui/card'
import { FiltersSearch } from '@/components/ui/filters-search'
import { PageHeader } from '@/components/ui/page-header'
import { Globe, Package, Award, TrendingUp, Newspaper, FileText, Database } from 'lucide-react'

// Provisional item types
interface ProvisionalProduct extends ProductService {
  _provisional?: boolean
  _provisionalId?: string
}

interface ProvisionalCaseStudy extends CaseStudy {
  _provisional?: boolean
  _provisionalId?: string
}

interface ProvisionalMetric extends BusinessMetric {
  _provisional?: boolean
  _provisionalId?: string
}

interface ProvisionalNews extends RecentNews {
  _provisional?: boolean
  _provisionalId?: string
}

interface ProvisionalAsset extends ContentAsset {
  _provisional?: boolean
  _provisionalId?: string
}

export default function KnowledgeBasePage() {
  const { currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  const [isLoading, setIsLoading] = useState(true)
  const [, setIsSaving] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [websiteUrl, setWebsiteUrl] = useState<string>('')
  
  // Business Context form data
  const [products, setProducts] = useState<ProductService[]>([])
  const [caseStudies, setCaseStudies] = useState<CaseStudy[]>([])
  const [metrics, setMetrics] = useState<BusinessMetric[]>([])
  const [recentNews, setRecentNews] = useState<RecentNews[]>([])
  const [contentAssets, setContentAssets] = useState<ContentAsset[]>([])

  // Provisional items (pending review)
  const [provisionalProducts, setProvisionalProducts] = useState<ProvisionalProduct[]>([])
  const [provisionalCaseStudies, setProvisionalCaseStudies] = useState<ProvisionalCaseStudy[]>([])
  const [provisionalMetrics, setProvisionalMetrics] = useState<ProvisionalMetric[]>([])
  const [provisionalNews, setProvisionalNews] = useState<ProvisionalNews[]>([])
  const [provisionalAssets, setProvisionalAssets] = useState<ProvisionalAsset[]>([])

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

      // Check for duplicates against both existing and provisional items
      const existingProductNames = new Set([
        ...products.map(p => p.name.toLowerCase()),
        ...provisionalProducts.map(p => p.name.toLowerCase())
      ])
      const existingCaseStudyNames = new Set([
        ...caseStudies.map(cs => cs.customerName.toLowerCase()),
        ...provisionalCaseStudies.map(cs => cs.customerName.toLowerCase())
      ])
      const existingMetrics = new Set([
        ...metrics.map(m => m.description.toLowerCase()),
        ...provisionalMetrics.map(m => m.description.toLowerCase())
      ])
      const existingNewsHeadlines = new Set([
        ...recentNews.map(n => n.headline.toLowerCase()),
        ...provisionalNews.map(n => n.headline.toLowerCase())
      ])
      const existingAssetTitles = new Set([
        ...contentAssets.map(a => a.title.toLowerCase()),
        ...provisionalAssets.map(a => a.title.toLowerCase())
      ])

      // Filter out duplicates and create provisional items
      const newProducts = extractedData.products
        .filter((p: ProductService) => !existingProductNames.has(p.name.toLowerCase()))
        .map((p: ProductService): ProvisionalProduct => ({
          ...p,
          _provisional: true,
          _provisionalId: `provisional-product-${Date.now()}-${Math.random()}`
        }))

      const newCaseStudies = extractedData.caseStudies
        .filter((cs: CaseStudy) => !existingCaseStudyNames.has(cs.customerName.toLowerCase()))
        .map((cs: CaseStudy): ProvisionalCaseStudy => ({
          ...cs,
          _provisional: true,
          _provisionalId: `provisional-casestudy-${Date.now()}-${Math.random()}`
        }))

      const newMetrics = extractedData.metrics
        .filter((m: BusinessMetric) => !existingMetrics.has(m.description.toLowerCase()))
        .map((m: BusinessMetric): ProvisionalMetric => ({
          ...m,
          _provisional: true,
          _provisionalId: `provisional-metric-${Date.now()}-${Math.random()}`
        }))

      const newNews = extractedData.recentNews
        .filter((n: RecentNews) => !existingNewsHeadlines.has(n.headline.toLowerCase()))
        .map((n: RecentNews): ProvisionalNews => ({
          ...n,
          _provisional: true,
          _provisionalId: `provisional-news-${Date.now()}-${Math.random()}`
        }))

      const newAssets = extractedData.contentAssets
        .filter((a: ContentAsset) => !existingAssetTitles.has(a.title.toLowerCase()))
        .map((a: ContentAsset): ProvisionalAsset => ({
          ...a,
          _provisional: true,
          _provisionalId: `provisional-asset-${Date.now()}-${Math.random()}`
        }))

      // Add to provisional lists
      if (newProducts.length > 0) {
        setProvisionalProducts([...newProducts, ...provisionalProducts])
      }
      if (newCaseStudies.length > 0) {
        setProvisionalCaseStudies([...newCaseStudies, ...provisionalCaseStudies])
      }
      if (newMetrics.length > 0) {
        setProvisionalMetrics([...newMetrics, ...provisionalMetrics])
      }
      if (newNews.length > 0) {
        setProvisionalNews([...newNews, ...provisionalNews])
      }
      if (newAssets.length > 0) {
        setProvisionalAssets([...newAssets, ...provisionalAssets])
      }

      const totalNew = newProducts.length + newCaseStudies.length + newMetrics.length + newNews.length + newAssets.length
      if (totalNew > 0) {
        toast.success(`Found ${totalNew} new item${totalNew > 1 ? 's' : ''}. Review and accept them in the table below.`)
      } else {
        toast.info('All items from your website already exist in your knowledge base')
      }
    } catch (error) {
      console.error('Error syncing knowledge base:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to sync knowledge base')
    } finally {
      setIsSyncing(false)
    }
  }

  // Accept provisional items
  const handleAcceptProvisional = async (
    type: 'product' | 'caseStudy' | 'metric' | 'news' | 'asset',
    provisionalId: string
  ) => {
    try {
      if (type === 'product') {
        const item = provisionalProducts.find(p => p._provisionalId === provisionalId)
        if (!item) return

        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { _provisional, _provisionalId, ...cleanItem } = item
        const updatedProducts = [cleanItem, ...products]
        setProducts(updatedProducts)
        setProvisionalProducts(provisionalProducts.filter(p => p._provisionalId !== provisionalId))
        await handleSave(true)
        toast.success(`Added "${cleanItem.name}" to your products`)
      } else if (type === 'caseStudy') {
        const item = provisionalCaseStudies.find(cs => cs._provisionalId === provisionalId)
        if (!item) return

        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { _provisional, _provisionalId, ...cleanItem } = item
        const updatedCaseStudies = [cleanItem, ...caseStudies]
        setCaseStudies(updatedCaseStudies)
        setProvisionalCaseStudies(provisionalCaseStudies.filter(cs => cs._provisionalId !== provisionalId))
        await handleSave(true)
        toast.success(`Added "${cleanItem.customerName}" to your case studies`)
      } else if (type === 'metric') {
        const item = provisionalMetrics.find(m => m._provisionalId === provisionalId)
        if (!item) return

        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { _provisional, _provisionalId, ...cleanItem } = item
        const updatedMetrics = [cleanItem, ...metrics]
        setMetrics(updatedMetrics)
        setProvisionalMetrics(provisionalMetrics.filter(m => m._provisionalId !== provisionalId))
        await handleSave(true)
        toast.success('Added metric to your knowledge base')
      } else if (type === 'news') {
        const item = provisionalNews.find(n => n._provisionalId === provisionalId)
        if (!item) return

        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { _provisional, _provisionalId, ...cleanItem } = item
        const updatedNews = [cleanItem, ...recentNews]
        setRecentNews(updatedNews)
        setProvisionalNews(provisionalNews.filter(n => n._provisionalId !== provisionalId))
        await handleSave(true)
        toast.success(`Added "${cleanItem.headline}" to your news`)
      } else if (type === 'asset') {
        const item = provisionalAssets.find(a => a._provisionalId === provisionalId)
        if (!item) return

        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { _provisional, _provisionalId, ...cleanItem } = item
        const updatedAssets = [cleanItem, ...contentAssets]
        setContentAssets(updatedAssets)
        setProvisionalAssets(provisionalAssets.filter(a => a._provisionalId !== provisionalId))
        await handleSave(true)
        toast.success(`Added "${cleanItem.title}" to your content assets`)
      }
    } catch (error) {
      console.error('Error accepting provisional item:', error)
      toast.error('Failed to add item')
    }
  }

  // Discard provisional items
  const handleDiscardProvisional = (
    type: 'product' | 'caseStudy' | 'metric' | 'news' | 'asset',
    provisionalId: string
  ) => {
    if (type === 'product') {
      const item = provisionalProducts.find(p => p._provisionalId === provisionalId)
      setProvisionalProducts(provisionalProducts.filter(p => p._provisionalId !== provisionalId))
      if (item) toast.success(`Discarded "${item.name}"`)
    } else if (type === 'caseStudy') {
      const item = provisionalCaseStudies.find(cs => cs._provisionalId === provisionalId)
      setProvisionalCaseStudies(provisionalCaseStudies.filter(cs => cs._provisionalId !== provisionalId))
      if (item) toast.success(`Discarded "${item.customerName}"`)
    } else if (type === 'metric') {
      const item = provisionalMetrics.find(m => m._provisionalId === provisionalId)
      setProvisionalMetrics(provisionalMetrics.filter(m => m._provisionalId !== provisionalId))
      if (item) toast.success('Discarded metric')
    } else if (type === 'news') {
      const item = provisionalNews.find(n => n._provisionalId === provisionalId)
      setProvisionalNews(provisionalNews.filter(n => n._provisionalId !== provisionalId))
      if (item) toast.success(`Discarded "${item.headline}"`)
    } else if (type === 'asset') {
      const item = provisionalAssets.find(a => a._provisionalId === provisionalId)
      setProvisionalAssets(provisionalAssets.filter(a => a._provisionalId !== provisionalId))
      if (item) toast.success(`Discarded "${item.title}"`)
    }
  }

  // Save knowledge base data to knowledge_base collection
  const handleSave = async (suppressToast?: boolean) => {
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

      if (!suppressToast) {
        toast.success('Knowledge base saved successfully!')
      }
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
          provisionalProducts={provisionalProducts}
          provisionalCaseStudies={provisionalCaseStudies}
          provisionalMetrics={provisionalMetrics}
          provisionalNews={provisionalNews}
          provisionalAssets={provisionalAssets}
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
          onAcceptProvisional={handleAcceptProvisional}
          onDiscardProvisional={handleDiscardProvisional}
          onSave={handleSave}
          searchQuery={searchQuery}
          typeFilter={typeFilter}
          sortBy={sortBy}
          sortOrder={sortOrder}
          onSyncFromWebsite={websiteUrl ? handleSyncFromWebsite : undefined}
          isSyncing={isSyncing}
        />
      </div>
    </div>
  )
}

