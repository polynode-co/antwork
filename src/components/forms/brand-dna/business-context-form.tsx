"use client"

import React, { useState, useMemo, useEffect } from 'react'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { ProductService, CaseStudy, BusinessMetric, RecentNews, ContentAsset } from '@/types/database'
import { Plus, Package, Award, TrendingUp, Newspaper, FileText, Edit, Trash2, ArrowLeft, ArrowUp, ArrowDown, ArrowUpDown, RefreshCw, Check, X, Filter } from 'lucide-react'
import { toast } from 'sonner'

type EntryType = 'product' | 'caseStudy' | 'metric' | 'news' | 'asset'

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

interface UnifiedEntry {
  id: string
  type: EntryType
  data: ProductService | CaseStudy | BusinessMetric | RecentNews | ContentAsset
  originalIndex: number
  isProvisional?: boolean
  provisionalId?: string
}

interface BusinessContextFormProps {
  products: ProductService[]
  caseStudies: CaseStudy[]
  metrics: BusinessMetric[]
  recentNews: RecentNews[]
  contentAssets: ContentAsset[]
  provisionalProducts?: ProvisionalProduct[]
  provisionalCaseStudies?: ProvisionalCaseStudy[]
  provisionalMetrics?: ProvisionalMetric[]
  provisionalNews?: ProvisionalNews[]
  provisionalAssets?: ProvisionalAsset[]
  onProductsChange: (products: ProductService[]) => void
  onCaseStudiesChange: (caseStudies: CaseStudy[]) => void
  onMetricsChange: (metrics: BusinessMetric[]) => void
  onRecentNewsChange: (news: RecentNews[]) => void
  onContentAssetsChange: (assets: ContentAsset[]) => void
  onAcceptProvisional?: (type: EntryType, provisionalId: string) => Promise<void>
  onDiscardProvisional?: (type: EntryType, provisionalId: string) => void
  onSave?: (suppressToast?: boolean) => Promise<void>
  searchQuery?: string
  typeFilter?: string[]
  sortBy?: 'type' | 'title' | 'date'
  sortOrder?: 'asc' | 'desc'
  onTypeFilterChange?: (filters: string[]) => void
  onSortChange?: (sortBy: 'type' | 'title' | 'date', sortOrder: 'asc' | 'desc') => void
  onSyncFromWebsite?: () => void
  isSyncing?: boolean
}

type SortColumn = 'type' | 'title' | 'date'
type SortOrder = 'asc' | 'desc'

