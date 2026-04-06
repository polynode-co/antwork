"use client"

import React, { useState, useMemo, useEffect } from 'react'
import { useLocale } from 'next-intl'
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination'
import { cn } from '@/lib/utils'
// Local types for business context (not part of BrandDNA structure)
interface ProductService {
  name: string
  description: string
  keyFeatures?: string[]
  benefits?: string[]
  pricing?: string
}

interface CaseStudy {
  customerName: string
  industry: string
  problem: string
  solution: string
  results: string
}

interface BusinessMetric {
  description: string
}

interface RecentNews {
  date: string
  headline: string
  details: string
}

interface ContentAsset {
  type: 'blog' | 'video' | 'podcast' | 'whitepaper' | 'ebook' | 'infographic' | 'webinar' | 'other'
  title: string
  summary: string
  url?: string
}
import { Plus, Package, Award, TrendingUp, Newspaper, FileText, Edit, Trash2, ArrowLeft, ArrowUp, ArrowDown, ArrowUpDown, RefreshCw, Check, X, Filter } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'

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
  dateAdded?: Date | string // Date when the item was added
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
  onAcceptAllProvisional?: (items: Array<{ type: EntryType; provisionalId: string }>) => Promise<void>
  onDiscardAllProvisional?: (items: Array<{ type: EntryType; provisionalId: string }>) => Promise<void>
  onSave?: (suppressToast?: boolean) => Promise<void>
  searchQuery?: string
  typeFilter?: string[]
  sortBy?: 'type' | 'title' | 'date'
  sortOrder?: 'asc' | 'desc'
  onTypeFilterChange?: (filters: string[]) => void
  onSortChange?: (sortBy: 'type' | 'title' | 'date', sortOrder: 'asc' | 'desc') => void
  currentPage?: number
  rowsPerPage?: number
  onPageChange?: (page: number) => void
  onRowsPerPageChange?: (rows: number) => void
  onSyncFromWebsite?: () => void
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
  onAcceptAllProvisional,
  onDiscardAllProvisional,
  onSave,
  searchQuery = '',
  typeFilter = [],
  sortBy: externalSortBy,
  sortOrder: externalSortOrder,
  onTypeFilterChange,
  onSortChange,
  currentPage = 1,
  rowsPerPage = 25,
  onPageChange,
  onRowsPerPageChange,
  onSyncFromWebsite,
}: BusinessContextFormProps) {
  const locale = useLocale()
  // NOTE: This component previously used 'knowledgeBase' translations which have been removed
  // If this component is used, translations will need to be added or hardcoded strings used
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const t = (_: string) => ''
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const tSync = (_: string) => ''
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const tTabs = (_: string) => ''
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const tTable = (_: string) => ''
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const tEmpty = (_: string) => ''
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const tPagination = (_: string) => ''
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const tDialog = (_: string) => ''
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const tForm = (_: string) => ''
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const tActions = (_: string) => ''
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const tTypeLabels = (_: string) => ''
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const tTypeDescriptions = (_: string) => ''
  
  const [dialogOpen, setDialogOpen] = useState(false)
  const [selectedType, setSelectedType] = useState<EntryType | null>(null)
  const [editingIndex, setEditingIndex] = useState<{ type: EntryType; index: number } | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<{ type: EntryType; index: number } | null>(null)
  const [isSyncing] = useState(false)
  const [sortBy, setSortBy] = useState<SortColumn>(externalSortBy || 'type')
  const [sortOrder, setSortOrder] = useState<SortOrder>(externalSortOrder || 'asc')
  const [contentTypeTab, setContentTypeTab] = useState<'all' | EntryType>('all')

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
  const [assetForm, setAssetForm] = useState<ContentAsset>({ type: 'blog', title: '', summary: '', url: '' })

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
        toast.error(`Please fill in ${tForm('product.name')} and ${tForm('product.description')}`)
        isValid = false
      }
    } else if (selectedType === 'caseStudy') {
      if (!caseStudyForm.customerName || !caseStudyForm.industry || !caseStudyForm.problem || !caseStudyForm.solution || !caseStudyForm.results) {
        toast.error(tActions('fillRequiredFields'))
        isValid = false
      }
    } else if (selectedType === 'metric') {
      if (!metricForm.description) {
        toast.error(`Please enter ${tForm('metric.description').toLowerCase()}`)
        isValid = false
      }
    } else if (selectedType === 'news') {
      if (!newsForm.headline || !newsForm.details) {
        toast.error(`Please fill in ${tForm('news.headline')} and ${tForm('news.details')}`)
        isValid = false
      }
    } else if (selectedType === 'asset') {
      if (!assetForm.title || !assetForm.summary) {
        toast.error(`Please fill in ${tForm('asset.title')} and ${tForm('asset.summary')}`)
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

      toast.success(editingIndex ? tActions('saveSuccess') : tActions('saveSuccess'))
      setDialogOpen(false)
      resetForms()
      setSelectedType(null)
      setEditingIndex(null)
    } catch {
      toast.error(tActions('saveError'))
    } finally {
      setIsSaving(false)
    }
  }

  const handleDelete = async (type: EntryType, index: number) => {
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
      toast.success(tActions('deleteSuccess'))
    } catch {
      toast.error(tActions('deleteError'))
    }
  }

  const renderTypeSelection = () => (
    <div className="space-y-4">
      <DialogDescription>{tDialog('chooseType')}</DialogDescription>
      <div className="grid grid-cols-1 gap-3">
        <Button
          variant="outline"
          onClick={() => setSelectedType('product')}
          className="h-auto p-4 justify-start border-gray-300"
        >
          <Package className="h-5 w-5 mr-3 text-blue-600" />
          <div className="text-left">
            <div className="font-semibold">{tTabs('product')}</div>
            <div className="text-xs text-gray-500">{tTypeDescriptions('product')}</div>
          </div>
        </Button>
        <Button
          variant="outline"
          onClick={() => setSelectedType('caseStudy')}
          className="h-auto p-4 justify-start border-gray-300"
        >
          <Award className="h-5 w-5 mr-3 text-green-600" />
          <div className="text-left">
            <div className="font-semibold">{tDialog('caseStudy')}</div>
            <div className="text-xs text-gray-500">{tTypeDescriptions('caseStudy')}</div>
          </div>
        </Button>
        <Button
          variant="outline"
          onClick={() => setSelectedType('metric')}
          className="h-auto p-4 justify-start border-gray-300"
        >
          <TrendingUp className="h-5 w-5 mr-3 text-purple-600" />
          <div className="text-left">
            <div className="font-semibold">{tTabs('metric')}</div>
            <div className="text-xs text-gray-500">{tTypeDescriptions('metric')}</div>
          </div>
        </Button>
        <Button
          variant="outline"
          onClick={() => setSelectedType('news')}
          className="h-auto p-4 justify-start border-gray-300"
        >
          <Newspaper className="h-5 w-5 mr-3 text-orange-600" />
          <div className="text-left">
            <div className="font-semibold">{tDialog('news')}</div>
            <div className="text-xs text-gray-500">{tTypeDescriptions('news')}</div>
          </div>
        </Button>
        <Button
          variant="outline"
          onClick={() => setSelectedType('asset')}
          className="h-auto p-4 justify-start border-gray-300"
        >
          <FileText className="h-5 w-5 mr-3 text-indigo-600" />
          <div className="text-left">
            <div className="font-semibold">{tTabs('asset')}</div>
            <div className="text-xs text-gray-500">{tTypeDescriptions('asset')}</div>
          </div>
        </Button>
      </div>
    </div>
  )

  const renderProductForm = () => (
    <div className="space-y-4">
      <div>
        <Label>{tForm('product.name')}</Label>
        <Input
          value={productForm.name}
          onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
          placeholder="e.g., Enterprise CRM Platform"
          className="border-gray-300 placeholder:text-gray-400"
        />
      </div>
      <div>
        <Label>{tForm('product.description')}</Label>
        <Textarea
          value={productForm.description}
          onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
          placeholder="Brief description"
          className="min-h-[80px] border-gray-300 placeholder:text-gray-400"
        />
      </div>
      <div>
        <Label>{tForm('product.keyFeatures')}</Label>
        <Input
          value={Array.isArray(productForm.keyFeatures) ? productForm.keyFeatures.join(', ') : productForm.keyFeatures || ''}
          onChange={(e) => setProductForm({ ...productForm, keyFeatures: e.target.value.split(',').map(f => f.trim()).filter(f => f) })}
          placeholder="e.g., Real-time analytics, AI-powered insights"
          className="border-gray-300 placeholder:text-gray-400"
        />
      </div>
      <div>
        <Label>{tForm('product.benefits')}</Label>
        <Input
          value={Array.isArray(productForm.benefits) ? productForm.benefits.join(', ') : productForm.benefits || ''}
          onChange={(e) => setProductForm({ ...productForm, benefits: e.target.value.split(',').map(b => b.trim()).filter(b => b) })}
          placeholder="e.g., Increases productivity by 40%"
          className="border-gray-300 placeholder:text-gray-400"
        />
      </div>
      <div>
        <Label>{tForm('product.pricing')}</Label>
        <Input
          value={productForm.pricing || ''}
          onChange={(e) => setProductForm({ ...productForm, pricing: e.target.value })}
          placeholder="e.g., Starting at $99/month"
          className="border-gray-300 placeholder:text-gray-400"
        />
      </div>
    </div>
  )

  const renderCaseStudyForm = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div>
          <Label>{tForm('caseStudy.customerName')}</Label>
          <Input
            value={caseStudyForm.customerName}
            onChange={(e) => setCaseStudyForm({ ...caseStudyForm, customerName: e.target.value })}
            placeholder="e.g., Acme Corp"
            className="border-gray-300 placeholder:text-gray-400"
          />
        </div>
        <div>
          <Label>{tForm('caseStudy.industry')}</Label>
          <Input
            value={caseStudyForm.industry}
            onChange={(e) => setCaseStudyForm({ ...caseStudyForm, industry: e.target.value })}
            placeholder="e.g., SaaS, Healthcare"
            className="border-gray-300 placeholder:text-gray-400"
          />
        </div>
      </div>
      <div>
        <Label>{tForm('caseStudy.problem')}</Label>
        <Textarea
          value={caseStudyForm.problem}
          onChange={(e) => setCaseStudyForm({ ...caseStudyForm, problem: e.target.value })}
          placeholder="Describe the challenge"
          className="min-h-[80px] border-gray-300 placeholder:text-gray-400"
        />
      </div>
      <div>
        <Label>{tForm('caseStudy.solution')}</Label>
        <Textarea
          value={caseStudyForm.solution}
          onChange={(e) => setCaseStudyForm({ ...caseStudyForm, solution: e.target.value })}
          placeholder="Describe your solution"
          className="min-h-[80px] border-gray-300 placeholder:text-gray-400"
        />
      </div>
      <div>
        <Label>{tForm('caseStudy.results')}</Label>
        <Textarea
          value={caseStudyForm.results}
          onChange={(e) => setCaseStudyForm({ ...caseStudyForm, results: e.target.value })}
          placeholder="e.g., Reduced costs by 40%, Increased revenue by 25%"
          className="min-h-[80px] border-gray-300 placeholder:text-gray-400"
        />
      </div>
    </div>
  )

  const renderMetricForm = () => (
    <div>
      <Label>{tForm('metric.description')}</Label>
      <Input
        value={metricForm.description}
        onChange={(e) => setMetricForm({ description: e.target.value })}
        placeholder="e.g., 10,000+ customers, 40% cost reduction, 99.9% uptime"
        className="border-gray-300 placeholder:text-gray-400"
      />
    </div>
  )

  const renderNewsForm = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div>
          <Label>{tForm('news.date')}</Label>
          <Input
            type="date"
            value={newsForm.date}
            onChange={(e) => setNewsForm({ ...newsForm, date: e.target.value })}
            className="border-gray-300 placeholder:text-gray-400"
          />
        </div>
        <div>
          <Label>{tForm('news.headline')}</Label>
          <Input
            value={newsForm.headline}
            onChange={(e) => setNewsForm({ ...newsForm, headline: e.target.value })}
            placeholder="e.g., Company raises $10M Series A"
            className="border-gray-300 placeholder:text-gray-400"
          />
        </div>
      </div>
      <div>
        <Label>{tForm('news.details')}</Label>
        <Textarea
          value={newsForm.details}
          onChange={(e) => setNewsForm({ ...newsForm, details: e.target.value })}
          placeholder="Provide more context"
          className="min-h-[80px] border-gray-300 placeholder:text-gray-400"
        />
      </div>
    </div>
  )

  const renderAssetForm = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div>
          <Label>{tForm('asset.type')}</Label>
          <Select
            value={assetForm.type}
            onValueChange={(value) => setAssetForm({ ...assetForm, type: value as ContentAsset['type'] })}
          >
            <SelectTrigger className="border-gray-300">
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
          <Label>{tForm('asset.title')}</Label>
          <Input
            value={assetForm.title}
            onChange={(e) => setAssetForm({ ...assetForm, title: e.target.value })}
            placeholder="e.g., The Future of AI in Marketing"
            className="border-gray-300 placeholder:text-gray-400"
          />
        </div>
      </div>
      <div>
        <Label>{tForm('asset.url')}</Label>
        <Input
          type="url"
          value={assetForm.url || ''}
          onChange={(e) => setAssetForm({ ...assetForm, url: e.target.value })}
          placeholder="https://example.com/article"
          className="border-gray-300 placeholder:text-gray-400"
        />
      </div>
      <div>
        <Label>{tForm('asset.summary')}</Label>
        <Textarea
          value={assetForm.summary}
          onChange={(e) => setAssetForm({ ...assetForm, summary: e.target.value })}
          placeholder="Brief summary of key points"
          className="min-h-[80px] border-gray-300 placeholder:text-gray-400"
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
    const now = new Date()
    
    // Add provisional items first (they appear at the top)
    // Use sync date if available, otherwise use current date
    const syncDate = now
    
    provisionalProducts.forEach((product) => {
      entries.push({ 
        id: product._provisionalId || `provisional-product-${Math.random()}`, 
        type: 'product', 
        data: product, 
        originalIndex: -1,
        isProvisional: true,
        provisionalId: product._provisionalId,
        dateAdded: syncDate
      })
    })
    
    provisionalCaseStudies.forEach((study) => {
      entries.push({ 
        id: study._provisionalId || `provisional-casestudy-${Math.random()}`, 
        type: 'caseStudy', 
        data: study, 
        originalIndex: -1,
        isProvisional: true,
        provisionalId: study._provisionalId,
        dateAdded: syncDate
      })
    })
    
    provisionalMetrics.forEach((metric) => {
      entries.push({ 
        id: metric._provisionalId || `provisional-metric-${Math.random()}`, 
        type: 'metric', 
        data: metric, 
        originalIndex: -1,
        isProvisional: true,
        provisionalId: metric._provisionalId,
        dateAdded: syncDate
      })
    })
    
    provisionalNews.forEach((news) => {
      entries.push({ 
        id: news._provisionalId || `provisional-news-${Math.random()}`, 
        type: 'news', 
        data: news, 
        originalIndex: -1,
        isProvisional: true,
        provisionalId: news._provisionalId,
        dateAdded: syncDate
      })
    })
    
    provisionalAssets.forEach((asset) => {
      entries.push({ 
        id: asset._provisionalId || `provisional-asset-${Math.random()}`, 
        type: 'asset', 
        data: asset, 
        originalIndex: -1,
        isProvisional: true,
        provisionalId: asset._provisionalId,
        dateAdded: syncDate
      })
    })
    
    // Add regular items (use current date as fallback for dateAdded)
    products.forEach((product, index) => {
      entries.push({ 
        id: `product-${index}`, 
        type: 'product', 
        data: product, 
        originalIndex: index,
        dateAdded: now // For existing items, we don't have a creation date, so use current date
      })
    })
    
    caseStudies.forEach((study, index) => {
      entries.push({ 
        id: `caseStudy-${index}`, 
        type: 'caseStudy', 
        data: study, 
        originalIndex: index,
        dateAdded: now
      })
    })
    
    metrics.forEach((metric, index) => {
      entries.push({ 
        id: `metric-${index}`, 
        type: 'metric', 
        data: metric, 
        originalIndex: index,
        dateAdded: now
      })
    })
    
    recentNews.forEach((news, index) => {
      entries.push({ 
        id: `news-${index}`, 
        type: 'news', 
        data: news, 
        originalIndex: index,
        dateAdded: now
      })
    })
    
    contentAssets.forEach((asset, index) => {
      entries.push({ 
        id: `asset-${index}`, 
        type: 'asset', 
        data: asset, 
        originalIndex: index,
        dateAdded: now
      })
    })
    
    return entries
  }, [products, caseStudies, metrics, recentNews, contentAssets, provisionalProducts, provisionalCaseStudies, provisionalMetrics, provisionalNews, provisionalAssets])

  // Helper functions for filtering
  const getTitle = (entry: UnifiedEntry): string => {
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
      default:
        return ''
    }
  }

  const getDescription = (entry: UnifiedEntry): string => {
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
      default:
        return ''
    }
  }

  const getAdditionalInfo = (entry: UnifiedEntry): string => {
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
      default:
        return ''
    }
  }

  // Filter entries
  const filteredEntries = useMemo<UnifiedEntry[]>(() => {
    let filtered = unifiedEntries

    // Content type tab filter (like status tabs in posts table)
    if (contentTypeTab !== 'all') {
      filtered = filtered.filter(entry => entry.type === contentTypeTab)
    }

    // Type filter (from dropdown)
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
  }, [unifiedEntries, contentTypeTab, typeFilter, searchQuery])

  // Calculate counts for each content type
  const contentTypeStats = useMemo(() => {
    const stats = {
      all: unifiedEntries.length,
      product: unifiedEntries.filter(e => e.type === 'product').length,
      caseStudy: unifiedEntries.filter(e => e.type === 'caseStudy').length,
      metric: unifiedEntries.filter(e => e.type === 'metric').length,
      news: unifiedEntries.filter(e => e.type === 'news').length,
      asset: unifiedEntries.filter(e => e.type === 'asset').length,
    }
    return stats
  }, [unifiedEntries])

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
        // Sort by dateAdded if available, otherwise fall back to news date
        if (a.dateAdded) {
          const aDate = typeof a.dateAdded === 'string' ? new Date(a.dateAdded) : a.dateAdded
          aValue = aDate.getTime()
        } else if (a.type === 'news') {
          aValue = (a.data as RecentNews).date || ''
        } else {
          aValue = 0
        }
        
        if (b.dateAdded) {
          const bDate = typeof b.dateAdded === 'string' ? new Date(b.dateAdded) : b.dateAdded
          bValue = bDate.getTime()
        } else if (b.type === 'news') {
          bValue = (b.data as RecentNews).date || ''
        } else {
          bValue = 0
        }
      }
      
      // Handle numeric vs string comparison
      if (typeof aValue === 'number' && typeof bValue === 'number') {
        return sortOrder === 'asc' ? aValue - bValue : bValue - aValue
      }
      
      const comparison = String(aValue).localeCompare(String(bValue), undefined, { numeric: true, sensitivity: 'base' })
      return sortOrder === 'asc' ? comparison : -comparison
    })
    
    return sorted
  }, [filteredEntries, sortBy, sortOrder])


  // Pagination calculations
  const totalPages = Math.ceil(sortedEntries.length / rowsPerPage)
  const startIndex = (currentPage - 1) * rowsPerPage
  const endIndex = startIndex + rowsPerPage
  const paginatedEntries = sortedEntries.slice(startIndex, endIndex)

  // Reset to page 1 when filters change
  useEffect(() => {
    if (onPageChange && currentPage !== 1) {
      onPageChange(1)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentTypeTab, typeFilter, searchQuery, sortBy, sortOrder, rowsPerPage])

  // Get provisional entries count
  const provisionalEntriesCount = useMemo(() => {
    return sortedEntries.filter(e => e.isProvisional).length
  }, [sortedEntries])

  // Handle bulk accept all provisional items
  const handleAcceptAllProvisional = async () => {
    if (!onAcceptAllProvisional || provisionalEntriesCount === 0) return
    
    const provisionalEntries = sortedEntries.filter(e => e.isProvisional && e.provisionalId)
    
    if (provisionalEntries.length === 0) return
    
    try {
      // Use batch accept function to prevent duplicates
      await onAcceptAllProvisional(
        provisionalEntries.map(e => ({
          type: e.type,
          provisionalId: e.provisionalId!
        }))
      )
    } catch (error) {
      console.error('Error accepting all provisional items:', error)
      toast.error(tActions('acceptError'))
    }
  }

  // Handle bulk reject all provisional items
  const handleRejectAllProvisional = async () => {
    if (!onDiscardAllProvisional || provisionalEntriesCount === 0) return
    
    const provisionalEntries = sortedEntries.filter(e => e.isProvisional && e.provisionalId)
    
    if (provisionalEntries.length === 0) return
    
    try {
      // Use batch discard function
      await onDiscardAllProvisional(
        provisionalEntries.map(e => ({
          type: e.type,
          provisionalId: e.provisionalId!
        }))
      )
    } catch (error) {
      console.error('Error rejecting all provisional items:', error)
      toast.error(tActions('rejectError'))
    }
  }

  // Helper to format date
  const formatDateAdded = (dateAdded?: Date | string) => {
    if (!dateAdded) return '-'
    const date = typeof dateAdded === 'string' ? new Date(dateAdded) : dateAdded
    return date.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' })
  }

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
      default:
        return null
    }
  }

  const getTypeLabel = (type: EntryType): string => {
    switch (type) {
      case 'product':
        return tTypeLabels('product')
      case 'caseStudy':
        return tTypeLabels('caseStudy')
      case 'metric':
        return tTypeLabels('metric')
      case 'news':
        return tTypeLabels('news')
      case 'asset':
        return tTypeLabels('asset')
      default:
        return ''
    }
  }

  return (
    <div className="space-y-6">
      {/* Action Buttons */}
      <div className="flex items-center justify-between">
        {onSyncFromWebsite && (
          <div className="flex flex-col gap-1">
            <Button 
              onClick={onSyncFromWebsite} 
              disabled={isSyncing}
              className="bg-palette-navy hover:bg-palette-navy/90 text-white font-semibold gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? tSync('syncing') : tSync('button')}
            </Button>
          </div>
        )}
        <div className="flex items-center gap-2">
          {provisionalEntriesCount > 0 && (
            <>
              <Button 
                onClick={handleAcceptAllProvisional}
                className="bg-green-600 text-white font-semibold gap-2"
              >
                <Check className="h-4 w-4" />
                {t('acceptAll')} ({provisionalEntriesCount})
              </Button>
              <Button 
                onClick={handleRejectAllProvisional}
                variant="outline"
                className="border-red-300 text-red-600 font-semibold gap-2"
              >
                <X className="h-4 w-4" />
                {t('rejectAll')} ({provisionalEntriesCount})
              </Button>
            </>
          )}
          <Button 
            onClick={handleOpenAddDialog} 
            className="bg-palette-navy hover:bg-palette-navy/90 text-white font-semibold gap-2"
          >
            <Plus className="h-4 w-4" />
            {t('addEntry')}
          </Button>
        </div>
      </div>

      {/* Unified Table */}
      {unifiedEntries.length > 0 ? (
        <>
          <Card className="border-gray-200 bg-white shadow-sm overflow-hidden">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  {/* Content Type Tabs Row */}
                  <TableRow className="border-b border-gray-200 bg-gradient-to-r from-gray-50 to-gray-50/80">
                    <TableHead colSpan={6} className="px-5 py-3">
                      <Tabs value={contentTypeTab} onValueChange={(value) => setContentTypeTab(value as 'all' | EntryType)}>
                        <TabsList className="bg-transparent border-0 w-full md:w-auto h-auto p-1">
                          <TabsTrigger 
                            value="all" 
                            className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                          >
                            {tTabs('all')} ({contentTypeStats.all})
                          </TabsTrigger>
                          <TabsTrigger 
                            value="product" 
                            className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                          >
                            <div className="flex items-center gap-2">
                              {getTypeIcon('product')}
                              <span>{tTabs('product')} ({contentTypeStats.product})</span>
                            </div>
                          </TabsTrigger>
                          <TabsTrigger 
                            value="caseStudy" 
                            className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                          >
                            <div className="flex items-center gap-2">
                              {getTypeIcon('caseStudy')}
                              <span>{tTabs('caseStudy')} ({contentTypeStats.caseStudy})</span>
                            </div>
                          </TabsTrigger>
                          <TabsTrigger 
                            value="metric" 
                            className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                          >
                            <div className="flex items-center gap-2">
                              {getTypeIcon('metric')}
                              <span>{tTabs('metric')} ({contentTypeStats.metric})</span>
                            </div>
                          </TabsTrigger>
                          <TabsTrigger 
                            value="news" 
                            className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                          >
                            <div className="flex items-center gap-2">
                              {getTypeIcon('news')}
                              <span>{tTabs('news')} ({contentTypeStats.news})</span>
                            </div>
                          </TabsTrigger>
                          <TabsTrigger 
                            value="asset" 
                            className="data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-200/50 transition-colors"
                          >
                            <div className="flex items-center gap-2">
                              {getTypeIcon('asset')}
                              <span>{tTabs('asset')} ({contentTypeStats.asset})</span>
                            </div>
                          </TabsTrigger>
                        </TabsList>
                      </Tabs>
                    </TableHead>
                  </TableRow>

                  {/* Column Headers Row */}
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
                          <span>{tTable('objectType')}</span>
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
                                <span className="text-sm font-medium">{tTable('allTypes')}</span>
                                {typeFilter.length === 0 && (
                                  <Check className="h-4 w-4 text-palette-navy" />
                                )}
                              </DropdownMenuItem>
                              {[
                                { value: 'product', label: tTabs('product') },
                                { value: 'caseStudy', label: tTabs('caseStudy') },
                                { value: 'metric', label: tTabs('metric') },
                                { value: 'news', label: tTabs('news') },
                                { value: 'asset', label: tTabs('asset') },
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
                        <span>{tTable('title')}</span>
                        {getSortIcon('title')}
                      </div>
                    </TableHead>
                    <TableHead className="px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">{tTable('description')}</TableHead>
                    <TableHead 
                      className="w-[200px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                      onClick={() => handleSortChange('date')}
                    >
                      <div className="flex items-center gap-2">
                        <span>{tTable('additionalInfo')}</span>
                        {getSortIcon('date')}
                      </div>
                    </TableHead>
                    <TableHead 
                      className="w-[150px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                      onClick={() => handleSortChange('date')}
                    >
                      <div className="flex items-center gap-2">
                        <span>{tTable('dateAdded')}</span>
                        {getSortIcon('date')}
                      </div>
                    </TableHead>
                    <TableHead className="w-[150px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider text-right">{tTable('actions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedEntries.length > 0 ? (
                    paginatedEntries.map((entry) => (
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
                              <span className="text-gray-400 italic">{tTable('noDescription')}</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm text-gray-600">
                            {getAdditionalInfo(entry) || '-'}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm text-gray-600">
                            {formatDateAdded(entry.dateAdded)}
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
                                  className="h-9 w-9 p-0 bg-red-50 text-red-600 rounded-md border-2 border-red-200 transition-all"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    if (entry.provisionalId && onDiscardProvisional) {
                                      onDiscardProvisional(entry.type, entry.provisionalId)
                                    }
                                  }}
                                  title={tActions('discard')}
                                >
                                  <X className="h-5 w-5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-9 w-9 p-0 bg-green-50 text-green-600 rounded-md border-2 border-green-200 transition-all"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    if (entry.provisionalId && onAcceptProvisional) {
                                      onAcceptProvisional(entry.type, entry.provisionalId)
                                    }
                                  }}
                                  title={tActions('acceptAndAdd')}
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
                                    className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity rounded-md"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      handleOpenEditDialog(entry.type, entry.originalIndex)
                                    }}
                                    title={tActions('editEntry')}
                                  >
                                    <Edit className="h-4 w-4" />
                                  </Button>
                                )}
                                {entry.originalIndex >= 0 && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity rounded-md"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setPendingDelete({ type: entry.type, index: entry.originalIndex })
                                    }}
                                    title={tActions('deleteEntry')}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                )}
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={6} className="px-5 py-12 text-center">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <Package className="h-12 w-12 text-gray-300" />
                          <p className="text-sm font-medium text-gray-700">{tEmpty('noMatches')}</p>
                          <p className="text-xs text-gray-500">{tEmpty('tryAdjusting')}</p>
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Pagination */}
          {sortedEntries.length > 0 && (
            <div className="mt-6 flex items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="text-sm text-gray-700 font-medium whitespace-nowrap">
                  {tPagination('showing')} <span className="text-palette-navy font-semibold">{startIndex + 1}</span> {tPagination('to')} <span className="text-palette-navy font-semibold">{Math.min(endIndex, sortedEntries.length)}</span> {tPagination('of')} <span className="text-palette-navy font-semibold">{sortedEntries.length}</span> {sortedEntries.length === 1 ? tPagination('entry') : tPagination('entries')}
                </div>
                {onRowsPerPageChange && (
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-gray-600 whitespace-nowrap">{tPagination('rowsPerPage')}</span>
                    <Select value={rowsPerPage.toString()} onValueChange={(value) => onRowsPerPageChange(Number(value))}>
                      <SelectTrigger className="w-20 h-8 text-sm border-gray-300 hover:border-gray-400 transition-colors">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="25">25</SelectItem>
                        <SelectItem value="50">50</SelectItem>
                        <SelectItem value="100">100</SelectItem>
                        <SelectItem value="200">200</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              {totalPages > 1 && onPageChange && (
                <div className="flex items-center">
                  <Pagination>
                    <PaginationContent>
                      <PaginationItem>
                        <PaginationPrevious
                          href="#"
                          onClick={(e) => {
                            e.preventDefault()
                            if (currentPage > 1) onPageChange(currentPage - 1)
                          }}
                          className={currentPage === 1 ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                        />
                      </PaginationItem>
                      
                      {(() => {
                        const pages: (number | 'ellipsis')[] = []
                        
                        // Always show first page
                        pages.push(1)
                        
                        // Add ellipsis if there's a gap after page 1
                        if (currentPage > 3) {
                          pages.push('ellipsis')
                        }
                        
                        // Add pages around current page
                        for (let i = Math.max(2, currentPage - 1); i <= Math.min(totalPages - 1, currentPage + 1); i++) {
                          if (i !== 1 && i !== totalPages) {
                            pages.push(i)
                          }
                        }
                        
                        // Add ellipsis if there's a gap before last page
                        if (currentPage < totalPages - 2) {
                          pages.push('ellipsis')
                        }
                        
                        // Always show last page (if more than 1 page)
                        if (totalPages > 1) {
                          pages.push(totalPages)
                        }
                        
                        // Remove duplicates
                        const uniquePages: (number | 'ellipsis')[] = []
                        let lastWasEllipsis = false
                        pages.forEach((page) => {
                          if (page === 'ellipsis') {
                            if (!lastWasEllipsis) {
                              uniquePages.push('ellipsis')
                              lastWasEllipsis = true
                            }
                          } else {
                            if (!uniquePages.includes(page)) {
                              uniquePages.push(page)
                              lastWasEllipsis = false
                            }
                          }
                        })
                        
                        return uniquePages.map((page, idx) => {
                          if (page === 'ellipsis') {
                            return (
                              <PaginationItem key={`ellipsis-${idx}`}>
                                <PaginationEllipsis />
                              </PaginationItem>
                            )
                          }
                          return (
                            <PaginationItem key={page}>
                              <PaginationLink
                                href="#"
                                onClick={(e) => {
                                  e.preventDefault()
                                  onPageChange(page)
                                }}
                                isActive={currentPage === page}
                                className={cn(
                                  "cursor-pointer",
                                  currentPage === page 
                                    ? "bg-palette-navy text-white border-0 shadow-sm hover:bg-palette-navy/90 font-semibold" 
                                    : "hover:bg-gray-100"
                                )}
                              >
                                {page}
                              </PaginationLink>
                            </PaginationItem>
                          )
                        })
                      })()}
                      
                      <PaginationItem>
                        <PaginationNext
                          href="#"
                          onClick={(e) => {
                            e.preventDefault()
                            if (currentPage < totalPages) onPageChange(currentPage + 1)
                          }}
                          className={currentPage === totalPages ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                        />
                      </PaginationItem>
                    </PaginationContent>
                  </Pagination>
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        /* Empty State */
        <div className="bg-white border border-gray-200 rounded-xl p-12 text-center">
          <Package className="h-12 w-12 text-gray-400 mx-auto mb-4" />
          <h3 className="text-lg font-semibold text-gray-700 mb-2">{tEmpty('noEntries')}</h3>
          <p className="text-gray-500 mb-4">{tEmpty('getStarted')}</p>
          <Button onClick={handleOpenAddDialog}>
            <Plus className="h-4 w-4 mr-2" />
            {t('addEntry')}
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
                  {editingIndex ? tDialog('edit') : tDialog('add')} {selectedType === 'product' ? tDialog('product') : selectedType === 'caseStudy' ? tDialog('caseStudy') : selectedType === 'metric' ? tDialog('metric') : selectedType === 'news' ? tDialog('news') : selectedType === 'asset' ? tDialog('asset') : t('addEntry')}
                </div>
              ) : (
                t('addEntry')
              )}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {renderForm()}
          </div>
          {selectedType && (
            <div className="flex justify-end gap-2 mt-6">
              <Button 
                variant="outline" 
                onClick={() => {
                  setDialogOpen(false)
                  resetForms()
                  setSelectedType(null)
                  setEditingIndex(null)
                }}
                className="bg-gray-100 border-gray-300 hover:bg-gray-200 text-gray-700"
              >
                {tDialog('cancel')}
              </Button>
              <Button 
                onClick={validateAndSave} 
                disabled={isSaving}
                className="bg-palette-navy hover:bg-palette-navy/90 text-white"
              >
                {isSaving ? tDialog('saving') : editingIndex ? tDialog('update') : tDialog('save')}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!pendingDelete}
        onOpenChange={(open) => { if (!open) setPendingDelete(null) }}
        onConfirm={async () => {
          if (pendingDelete) {
            await handleDelete(pendingDelete.type, pendingDelete.index)
            setPendingDelete(null)
          }
        }}
        variant="danger"
        title={tActions('deleteEntry')}
        description={tActions('deleteConfirm')}
        confirmLabel={tActions('deleteEntry')}
      />
    </div>
  )
}
