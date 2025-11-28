"use client"

import React, { useState, useEffect, useMemo } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { DatabaseService } from '@/services/database-service'
import { BrandDNA, KnowledgeBase, ProductService, CaseStudy, BusinessMetric, RecentNews, ContentAsset, ProvisionalProduct, ProvisionalCaseStudy, ProvisionalMetric, ProvisionalNews, ProvisionalAsset } from '@/types/database'
import { toast } from 'sonner'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { BusinessContextForm } from '@/components/forms/brand-dna/business-context-form'
import { Card, CardContent } from '@/components/ui/card'
import { FiltersSearch } from '@/components/ui/filters-search'
import { PageHeader } from '@/components/ui/page-header'
import { Globe, Package, Award, TrendingUp, Newspaper, FileText, Database } from 'lucide-react'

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
            // Load provisional items (suggestions) from Firestore
            setProvisionalProducts(Array.isArray(kb.provisionalProducts) ? kb.provisionalProducts : [])
            setProvisionalCaseStudies(Array.isArray(kb.provisionalCaseStudies) ? kb.provisionalCaseStudies : [])
            setProvisionalMetrics(Array.isArray(kb.provisionalMetrics) ? kb.provisionalMetrics : [])
            setProvisionalNews(Array.isArray(kb.provisionalNews) ? kb.provisionalNews : [])
            setProvisionalAssets(Array.isArray(kb.provisionalAssets) ? kb.provisionalAssets : [])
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

  // Save provisional items to Firestore
  const saveProvisionalItems = async (provisionalState: {
    provisionalProducts: ProvisionalProduct[]
    provisionalCaseStudies: ProvisionalCaseStudy[]
    provisionalMetrics: ProvisionalMetric[]
    provisionalNews: ProvisionalNews[]
    provisionalAssets: ProvisionalAsset[]
  }) => {
    if (!currentWorkspace) return

    try {
      // Load existing knowledge base
      const kbDoc = await DatabaseService.getDoc(
        `knowledge_base/${currentWorkspace.id}`
      )
      
      // Build the knowledge base object, preserving existing fields
      const kb: Record<string, unknown> = {
        workspaceId: currentWorkspace.id,
      }

      if (kbDoc.exists()) {
        const existingData = kbDoc.data()
        // Preserve all existing fields except provisional ones
        Object.keys(existingData).forEach(key => {
          if (key !== 'provisionalProducts' && key !== 'provisionalCaseStudies' && 
              key !== 'provisionalMetrics' && key !== 'provisionalNews' && 
              key !== 'provisionalAssets' && key !== 'updatedAt') {
            kb[key] = existingData[key]
          }
        })
      } else {
        kb.createdAt = new Date()
      }

      // Set provisional arrays (even if empty, to ensure they're saved)
      if (provisionalState.provisionalProducts.length > 0) {
        kb.provisionalProducts = provisionalState.provisionalProducts
      } else {
        delete kb.provisionalProducts
      }
      
      if (provisionalState.provisionalCaseStudies.length > 0) {
        kb.provisionalCaseStudies = provisionalState.provisionalCaseStudies
      } else {
        delete kb.provisionalCaseStudies
      }
      
      if (provisionalState.provisionalMetrics.length > 0) {
        kb.provisionalMetrics = provisionalState.provisionalMetrics
      } else {
        delete kb.provisionalMetrics
      }
      
      if (provisionalState.provisionalNews.length > 0) {
        kb.provisionalNews = provisionalState.provisionalNews
      } else {
        delete kb.provisionalNews
      }
      
      if (provisionalState.provisionalAssets.length > 0) {
        kb.provisionalAssets = provisionalState.provisionalAssets
      } else {
        delete kb.provisionalAssets
      }

      kb.updatedAt = new Date()

      // Save to knowledge_base collection
      await DatabaseService.setDoc(
        `knowledge_base/${currentWorkspace.id}`,
        kb
      )
    } catch (error) {
      console.error('[Knowledge Base] Error saving provisional items:', error)
      // Don't show error toast - this is a background operation
    }
  }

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
      const updatedProvisionalProducts = newProducts.length > 0 
        ? [...newProducts, ...provisionalProducts]
        : provisionalProducts
      const updatedProvisionalCaseStudies = newCaseStudies.length > 0
        ? [...newCaseStudies, ...provisionalCaseStudies]
        : provisionalCaseStudies
      const updatedProvisionalMetrics = newMetrics.length > 0
        ? [...newMetrics, ...provisionalMetrics]
        : provisionalMetrics
      const updatedProvisionalNews = newNews.length > 0
        ? [...newNews, ...provisionalNews]
        : provisionalNews
      const updatedProvisionalAssets = newAssets.length > 0
        ? [...newAssets, ...provisionalAssets]
        : provisionalAssets

      // Update state
      if (newProducts.length > 0) {
        setProvisionalProducts(updatedProvisionalProducts)
      }
      if (newCaseStudies.length > 0) {
        setProvisionalCaseStudies(updatedProvisionalCaseStudies)
      }
      if (newMetrics.length > 0) {
        setProvisionalMetrics(updatedProvisionalMetrics)
      }
      if (newNews.length > 0) {
        setProvisionalNews(updatedProvisionalNews)
      }
      if (newAssets.length > 0) {
        setProvisionalAssets(updatedProvisionalAssets)
      }

      // Save provisional items to Firestore so they persist across reloads
      if (newProducts.length > 0 || newCaseStudies.length > 0 || newMetrics.length > 0 || 
          newNews.length > 0 || newAssets.length > 0) {
        await saveProvisionalItems({
          provisionalProducts: updatedProvisionalProducts,
          provisionalCaseStudies: updatedProvisionalCaseStudies,
          provisionalMetrics: updatedProvisionalMetrics,
          provisionalNews: updatedProvisionalNews,
          provisionalAssets: updatedProvisionalAssets,
        })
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
        // Find the item first (before state update)
        const provisionalItem = provisionalProducts.find(p => p._provisionalId === provisionalId)
        if (!provisionalItem) {
          console.warn('[Knowledge Base] Product not found in provisional list:', provisionalId)
          return
        }
        
        // Remove provisional properties
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { _provisional, _provisionalId, ...itemToAccept } = provisionalItem
        
        // Update state to remove the provisional item
        const updatedProvisionalProducts = provisionalProducts.filter(p => p._provisionalId !== provisionalId)
        setProvisionalProducts(updatedProvisionalProducts)
        
        // Load existing products from database to ensure we merge correctly
        const kbDoc = await DatabaseService.getDoc(
          `knowledge_base/${currentWorkspace!.id}`
        )
        
        let existingProducts: ProductService[] = []
        if (kbDoc.exists()) {
          const existingData = kbDoc.data() as KnowledgeBase
          existingProducts = existingData.products || []
        }
        
        // Merge: existing products from DB + new product being accepted
        const mergedProducts = [itemToAccept, ...existingProducts]
        
        // Update state
        setProducts(mergedProducts)
        
        console.log('[Knowledge Base] Accepting product:', {
          provisionalId,
          productName: itemToAccept.name,
          existingProductsFromDB: existingProducts.length,
          existingProducts: existingProducts.map(p => p.name),
          mergedProductsCount: mergedProducts.length,
          mergedProducts: mergedProducts.map(p => p.name)
        })
        
        // Save with the merged products list (existing + new)
        await handleSaveWithState({
          products: mergedProducts,
          caseStudies,
          metrics,
          recentNews,
          contentAssets
        }, true)
        
        // Save updated provisional items (without the accepted one)
        await saveProvisionalItems({
          provisionalProducts: updatedProvisionalProducts,
          provisionalCaseStudies,
          provisionalMetrics,
          provisionalNews,
          provisionalAssets,
        })
        
        toast.success(`Added "${itemToAccept.name}" to your products`)
      } else if (type === 'caseStudy') {
        // Find the item first (before state update)
        const provisionalItem = provisionalCaseStudies.find(cs => cs._provisionalId === provisionalId)
        if (!provisionalItem) {
          console.warn('[Knowledge Base] Case study not found in provisional list:', provisionalId)
          return
        }
        
        // Remove provisional properties
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { _provisional, _provisionalId, ...itemToAccept } = provisionalItem
        
        // Update state to remove the provisional item
        const updatedProvisionalCaseStudies = provisionalCaseStudies.filter(cs => cs._provisionalId !== provisionalId)
        setProvisionalCaseStudies(updatedProvisionalCaseStudies)
        
        // Load existing case studies from database
        const kbDoc = await DatabaseService.getDoc(
          `knowledge_base/${currentWorkspace!.id}`
        )
        
        let existingCaseStudies: CaseStudy[] = []
        if (kbDoc.exists()) {
          const existingData = kbDoc.data() as KnowledgeBase
          existingCaseStudies = existingData.caseStudies || []
        }
        
        const mergedCaseStudies = [itemToAccept, ...existingCaseStudies]
        setCaseStudies(mergedCaseStudies)
        
        await handleSaveWithState({
          products,
          caseStudies: mergedCaseStudies,
          metrics,
          recentNews,
          contentAssets
        }, true)
        
        // Save updated provisional items (without the accepted one)
        await saveProvisionalItems({
          provisionalProducts,
          provisionalCaseStudies: updatedProvisionalCaseStudies,
          provisionalMetrics,
          provisionalNews,
          provisionalAssets,
        })
        
        toast.success(`Added "${itemToAccept.customerName}" to your case studies`)
      } else if (type === 'metric') {
        // Find the item first (before state update)
        const provisionalItem = provisionalMetrics.find(m => m._provisionalId === provisionalId)
        if (!provisionalItem) {
          console.warn('[Knowledge Base] Metric not found in provisional list:', provisionalId)
          return
        }
        
        // Remove provisional properties
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { _provisional, _provisionalId, ...itemToAccept } = provisionalItem
        
        // Update state to remove the provisional item
        const updatedProvisionalMetrics = provisionalMetrics.filter(m => m._provisionalId !== provisionalId)
        setProvisionalMetrics(updatedProvisionalMetrics)
        
        // Load existing metrics from database
        const kbDoc = await DatabaseService.getDoc(
          `knowledge_base/${currentWorkspace!.id}`
        )
        
        let existingMetrics: BusinessMetric[] = []
        if (kbDoc.exists()) {
          const existingData = kbDoc.data() as KnowledgeBase
          existingMetrics = existingData.metrics || []
        }
        
        const mergedMetrics = [itemToAccept, ...existingMetrics]
        setMetrics(mergedMetrics)
        
        await handleSaveWithState({
          products,
          caseStudies,
          metrics: mergedMetrics,
          recentNews,
          contentAssets
        }, true)
        
        // Save updated provisional items (without the accepted one)
        await saveProvisionalItems({
          provisionalProducts,
          provisionalCaseStudies,
          provisionalMetrics: updatedProvisionalMetrics,
          provisionalNews,
          provisionalAssets,
        })
        
        toast.success('Added metric to your knowledge base')
      } else if (type === 'news') {
        // Find the item first (before state update)
        const provisionalItem = provisionalNews.find(n => n._provisionalId === provisionalId)
        if (!provisionalItem) {
          console.warn('[Knowledge Base] News item not found in provisional list:', provisionalId)
          return
        }
        
        // Remove provisional properties
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { _provisional, _provisionalId, ...itemToAccept } = provisionalItem
        
        // Update state to remove the provisional item
        const updatedProvisionalNews = provisionalNews.filter(n => n._provisionalId !== provisionalId)
        setProvisionalNews(updatedProvisionalNews)
        
        // Load existing news from database
        const kbDoc = await DatabaseService.getDoc(
          `knowledge_base/${currentWorkspace!.id}`
        )
        
        let existingNews: RecentNews[] = []
        if (kbDoc.exists()) {
          const existingData = kbDoc.data() as KnowledgeBase
          existingNews = existingData.recentNews || []
        }
        
        const mergedNews = [itemToAccept, ...existingNews]
        setRecentNews(mergedNews)
        
        await handleSaveWithState({
          products,
          caseStudies,
          metrics,
          recentNews: mergedNews,
          contentAssets
        }, true)
        
        // Save updated provisional items (without the accepted one)
        await saveProvisionalItems({
          provisionalProducts,
          provisionalCaseStudies,
          provisionalMetrics,
          provisionalNews: updatedProvisionalNews,
          provisionalAssets,
        })
        
        toast.success(`Added "${itemToAccept.headline}" to your news`)
      } else if (type === 'asset') {
        // Find the item first (before state update)
        const provisionalItem = provisionalAssets.find(a => a._provisionalId === provisionalId)
        if (!provisionalItem) {
          console.warn('[Knowledge Base] Content asset not found in provisional list:', provisionalId)
          return
        }
        
        // Remove provisional properties
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { _provisional, _provisionalId, ...itemToAccept } = provisionalItem
        
        // Update state to remove the provisional item
        const updatedProvisionalAssets = provisionalAssets.filter(a => a._provisionalId !== provisionalId)
        setProvisionalAssets(updatedProvisionalAssets)
        
        // Load existing assets from database
        const kbDoc = await DatabaseService.getDoc(
          `knowledge_base/${currentWorkspace!.id}`
        )
        
        let existingAssets: ContentAsset[] = []
        if (kbDoc.exists()) {
          const existingData = kbDoc.data() as KnowledgeBase
          existingAssets = existingData.contentAssets || []
        }
        
        const mergedAssets = [itemToAccept, ...existingAssets]
        setContentAssets(mergedAssets)
        
        await handleSaveWithState({
          products,
          caseStudies,
          metrics,
          recentNews,
          contentAssets: mergedAssets
        }, true)
        
        // Save updated provisional items (without the accepted one)
        await saveProvisionalItems({
          provisionalProducts,
          provisionalCaseStudies,
          provisionalMetrics,
          provisionalNews,
          provisionalAssets: updatedProvisionalAssets,
        })
        
        toast.success(`Added "${itemToAccept.title}" to your content assets`)
      }
    } catch (error) {
      console.error('[Knowledge Base] Error accepting provisional item:', error)
      toast.error('Failed to add item')
    }
  }

  // Discard provisional items
  const handleDiscardProvisional = async (
    type: 'product' | 'caseStudy' | 'metric' | 'news' | 'asset',
    provisionalId: string
  ) => {
    try {
      let updatedProvisionalProducts = provisionalProducts
      let updatedProvisionalCaseStudies = provisionalCaseStudies
      let updatedProvisionalMetrics = provisionalMetrics
      let updatedProvisionalNews = provisionalNews
      let updatedProvisionalAssets = provisionalAssets

      if (type === 'product') {
        const item = provisionalProducts.find(p => p._provisionalId === provisionalId)
        updatedProvisionalProducts = provisionalProducts.filter(p => p._provisionalId !== provisionalId)
        setProvisionalProducts(updatedProvisionalProducts)
        if (item) {
          toast.success(`Discarded "${item.name}"`)
        }
      } else if (type === 'caseStudy') {
        const item = provisionalCaseStudies.find(cs => cs._provisionalId === provisionalId)
        updatedProvisionalCaseStudies = provisionalCaseStudies.filter(cs => cs._provisionalId !== provisionalId)
        setProvisionalCaseStudies(updatedProvisionalCaseStudies)
        if (item) {
          toast.success(`Discarded "${item.customerName}"`)
        }
      } else if (type === 'metric') {
        const item = provisionalMetrics.find(m => m._provisionalId === provisionalId)
        updatedProvisionalMetrics = provisionalMetrics.filter(m => m._provisionalId !== provisionalId)
        setProvisionalMetrics(updatedProvisionalMetrics)
        if (item) {
          toast.success('Discarded metric')
        }
      } else if (type === 'news') {
        const item = provisionalNews.find(n => n._provisionalId === provisionalId)
        updatedProvisionalNews = provisionalNews.filter(n => n._provisionalId !== provisionalId)
        setProvisionalNews(updatedProvisionalNews)
        if (item) {
          toast.success(`Discarded "${item.headline}"`)
        }
      } else if (type === 'asset') {
        const item = provisionalAssets.find(a => a._provisionalId === provisionalId)
        updatedProvisionalAssets = provisionalAssets.filter(a => a._provisionalId !== provisionalId)
        setProvisionalAssets(updatedProvisionalAssets)
        if (item) {
          toast.success(`Discarded "${item.title}"`)
        }
      }

      // Save updated provisional items to Firestore
      await saveProvisionalItems({
        provisionalProducts: updatedProvisionalProducts,
        provisionalCaseStudies: updatedProvisionalCaseStudies,
        provisionalMetrics: updatedProvisionalMetrics,
        provisionalNews: updatedProvisionalNews,
        provisionalAssets: updatedProvisionalAssets,
      })
    } catch (error) {
      console.error('[Knowledge Base] Error discarding provisional item:', error)
      toast.error('Failed to discard item')
    }
  }

  // Save knowledge base data with explicit state (avoids stale closures)
  const handleSaveWithState = async (
    state: {
      products: ProductService[]
      caseStudies: CaseStudy[]
      metrics: BusinessMetric[]
      recentNews: RecentNews[]
      contentAssets: ContentAsset[]
    },
    suppressToast?: boolean
  ) => {
    if (!currentWorkspace) return

    setIsSaving(true)
    try {
      console.log('[Knowledge Base] Saving with state:', {
        productsCount: state.products.length,
        products: state.products.map(p => p.name),
        caseStudiesCount: state.caseStudies.length,
        metricsCount: state.metrics.length,
        newsCount: state.recentNews.length,
        assetsCount: state.contentAssets.length
      })

      // Load existing knowledge base
      const kbDoc = await DatabaseService.getDoc(
        `knowledge_base/${currentWorkspace.id}`
      )
      
      // Build the knowledge base object, preserving existing fields
      const kb: Record<string, unknown> = {
        workspaceId: currentWorkspace.id,
      }

      if (kbDoc.exists()) {
        const existingData = kbDoc.data()
        console.log('[Knowledge Base] Existing data:', {
          hasProducts: !!existingData.products,
          existingProductsCount: existingData.products?.length || 0,
          existingProducts: existingData.products?.map((p: ProductService) => p.name) || []
        })
        
        // Preserve all existing fields except the ones we're updating
        Object.keys(existingData).forEach(key => {
          if (key !== 'products' && key !== 'caseStudies' && key !== 'metrics' && 
              key !== 'recentNews' && key !== 'contentAssets' && key !== 'updatedAt') {
            kb[key] = existingData[key]
          }
        })
      } else {
        kb.createdAt = new Date()
        console.log('[Knowledge Base] Creating new knowledge base document')
      }

      // Always set the arrays (even if empty, to ensure they're saved)
      if (state.products.length > 0) kb.products = state.products
      else delete kb.products
      
      if (state.caseStudies.length > 0) kb.caseStudies = state.caseStudies
      else delete kb.caseStudies
      
      if (state.metrics.length > 0) kb.metrics = state.metrics
      else delete kb.metrics
      
      if (state.recentNews.length > 0) kb.recentNews = state.recentNews
      else delete kb.recentNews
      
      if (state.contentAssets.length > 0) kb.contentAssets = state.contentAssets
      else delete kb.contentAssets

      console.log('[Knowledge Base] Final data to save:', {
        productsCount: (kb.products as ProductService[])?.length || 0,
        products: (kb.products as ProductService[])?.map(p => p.name) || []
      })

      // Save to knowledge_base collection
      await DatabaseService.setDoc(
        `knowledge_base/${currentWorkspace.id}`,
        kb
      )

      // Verify the save
      const verifyDoc = await DatabaseService.getDoc(
        `knowledge_base/${currentWorkspace.id}`
      )
      if (verifyDoc.exists()) {
        const savedData = verifyDoc.data()
        console.log('[Knowledge Base] Verification - saved data:', {
          productsCount: savedData.products?.length || 0,
          products: savedData.products?.map((p: ProductService) => p.name) || []
        })
      }

      if (!suppressToast) {
        toast.success('Knowledge base saved successfully!')
      }
    } catch (error) {
      console.error('[Knowledge Base] Error saving knowledge base:', error)
      toast.error('Failed to save knowledge base')
      throw error
    } finally {
      setIsSaving(false)
    }
  }

  // Save knowledge base data to knowledge_base collection (uses current state)
  const handleSave = async (suppressToast?: boolean) => {
    await handleSaveWithState({
      products,
      caseStudies,
      metrics,
      recentNews,
      contentAssets
    }, suppressToast)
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