export function BusinessContextForm({
  products,
  caseStudies,
  metrics,
  recentNews,
  contentAssets,
  provisionalProducts = [],
  provisionalCaseStudies = [],
  provisionalMetrics = [],
  provisionalNews = [],
  provisionalAssets = [],
  onProductsChange,
  onCaseStudiesChange,
  onMetricsChange,
  onRecentNewsChange,
  onContentAssetsChange,
  onAcceptProvisional,
  onDiscardProvisional,
  onSave,
  searchQuery = '',
  typeFilter = [],
  sortBy: externalSortBy,
  sortOrder: externalSortOrder,
  onTypeFilterChange,
  onSortChange,
  onSyncFromWebsite,
  isSyncing = false,
}: BusinessContextFormProps) {
  const [dialogOpen, setDialogOpen] = useState(false)
  const [selectedType, setSelectedType] = useState<EntryType | null>(null)
  const [editingIndex, setEditingIndex] = useState<{ type: EntryType; index: number } | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [sortBy, setSortBy] = useState<SortColumn>(externalSortBy || 'type')
  const [sortOrder, setSortOrder] = useState<SortOrder>(externalSortOrder || 'asc')

  // Sync external sort props
  useEffect(() => {
    if (externalSortBy !== undefined) {
      setSortBy(externalSortBy)
    }
  }, [externalSortBy])

  useEffect(() => {
    if (externalSortOrder !== undefined) {
      setSortOrder(externalSortOrder)
    }
  }, [externalSortOrder])

  // Form states
  const [productForm, setProductForm] = useState<ProductService>({ name: '', description: '', keyFeatures: [], benefits: [] })
  const [caseStudyForm, setCaseStudyForm] = useState<CaseStudy>({ customerName: '', industry: '', problem: '', solution: '', results: '' })
  const [metricForm, setMetricForm] = useState<BusinessMetric>({ description: '' })
  const [newsForm, setNewsForm] = useState<RecentNews>({ date: '', headline: '', details: '' })
  const [assetForm, setAssetForm] = useState<ContentAsset>({ type: 'blog', title: '', summary: '' })

  const handleOpenAddDialog = () => {
    setSelectedType(null)
    setEditingIndex(null)
    resetForms()
    setDialogOpen(true)
  }

  const handleOpenEditDialog = (type: EntryType, index: number) => {
    setSelectedType(type)
    setEditingIndex({ type, index })
    
    if (type === 'product') {
      setProductForm(products[index])
    } else if (type === 'caseStudy') {
      setCaseStudyForm(caseStudies[index])
    } else if (type === 'metric') {
      setMetricForm(metrics[index])
    } else if (type === 'news') {
      setNewsForm(recentNews[index])
    } else if (type === 'asset') {
      setAssetForm(contentAssets[index])
    }
    
    setDialogOpen(true)
  }

  const resetForms = () => {
    setProductForm({ name: '', description: '', keyFeatures: [], benefits: [] })
    setCaseStudyForm({ customerName: '', industry: '', problem: '', solution: '', results: '' })
    setMetricForm({ description: '' })
    setNewsForm({ date: '', headline: '', details: '' })
    setAssetForm({ type: 'blog', title: '', summary: '' })
  }

  const validateAndSave = async () => {
    if (!selectedType) return

    // Validate based on type
    let isValid = true
    if (selectedType === 'product') {
      if (!productForm.name || !productForm.description) {
        toast.error('Please fill in Name and Description')
        isValid = false
      }
    } else if (selectedType === 'caseStudy') {
      if (!caseStudyForm.customerName || !caseStudyForm.industry || !caseStudyForm.problem || !caseStudyForm.solution || !caseStudyForm.results) {
        toast.error('Please fill in all required fields')
        isValid = false
      }
    } else if (selectedType === 'metric') {
      if (!metricForm.description) {
        toast.error('Please enter a metric description')
        isValid = false
      }
    } else if (selectedType === 'news') {
      if (!newsForm.headline || !newsForm.details) {
        toast.error('Please fill in Headline and Details')
        isValid = false
      }
    } else if (selectedType === 'asset') {
      if (!assetForm.title || !assetForm.summary) {
        toast.error('Please fill in Title and Summary')
        isValid = false
      }
    }

    if (!isValid) return

    setIsSaving(true)
    try {
      // Update the appropriate array
      if (selectedType === 'product') {
        if (editingIndex && editingIndex.type === 'product') {
          const updated = [...products]
          updated[editingIndex.index] = productForm
          onProductsChange(updated)
        } else {
          onProductsChange([...products, productForm])
        }
      } else if (selectedType === 'caseStudy') {
        if (editingIndex && editingIndex.type === 'caseStudy') {
          const updated = [...caseStudies]
          updated[editingIndex.index] = caseStudyForm
          onCaseStudiesChange(updated)
        } else {
          onCaseStudiesChange([...caseStudies, caseStudyForm])
        }
      } else if (selectedType === 'metric') {
        if (editingIndex && editingIndex.type === 'metric') {
          const updated = [...metrics]
          updated[editingIndex.index] = metricForm
          onMetricsChange(updated)
        } else {
          onMetricsChange([...metrics, metricForm])
        }
      } else if (selectedType === 'news') {
        if (editingIndex && editingIndex.type === 'news') {
          const updated = [...recentNews]
          updated[editingIndex.index] = newsForm
          onRecentNewsChange(updated)
        } else {
          onRecentNewsChange([...recentNews, newsForm])
        }
      } else if (selectedType === 'asset') {
        if (editingIndex && editingIndex.type === 'asset') {
          const updated = [...contentAssets]
          updated[editingIndex.index] = assetForm
          onContentAssetsChange(updated)
        } else {
          onContentAssetsChange([...contentAssets, assetForm])
        }
      }

      // Save to database if onSave is provided
      if (onSave) {
        await onSave()
      }

      toast.success(`${editingIndex ? 'Updated' : 'Added'} ${selectedType === 'product' ? 'product' : selectedType === 'caseStudy' ? 'case study' : selectedType === 'metric' ? 'metric' : selectedType === 'news' ? 'news item' : 'asset'} successfully!`)
      setDialogOpen(false)
      resetForms()
      setSelectedType(null)
      setEditingIndex(null)
    } catch {
      toast.error('Failed to save entry')
    } finally {
      setIsSaving(false)
    }
  }

  const handleDelete = async (type: EntryType, index: number) => {
    if (!confirm('Are you sure you want to delete this entry?')) return

    try {
      if (type === 'product') {
        onProductsChange(products.filter((_, i) => i !== index))
      } else if (type === 'caseStudy') {
        onCaseStudiesChange(caseStudies.filter((_, i) => i !== index))
      } else if (type === 'metric') {
        onMetricsChange(metrics.filter((_, i) => i !== index))
      } else if (type === 'news') {
        onRecentNewsChange(recentNews.filter((_, i) => i !== index))
      } else if (type === 'asset') {
        onContentAssetsChange(contentAssets.filter((_, i) => i !== index))
      }

      if (onSave) {
        await onSave(true) // Suppress toast on delete
      }
      toast.success('Entry deleted successfully')
    } catch {
      toast.error('Failed to delete entry')
    }
  }

  const renderTypeSelection = () => (
    <div className="space-y-4">
      <DialogDescription>Choose the type of entry you want to add</DialogDescription>
      <div className="grid grid-cols-1 gap-3">
        <Button
          variant="outline"
          onClick={() => setSelectedType('product')}
          className="h-auto p-4 justify-start"
        >
          <Package className="h-5 w-5 mr-3 text-blue-600" />
          <div className="text-left">
            <div className="font-semibold">Product/Service</div>
            <div className="text-xs text-gray-500">Add a product or service offering</div>
          </div>
        </Button>
        <Button
          variant="outline"
          onClick={() => setSelectedType('caseStudy')}
          className="h-auto p-4 justify-start"
        >
          <Award className="h-5 w-5 mr-3 text-green-600" />
          <div className="text-left">
            <div className="font-semibold">Customer Success Story</div>
            <div className="text-xs text-gray-500">Add a case study or customer story</div>
          </div>
        </Button>
        <Button
          variant="outline"
          onClick={() => setSelectedType('metric')}
          className="h-auto p-4 justify-start"
        >
          <TrendingUp className="h-5 w-5 mr-3 text-purple-600" />
          <div className="text-left">
            <div className="font-semibold">Metric/Statistic</div>
            <div className="text-xs text-gray-500">Add a key metric or statistic</div>
          </div>
        </Button>
        <Button
          variant="outline"
          onClick={() => setSelectedType('news')}
          className="h-auto p-4 justify-start"
        >
          <Newspaper className="h-5 w-5 mr-3 text-orange-600" />
          <div className="text-left">
            <div className="font-semibold">News/Milestone</div>
            <div className="text-xs text-gray-500">Add company news or milestone</div>
          </div>
        </Button>
        <Button
          variant="outline"
          onClick={() => setSelectedType('asset')}
          className="h-auto p-4 justify-start"
        >
          <FileText className="h-5 w-5 mr-3 text-indigo-600" />
          <div className="text-left">
            <div className="font-semibold">Content Asset</div>
            <div className="text-xs text-gray-500">Add a blog post, video, or other content</div>
          </div>
        </Button>
      </div>
    </div>
  )

  const renderProductForm = () => (
    <div className="space-y-4">
      <div>
        <Label>Name *</Label>
        <Input
          value={productForm.name}
          onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
          placeholder="e.g., Enterprise CRM Platform"
        />
      </div>
      <div>
        <Label>Description *</Label>
        <Textarea
          value={productForm.description}
          onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
          placeholder="Brief description"
          className="min-h-[80px]"
        />
      </div>
      <div>
        <Label>Key Features (comma-separated)</Label>
        <Input
          value={Array.isArray(productForm.keyFeatures) ? productForm.keyFeatures.join(', ') : productForm.keyFeatures || ''}
          onChange={(e) => setProductForm({ ...productForm, keyFeatures: e.target.value.split(',').map(f => f.trim()).filter(f => f) })}
          placeholder="e.g., Real-time analytics, AI-powered insights"
        />
      </div>
      <div>
        <Label>Benefits (comma-separated)</Label>
        <Input
          value={Array.isArray(productForm.benefits) ? productForm.benefits.join(', ') : productForm.benefits || ''}
          onChange={(e) => setProductForm({ ...productForm, benefits: e.target.value.split(',').map(b => b.trim()).filter(b => b) })}
          placeholder="e.g., Increases productivity by 40%"
        />
      </div>
      <div>
        <Label>Pricing (optional)</Label>
        <Input
          value={productForm.pricing || ''}
          onChange={(e) => setProductForm({ ...productForm, pricing: e.target.value })}
          placeholder="e.g., Starting at $99/month"
        />
      </div>
    </div>
  )

  const renderCaseStudyForm = () => (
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
  )

  const renderMetricForm = () => (
    <div>
      <Label>Metric Description *</Label>
      <Input
        value={metricForm.description}
        onChange={(e) => setMetricForm({ description: e.target.value })}
        placeholder="e.g., 10,000+ customers, 40% cost reduction, 99.9% uptime"
      />
    </div>
  )

  const renderNewsForm = () => (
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
  )

  const renderAssetForm = () => (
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
  )

  const renderForm = () => {
    if (!selectedType) return renderTypeSelection()
    
    switch (selectedType) {
      case 'product':
        return renderProductForm()
      case 'caseStudy':
        return renderCaseStudyForm()
      case 'metric':
        return renderMetricForm()
      case 'news':
        return renderNewsForm()
      case 'asset':
        return renderAssetForm()
      default:
        return null
    }
  }

  // Create unified entries array (provisional items first, then regular items)
  const unifiedEntries = useMemo<UnifiedEntry[]>(() => {
    const entries: UnifiedEntry[] = []
    
    // Add provisional items first (they appear at the top)
    provisionalProducts.forEach((product) => {
      entries.push({ 
        id: product._provisionalId || `provisional-product-${Math.random()}`, 
        type: 'product', 
        data: product, 
        originalIndex: -1,
        isProvisional: true,
        provisionalId: product._provisionalId
      })
    })
    
    provisionalCaseStudies.forEach((study) => {
      entries.push({ 
        id: study._provisionalId || `provisional-casestudy-${Math.random()}`, 
        type: 'caseStudy', 
        data: study, 
        originalIndex: -1,
        isProvisional: true,
        provisionalId: study._provisionalId
      })
    })
    
    provisionalMetrics.forEach((metric) => {
      entries.push({ 
        id: metric._provisionalId || `provisional-metric-${Math.random()}`, 
        type: 'metric', 
        data: metric, 
        originalIndex: -1,
        isProvisional: true,
        provisionalId: metric._provisionalId
      })
    })
    
    provisionalNews.forEach((news) => {
      entries.push({ 
        id: news._provisionalId || `provisional-news-${Math.random()}`, 
        type: 'news', 
        data: news, 
        originalIndex: -1,
        isProvisional: true,
        provisionalId: news._provisionalId
      })
    })
    
    provisionalAssets.forEach((asset) => {
      entries.push({ 
        id: asset._provisionalId || `provisional-asset-${Math.random()}`, 
        type: 'asset', 
        data: asset, 
        originalIndex: -1,
        isProvisional: true,
        provisionalId: asset._provisionalId
      })
    })
    
    // Add regular items
    products.forEach((product, index) => {
      entries.push({ id: `product-${index}`, type: 'product', data: product, originalIndex: index })
    })
    
    caseStudies.forEach((study, index) => {
      entries.push({ id: `caseStudy-${index}`, type: 'caseStudy', data: study, originalIndex: index })
    })
    
    metrics.forEach((metric, index) => {
      entries.push({ id: `metric-${index}`, type: 'metric', data: metric, originalIndex: index })
    })
    
    recentNews.forEach((news, index) => {
      entries.push({ id: `news-${index}`, type: 'news', data: news, originalIndex: index })
    })
    
    contentAssets.forEach((asset, index) => {
      entries.push({ id: `asset-${index}`, type: 'asset', data: asset, originalIndex: index })
    })
    
    return entries
  }, [products, caseStudies, metrics, recentNews, contentAssets, provisionalProducts, provisionalCaseStudies, provisionalMetrics, provisionalNews, provisionalAssets])

  // Helper functions for filtering
  const getTitle = (entry: UnifiedEntry) => {
    switch (entry.type) {
      case 'product':
        return (entry.data as ProductService).name
      case 'caseStudy':
        return (entry.data as CaseStudy).customerName
      case 'metric':
        return (entry.data as BusinessMetric).description
      case 'news':
        return (entry.data as RecentNews).headline
      case 'asset':
        return (entry.data as ContentAsset).title
    }
  }

  const getDescription = (entry: UnifiedEntry) => {
    switch (entry.type) {
      case 'product':
        return (entry.data as ProductService).description
      case 'caseStudy':
        return (entry.data as CaseStudy).problem
      case 'metric':
        return ''
      case 'news':
        return (entry.data as RecentNews).details
      case 'asset':
        return (entry.data as ContentAsset).summary
    }
  }

  const getAdditionalInfo = (entry: UnifiedEntry) => {
    switch (entry.type) {
      case 'product':
        const product = entry.data as ProductService
        const features = Array.isArray(product.keyFeatures) ? product.keyFeatures.slice(0, 2).join(', ') : product.keyFeatures || ''
        return features + (Array.isArray(product.keyFeatures) && product.keyFeatures.length > 2 ? '...' : '')
      case 'caseStudy':
        const study = entry.data as CaseStudy
        return `${study.industry} • ${study.results.substring(0, 50)}${study.results.length > 50 ? '...' : ''}`
      case 'metric':
        return ''
      case 'news':
        return (entry.data as RecentNews).date || '-'
      case 'asset':
        return (entry.data as ContentAsset).type.charAt(0).toUpperCase() + (entry.data as ContentAsset).type.slice(1)
    }
  }

  // Filter entries
  const filteredEntries = useMemo<UnifiedEntry[]>(() => {
    let filtered = unifiedEntries

    // Type filter
    if (typeFilter.length > 0) {
      filtered = filtered.filter(entry => {
        const typeMap: Record<string, EntryType> = {
          'product': 'product',
          'caseStudy': 'caseStudy',
          'metric': 'metric',
          'news': 'news',
          'asset': 'asset',
        }
        return typeFilter.some(filterType => entry.type === typeMap[filterType])
      })
    }

    // Search filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase()
      filtered = filtered.filter(entry => {
        const title = getTitle(entry).toLowerCase()
        const description = getDescription(entry).toLowerCase()
        const additionalInfo = getAdditionalInfo(entry).toLowerCase()
        return title.includes(query) || description.includes(query) || additionalInfo.includes(query)
      })
    }

    return filtered
  }, [unifiedEntries, typeFilter, searchQuery])

  // Sort entries
  const sortedEntries = useMemo(() => {
    const sorted = [...filteredEntries].sort((a, b) => {
      let aValue: string | number = ''
      let bValue: string | number = ''
      
      if (sortBy === 'type') {
        aValue = a.type
        bValue = b.type
      } else if (sortBy === 'title') {
        if (a.type === 'product') {
          aValue = (a.data as ProductService).name
        } else if (a.type === 'caseStudy') {
          aValue = (a.data as CaseStudy).customerName
        } else if (a.type === 'metric') {
          aValue = (a.data as BusinessMetric).description
        } else if (a.type === 'news') {
          aValue = (a.data as RecentNews).headline
        } else if (a.type === 'asset') {
          aValue = (a.data as ContentAsset).title
        }
        
        if (b.type === 'product') {
          bValue = (b.data as ProductService).name
        } else if (b.type === 'caseStudy') {
          bValue = (b.data as CaseStudy).customerName
        } else if (b.type === 'metric') {
          bValue = (b.data as BusinessMetric).description
        } else if (b.type === 'news') {
          bValue = (b.data as RecentNews).headline
        } else if (b.type === 'asset') {
          bValue = (b.data as ContentAsset).title
        }
      } else if (sortBy === 'date') {
        if (a.type === 'news') {
          aValue = (a.data as RecentNews).date || ''
        } else {
          aValue = ''
        }
        
        if (b.type === 'news') {
          bValue = (b.data as RecentNews).date || ''
        } else {
          bValue = ''
        }
      }
      
      const comparison = String(aValue).localeCompare(String(bValue), undefined, { numeric: true, sensitivity: 'base' })
      return sortOrder === 'asc' ? comparison : -comparison
    })
    
    return sorted
  }, [filteredEntries, sortBy, sortOrder])

  const handleSortChange = (column: SortColumn) => {
    const newOrder = sortBy === column && sortOrder === 'asc' ? 'desc' : 'asc'
    setSortBy(column)
    setSortOrder(newOrder)
    onSortChange?.(column, newOrder)
  }


  const getSortIcon = (column: SortColumn) => {
    if (sortBy !== column) {
      return <ArrowUpDown className="h-4 w-4 text-gray-400" />
    }
    return sortOrder === 'asc' 
      ? <ArrowUp className="h-4 w-4 text-palette-navy" />
      : <ArrowDown className="h-4 w-4 text-palette-navy" />
  }

  const getTypeIcon = (type: EntryType) => {
    switch (type) {
      case 'product':
        return <Package className="h-4 w-4 text-blue-600" />
      case 'caseStudy':
        return <Award className="h-4 w-4 text-green-600" />
      case 'metric':
        return <TrendingUp className="h-4 w-4 text-purple-600" />
      case 'news':
        return <Newspaper className="h-4 w-4 text-orange-600" />
      case 'asset':
        return <FileText className="h-4 w-4 text-indigo-600" />
    }
  }

  const getTypeLabel = (type: EntryType) => {
    switch (type) {
      case 'product':
        return 'Product/Service'
      case 'caseStudy':
        return 'Case Study'
      case 'metric':
        return 'Metric'
      case 'news':
        return 'News'
      case 'asset':
        return 'Content Asset'
    }
  }

  return (
    <div className="space-y-6">
      {/* Action Buttons */}
      <div className="flex items-center justify-between">
        {onSyncFromWebsite && (
          <Button 
            onClick={onSyncFromWebsite} 
            disabled={isSyncing}
            className="bg-palette-navy hover:bg-palette-navy/90 text-white font-semibold gap-2"
          >
            <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
            {isSyncing ? 'Syncing...' : 'Sync from Website'}
          </Button>
        )}
        <div className={onSyncFromWebsite ? '' : 'ml-auto'}>
          <Button 
            onClick={handleOpenAddDialog} 
            className="bg-palette-navy hover:bg-palette-navy/90 text-white font-semibold gap-2"
          >
            <Plus className="h-4 w-4" />
            Add Entry
          </Button>
        </div>
      </div>

      {/* Unified Table */}
      {sortedEntries.length > 0 ? (
        <Card className="border-gray-200 bg-white shadow-sm overflow-hidden">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="border-b border-gray-200 bg-gradient-to-r from-gray-50 to-gray-50/80">
                  <TableHead 
                    className="w-[180px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                    onClick={(e) => {
                      // Don't trigger sort when clicking on filter icon
                      if ((e.target as HTMLElement).closest('.filter-popover')) return
                      handleSortChange('type')
                    }}
                  >
                    <div className="flex items-center justify-between w-full">
                      <div className="flex items-center gap-2 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none px-2 py-1 rounded -mx-2 -my-1" onClick={() => handleSortChange('type')}>
                        <span>Object Type</span>
                        {getSortIcon('type')}
                      </div>
                      {onTypeFilterChange && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 w-6 p-0 hover:bg-gray-200"
                            >
                              <Filter className={cn("h-3.5 w-3.5", typeFilter.length > 0 && "text-palette-navy")} />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent 
                            align="end" 
                            className={cn(
                              "bg-white border-gray-300 min-w-[200px]",
                              "shadow-lg shadow-palette-navy/5"
                            )}
                          >
                            <DropdownMenuItem
                              onClick={(e) => {
                                e.preventDefault()
                                onTypeFilterChange([])
                              }}
                              className={cn(
                                "cursor-pointer flex items-center justify-between px-3 py-2",
                                "hover:bg-white/50 transition-colors",
                                typeFilter.length === 0 && "bg-palette-gold/10"
                              )}
                            >
                              <span className="text-sm font-medium">All Types</span>
                              {typeFilter.length === 0 && (
                                <Check className="h-4 w-4 text-palette-navy" />
                              )}
                            </DropdownMenuItem>
                            {[
                              { value: 'product', label: 'Product/Service' },
                              { value: 'caseStudy', label: 'Case Study' },
                              { value: 'metric', label: 'Metric' },
                              { value: 'news', label: 'News' },
                              { value: 'asset', label: 'Content Asset' },
                            ].map((option) => {
                              const isSelected = typeFilter.includes(option.value)
                              return (
                                <DropdownMenuItem
                                  key={option.value}
                                  onClick={(e) => {
                                    e.preventDefault()
                                    if (isSelected) {
                                      onTypeFilterChange(typeFilter.filter(t => t !== option.value))
                                    } else {
                                      onTypeFilterChange([...typeFilter, option.value])
                                    }
                                  }}
                                  className={cn(
                                    "cursor-pointer flex items-center justify-between px-3 py-2",
                                    "hover:bg-white/50 transition-colors",
                                    isSelected && "bg-palette-gold/10"
                                  )}
                                >
                                  <span className="text-sm font-medium">{option.label}</span>
                                  {isSelected && (
                                    <Check className="h-4 w-4 text-palette-navy" />
                                  )}
                                </DropdownMenuItem>
                              )
                            })}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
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
                  <TableHead className="px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">Description</TableHead>
                  <TableHead 
                    className="w-[200px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                    onClick={() => handleSortChange('date')}
                  >
                    <div className="flex items-center gap-2">
                      <span>Additional Info</span>
                      {getSortIcon('date')}
                    </div>
                  </TableHead>
                  <TableHead className="w-[150px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedEntries.map((entry) => (
                  <TableRow 
                    key={entry.id}
                    className={`border-b border-gray-100 hover:bg-gradient-to-r hover:from-blue-50/30 hover:to-purple-50/20 transition-all duration-200 group ${
                      entry.isProvisional ? 'bg-yellow-50/50 border-yellow-200' : ''
                    }`}
                  >
                    <TableCell className="px-5 py-2.5">
                      <div className="flex items-center gap-2">
                        {getTypeIcon(entry.type)}
                        <span className="text-sm font-medium text-gray-700">{getTypeLabel(entry.type)}</span>
                      </div>
                    </TableCell>
                    <TableCell className="px-5 py-2.5">
                      <div className="text-sm font-medium text-gray-900">
                        {getTitle(entry)}
                      </div>
                    </TableCell>
                    <TableCell className="px-5 py-2.5">
                      <div className="text-sm text-gray-700 line-clamp-2 max-w-[400px]">
                        {getDescription(entry) || (
                          <span className="text-gray-400 italic">No description</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="px-5 py-2.5">
                      <div className="text-sm text-gray-600">
                        {getAdditionalInfo(entry) || '-'}
                      </div>
                    </TableCell>
                    <TableCell className="px-5 py-2.5" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1.5">
                        {entry.isProvisional ? (
                          // Provisional items: show accept/discard buttons
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-9 w-9 p-0 bg-red-50 hover:bg-red-100 text-red-600 hover:text-red-700 rounded-md border-2 border-red-200 hover:border-red-300 transition-all"
                              onClick={(e) => {
                                e.stopPropagation()
                                if (entry.provisionalId && onDiscardProvisional) {
                                  onDiscardProvisional(entry.type, entry.provisionalId)
                                }
                              }}
                              title="Discard"
                            >
                              <X className="h-5 w-5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-9 w-9 p-0 bg-green-50 hover:bg-green-100 text-green-600 hover:text-green-700 rounded-md border-2 border-green-200 hover:border-green-300 transition-all"
                              onClick={(e) => {
                                e.stopPropagation()
                                if (entry.provisionalId && onAcceptProvisional) {
                                  onAcceptProvisional(entry.type, entry.provisionalId)
                                }
                              }}
                              title="Accept and Add"
                            >
                              <Check className="h-5 w-5" />
                            </Button>
                          </>
                        ) : (
                          // Regular items: show edit/delete buttons
                          <>
                            {entry.originalIndex >= 0 && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-purple-50 hover:text-purple-600 rounded-md"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleOpenEditDialog(entry.type, entry.originalIndex)
                                }}
                                title="Edit Entry"
                              >
                                <Edit className="h-4 w-4" />
                              </Button>
                            )}
                            {entry.originalIndex >= 0 && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-50 hover:text-red-600 rounded-md"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleDelete(entry.type, entry.originalIndex)
                                }}
                                title="Delete Entry"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : (
        /* Empty State */
        <div className="bg-white border border-gray-200 rounded-xl p-12 text-center">
          <Package className="h-12 w-12 text-gray-400 mx-auto mb-4" />
          <h3 className="text-lg font-semibold text-gray-700 mb-2">No entries yet</h3>
          <p className="text-gray-500 mb-4">Get started by adding your first business context entry</p>
          <Button onClick={handleOpenAddDialog}>
            <Plus className="h-4 w-4 mr-2" />
            Add Entry
          </Button>
        </div>
      )}

      {/* Add/Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {selectedType ? (
                <div className="flex items-center gap-2">
                  {!editingIndex && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedType(null)}
                      className="h-8 w-8 p-0"
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </Button>
                  )}
                  {editingIndex ? 'Edit' : 'Add'} {selectedType === 'product' ? 'Product/Service' : selectedType === 'caseStudy' ? 'Customer Success Story' : selectedType === 'metric' ? 'Metric' : selectedType === 'news' ? 'News/Milestone' : selectedType === 'asset' ? 'Content Asset' : 'Entry'}
                </div>
              ) : (
                'Add Entry'
              )}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {renderForm()}
          </div>
          {selectedType && (
            <div className="flex justify-end gap-2 mt-6">
              <Button variant="outline" onClick={() => {
                setDialogOpen(false)
                resetForms()
                setSelectedType(null)
                setEditingIndex(null)
              }}>
                Cancel
              </Button>
              <Button onClick={validateAndSave} disabled={isSaving}>
                {isSaving ? 'Saving...' : editingIndex ? 'Update' : 'Save'}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
