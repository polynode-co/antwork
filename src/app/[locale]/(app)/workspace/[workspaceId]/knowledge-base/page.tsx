"use client"

import React, { useState, useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useBackgroundJobs } from '@/contexts/background-jobs-context'
import { useActiveSyncJob } from '@/hooks/use-active-sync-job'
import { DatabaseService } from '@/services/database-service'
import { BrandDNA, KnowledgeBase, ProductService, CaseStudy, BusinessMetric, RecentNews, ContentAsset, ProvisionalProduct, ProvisionalCaseStudy, ProvisionalMetric, ProvisionalNews, ProvisionalAsset } from '@/types/database'
import { toast } from 'sonner'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { BusinessContextForm } from '@/components/forms/brand-dna/business-context-form'
import { PageHeader } from '@/components/ui/page-header'
import { Globe, Database } from 'lucide-react'

export default function KnowledgeBasePage() {
  const t = useTranslations('knowledgeBase')
  const tSyncMessages = useTranslations('knowledgeBase.syncMessages')
  const { currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  const { addJob, updateJob, jobs } = useBackgroundJobs()
  const { activeJob: activeSyncJob } = useActiveSyncJob(currentWorkspace?.id || null)
  const [isLoading, setIsLoading] = useState(true)
  const [, setIsSaving] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [websiteUrl, setWebsiteUrl] = useState<string>('')
  const [syncQuota, setSyncQuota] = useState<{
    limit: number
    used: number
    remaining: number
    canSync: boolean
    lastSyncAt: string | null
  } | null>(null)
  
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
  const [searchQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<string[]>([])
  const [sortBy, setSortBy] = useState<'type' | 'title' | 'date'>('type')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc')
  const [currentPage, setCurrentPage] = useState(1)
  const [rowsPerPage, setRowsPerPage] = useState(25)

  // Check for active sync job and update syncing state
  useEffect(() => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'knowledge-base/page.tsx:59',message:'Active sync job changed',data:{hasJob:!!activeSyncJob,jobId:activeSyncJob?.id,jobStatus:activeSyncJob?.status},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A,C'})}).catch(()=>{});
    // #endregion
    
    if (activeSyncJob && (activeSyncJob.status === 'pending' || activeSyncJob.status === 'processing')) {
      setIsSyncing(true)
    } else {
      setIsSyncing(false)
    }
  }, [activeSyncJob])

  // Track processed job IDs to avoid duplicate processing
  const processedJobIdsRef = useRef<Set<string>>(new Set())

  // Listen for sync job completion and refresh data
  useEffect(() => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'knowledge-base/page.tsx:71',message:'Job completion effect triggered',data:{hasJob:!!activeSyncJob,jobId:activeSyncJob?.id,jobStatus:activeSyncJob?.status,alreadyProcessed:activeSyncJob?processedJobIdsRef.current.has(activeSyncJob.id):null},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
    // #endregion
    
    if (!activeSyncJob) return

    // Skip if we've already processed this job
    if (processedJobIdsRef.current.has(activeSyncJob.id)) {
      return
    }

    if (activeSyncJob.status === 'completed') {
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'knowledge-base/page.tsx:83',message:'Job completed, starting refresh',data:{jobId:activeSyncJob.id},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
      // #endregion
      
      // Mark as processed
      processedJobIdsRef.current.add(activeSyncJob.id)

      // Update background job context - find the running knowledge-base-sync job for this workspace
      const runningBgJob = jobs.find(
        job => job.type === 'knowledge-base-sync' && 
               job.workspaceId === currentWorkspace?.id && 
               (job.status === 'running' || job.status === 'pending')
      )
      
      if (runningBgJob) {
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'knowledge-base/page.tsx:96',message:'Updating background job to completed',data:{bgJobId:runningBgJob.id,firestoreJobId:activeSyncJob.id},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'D'})}).catch(()=>{});
        // #endregion
        
        updateJob(runningBgJob.id, { status: 'completed' })
      }

      // Job completed - refresh knowledge base data
      const refreshData = async () => {
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'knowledge-base/page.tsx:104',message:'refreshData called',data:{hasWorkspace:!!currentWorkspace,workspaceId:currentWorkspace?.id},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C,E'})}).catch(()=>{});
        // #endregion
        
        if (!currentWorkspace) {
          // #region agent log
          fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'knowledge-base/page.tsx:116',message:'No currentWorkspace, returning early',data:{},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'E'})}).catch(()=>{});
          // #endregion
          return
        }

        try {
          // #region agent log
          fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'knowledge-base/page.tsx:123',message:'About to call DatabaseService.getDoc',data:{path:`knowledge_base/${currentWorkspace.id}`},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'E'})}).catch(()=>{});
          // #endregion
          
          const kbDoc = await DatabaseService.getDoc(
            `knowledge_base/${currentWorkspace.id}`
          )
          
          // #region agent log
          fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'knowledge-base/page.tsx:131',message:'KB document fetched',data:{exists:kbDoc.exists(),docId:kbDoc.id},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B,E'})}).catch(()=>{});
          // #endregion
          
          if (kbDoc.exists()) {
            const kb = kbDoc.data() as KnowledgeBase
            
            // #region agent log
            fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'knowledge-base/page.tsx:118',message:'KB data extracted',data:{provisionalProductsCount:kb.provisionalProducts?.length||0,provisionalCaseStudiesCount:kb.provisionalCaseStudies?.length||0,provisionalMetricsCount:kb.provisionalMetrics?.length||0,provisionalNewsCount:kb.provisionalNews?.length||0,provisionalAssetsCount:kb.provisionalAssets?.length||0},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B,C'})}).catch(()=>{});
            // #endregion
            
            setProducts(Array.isArray(kb.products) ? kb.products : [])
            setCaseStudies(Array.isArray(kb.caseStudies) ? kb.caseStudies : [])
            setMetrics(Array.isArray(kb.metrics) ? kb.metrics : [])
            setRecentNews(Array.isArray(kb.recentNews) ? kb.recentNews : [])
            setContentAssets(Array.isArray(kb.contentAssets) ? kb.contentAssets : [])
            // Load provisional items
            setProvisionalProducts(Array.isArray(kb.provisionalProducts) ? kb.provisionalProducts : [])
            setProvisionalCaseStudies(Array.isArray(kb.provisionalCaseStudies) ? kb.provisionalCaseStudies : [])
            setProvisionalMetrics(Array.isArray(kb.provisionalMetrics) ? kb.provisionalMetrics : [])
            setProvisionalNews(Array.isArray(kb.provisionalNews) ? kb.provisionalNews : [])
            setProvisionalAssets(Array.isArray(kb.provisionalAssets) ? kb.provisionalAssets : [])

            // #region agent log
            fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'knowledge-base/page.tsx:155',message:'Data refresh completed',data:{totalNew:activeSyncJob.result?.totalNew,provisionalProductsCount:kb.provisionalProducts?.length||0,provisionalCaseStudiesCount:kb.provisionalCaseStudies?.length||0},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
            // #endregion
            
            // Note: No toast notifications - the background job component handles UI feedback
          }

          // Refresh sync quota
          if (user && currentWorkspace) {
            try {
              const token = await user.getIdToken()
              const quotaResponse = await fetch(`/api/workspace/${currentWorkspace.id}/sync-quota`, {
                headers: {
                  'Authorization': `Bearer ${token}`,
                },
              })
              
              if (quotaResponse.ok) {
                const quota = await quotaResponse.json()
                setSyncQuota(quota)
              }
            } catch (error) {
              console.error('Error refreshing sync quota:', error)
            }
          }
        } catch (error) {
          // #region agent log
          fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'knowledge-base/page.tsx:178',message:'Error in refreshData',data:{error:error instanceof Error?error.message:String(error),stack:error instanceof Error?error.stack:undefined},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'E'})}).catch(()=>{});
          // #endregion
          console.error('Error refreshing knowledge base after sync:', error)
        }
      }

      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'knowledge-base/page.tsx:186',message:'About to call refreshData',data:{},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
      // #endregion
      
      refreshData()
    } else if (activeSyncJob.status === 'failed') {
      // Mark as processed
      processedJobIdsRef.current.add(activeSyncJob.id)
      
      // Show error message
      toast.error(activeSyncJob.error || tSyncMessages('syncError'))
    }
  }, [activeSyncJob, currentWorkspace, user, tSyncMessages, jobs, updateJob])

  // Load sync quota
  useEffect(() => {
    const loadSyncQuota = async () => {
      if (!currentWorkspace || !user) return
      
      try {
        const token = await user.getIdToken()
        const response = await fetch(`/api/workspace/${currentWorkspace.id}/sync-quota`, {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        })
        
        if (response.ok) {
          const quota = await response.json()
          setSyncQuota(quota)
        } else {
          console.warn('Failed to load sync quota:', response.statusText)
        }
      } catch (error) {
        console.error('Error loading sync quota:', error)
      }
    }
    
    loadSyncQuota()
  }, [currentWorkspace, user])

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
            toast.error(tSyncMessages('permissionDenied'))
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
  }, [currentWorkspace, tSyncMessages])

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

  // Sync knowledge base from website (background job)
  const handleSyncFromWebsite = async () => {
    if (!currentWorkspace || !user || !websiteUrl) {
      toast.error('Website URL is required. Please add it in Brand DNA settings.')
      return
    }

    // Check if sync is already in progress
    if (isSyncing || (activeSyncJob && (activeSyncJob.status === 'pending' || activeSyncJob.status === 'processing'))) {
      toast.info('Sync is already in progress')
      return
    }

    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/ai/knowledge-base/sync-background', {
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
        const errorMessage = errorData.error || 'Failed to start sync'
        
        // If quota exceeded, refresh quota to show updated status
        if (response.status === 403 && errorMessage.includes('sync limit')) {
          if (user && currentWorkspace) {
            try {
              const token = await user.getIdToken()
              const quotaResponse = await fetch(`/api/workspace/${currentWorkspace.id}/sync-quota`, {
                headers: {
                  'Authorization': `Bearer ${token}`,
                },
              })
              
              if (quotaResponse.ok) {
                const quota = await quotaResponse.json()
                setSyncQuota(quota)
              }
            } catch (error) {
              console.error('Error refreshing sync quota:', error)
            }
          }
        }
        
        throw new Error(errorMessage)
      }

      const responseData = await response.json()

      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'knowledge-base/page.tsx:415',message:'Sync API response received',data:{jobId:responseData.jobId,success:responseData.success},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'D'})}).catch(()=>{});
      // #endregion

      // Add background job to context for UI tracking
      const bgJobId = addJob({
        type: 'knowledge-base-sync',
        title: 'Syncing Knowledge Base',
        description: `Syncing from ${websiteUrl}`,
        workspaceId: currentWorkspace.id,
        redirectTo: `/workspace/${currentWorkspace.id}/knowledge-base`,
      })

      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'knowledge-base/page.tsx:426',message:'Background job added to context',data:{bgJobId,firestoreJobId:responseData.jobId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'D'})}).catch(()=>{});
      // #endregion

      toast.success('Sync started in background. You can continue working while it completes.')
    } catch (error) {
      console.error('Error starting knowledge base sync:', error)
      toast.error(error instanceof Error ? error.message : tSyncMessages('syncError'))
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
        
        // Toast removed - no individual notifications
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
        
        // Toast removed - no individual notifications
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
        
        // Toast removed - no individual notifications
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
        
        // Toast removed - no individual notifications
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
        
        // Toast removed - no individual notifications
      }
    } catch (error) {
      console.error('[Knowledge Base] Error accepting provisional item:', error)
      toast.error(t('actions.addError'))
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
        updatedProvisionalProducts = provisionalProducts.filter(p => p._provisionalId !== provisionalId)
        setProvisionalProducts(updatedProvisionalProducts)
        // Toast removed - no individual notifications
      } else if (type === 'caseStudy') {
        updatedProvisionalCaseStudies = provisionalCaseStudies.filter(cs => cs._provisionalId !== provisionalId)
        setProvisionalCaseStudies(updatedProvisionalCaseStudies)
        // Toast removed - no individual notifications
      } else if (type === 'metric') {
        updatedProvisionalMetrics = provisionalMetrics.filter(m => m._provisionalId !== provisionalId)
        setProvisionalMetrics(updatedProvisionalMetrics)
        // Toast removed - no individual notifications
      } else if (type === 'news') {
        updatedProvisionalNews = provisionalNews.filter(n => n._provisionalId !== provisionalId)
        setProvisionalNews(updatedProvisionalNews)
        // Toast removed - no individual notifications
      } else if (type === 'asset') {
        updatedProvisionalAssets = provisionalAssets.filter(a => a._provisionalId !== provisionalId)
        setProvisionalAssets(updatedProvisionalAssets)
        // Toast removed - no individual notifications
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
      toast.error(t('actions.discardError'))
    }
  }

  // Batch discard all provisional items at once
  const handleDiscardAllProvisional = async (
    items: Array<{ type: 'product' | 'caseStudy' | 'metric' | 'news' | 'asset'; provisionalId: string }>
  ) => {
    if (!currentWorkspace || items.length === 0) return

    try {
      // Remove all items from provisional state
      const updatedProvisionalProducts = provisionalProducts.filter(
        p => !items.some(item => item.type === 'product' && item.provisionalId === p._provisionalId)
      )
      const updatedProvisionalCaseStudies = provisionalCaseStudies.filter(
        cs => !items.some(item => item.type === 'caseStudy' && item.provisionalId === cs._provisionalId)
      )
      const updatedProvisionalMetrics = provisionalMetrics.filter(
        m => !items.some(item => item.type === 'metric' && item.provisionalId === m._provisionalId)
      )
      const updatedProvisionalNews = provisionalNews.filter(
        n => !items.some(item => item.type === 'news' && item.provisionalId === n._provisionalId)
      )
      const updatedProvisionalAssets = provisionalAssets.filter(
        a => !items.some(item => item.type === 'asset' && item.provisionalId === a._provisionalId)
      )

      setProvisionalProducts(updatedProvisionalProducts)
      setProvisionalCaseStudies(updatedProvisionalCaseStudies)
      setProvisionalMetrics(updatedProvisionalMetrics)
      setProvisionalNews(updatedProvisionalNews)
      setProvisionalAssets(updatedProvisionalAssets)

      // Save updated provisional items
      await saveProvisionalItems({
        provisionalProducts: updatedProvisionalProducts,
        provisionalCaseStudies: updatedProvisionalCaseStudies,
        provisionalMetrics: updatedProvisionalMetrics,
        provisionalNews: updatedProvisionalNews,
        provisionalAssets: updatedProvisionalAssets,
      })

      toast.success(items.length === 1 
        ? t('actions.rejectSuccess', { count: items.length })
        : t('actions.rejectSuccessPlural', { count: items.length }))
    } catch (error) {
      console.error('[Knowledge Base] Error discarding all provisional items:', error)
      toast.error(t('actions.rejectError'))
    }
  }

  // Batch accept all provisional items at once to prevent duplicates
  const handleAcceptAllProvisional = async (
    items: Array<{ type: 'product' | 'caseStudy' | 'metric' | 'news' | 'asset'; provisionalId: string }>
  ) => {
    if (!currentWorkspace || items.length === 0) return

    try {
      // Load existing knowledge base state once
      const kbDoc = await DatabaseService.getDoc(
        `knowledge_base/${currentWorkspace.id}`
      )
      
      let existingProducts: ProductService[] = []
      let existingCaseStudies: CaseStudy[] = []
      let existingMetrics: BusinessMetric[] = []
      let existingNews: RecentNews[] = []
      let existingAssets: ContentAsset[] = []
      
      if (kbDoc.exists()) {
        const existingData = kbDoc.data() as KnowledgeBase
        existingProducts = existingData.products || []
        existingCaseStudies = existingData.caseStudies || []
        existingMetrics = existingData.metrics || []
        existingNews = existingData.recentNews || []
        existingAssets = existingData.contentAssets || []
      }

      // Collect all items to accept, grouped by type
      const productsToAccept: ProductService[] = []
      const caseStudiesToAccept: CaseStudy[] = []
      const metricsToAccept: BusinessMetric[] = []
      const newsToAccept: RecentNews[] = []
      const assetsToAccept: ContentAsset[] = []

      // Track provisional IDs to remove
      const provisionalIdsToRemove = {
        products: new Set<string>(),
        caseStudies: new Set<string>(),
        metrics: new Set<string>(),
        news: new Set<string>(),
        assets: new Set<string>(),
      }

      // Process each item
      for (const item of items) {
        if (item.type === 'product') {
          const provisionalItem = provisionalProducts.find(p => p._provisionalId === item.provisionalId)
          if (provisionalItem) {
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const { _provisional, _provisionalId, ...itemToAccept } = provisionalItem
            productsToAccept.push(itemToAccept)
            provisionalIdsToRemove.products.add(item.provisionalId)
          }
        } else if (item.type === 'caseStudy') {
          const provisionalItem = provisionalCaseStudies.find(cs => cs._provisionalId === item.provisionalId)
          if (provisionalItem) {
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const { _provisional, _provisionalId, ...itemToAccept } = provisionalItem
            caseStudiesToAccept.push(itemToAccept)
            provisionalIdsToRemove.caseStudies.add(item.provisionalId)
          }
        } else if (item.type === 'metric') {
          const provisionalItem = provisionalMetrics.find(m => m._provisionalId === item.provisionalId)
          if (provisionalItem) {
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const { _provisional, _provisionalId, ...itemToAccept } = provisionalItem
            metricsToAccept.push(itemToAccept)
            provisionalIdsToRemove.metrics.add(item.provisionalId)
          }
        } else if (item.type === 'news') {
          const provisionalItem = provisionalNews.find(n => n._provisionalId === item.provisionalId)
          if (provisionalItem) {
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const { _provisional, _provisionalId, ...itemToAccept } = provisionalItem
            newsToAccept.push(itemToAccept)
            provisionalIdsToRemove.news.add(item.provisionalId)
          }
        } else if (item.type === 'asset') {
          const provisionalItem = provisionalAssets.find(a => a._provisionalId === item.provisionalId)
          if (provisionalItem) {
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const { _provisional, _provisionalId, ...itemToAccept } = provisionalItem
            assetsToAccept.push(itemToAccept)
            provisionalIdsToRemove.assets.add(item.provisionalId)
          }
        }
      }

      // Merge all accepted items with existing items
      const mergedProducts = [...productsToAccept, ...existingProducts]
      const mergedCaseStudies = [...caseStudiesToAccept, ...existingCaseStudies]
      const mergedMetrics = [...metricsToAccept, ...existingMetrics]
      const mergedNews = [...newsToAccept, ...existingNews]
      const mergedAssets = [...assetsToAccept, ...existingAssets]

      // Update state
      setProducts(mergedProducts)
      setCaseStudies(mergedCaseStudies)
      setMetrics(mergedMetrics)
      setRecentNews(mergedNews)
      setContentAssets(mergedAssets)

      // Remove accepted items from provisional state
      const updatedProvisionalProducts = provisionalProducts.filter(
        p => !provisionalIdsToRemove.products.has(p._provisionalId || '')
      )
      const updatedProvisionalCaseStudies = provisionalCaseStudies.filter(
        cs => !provisionalIdsToRemove.caseStudies.has(cs._provisionalId || '')
      )
      const updatedProvisionalMetrics = provisionalMetrics.filter(
        m => !provisionalIdsToRemove.metrics.has(m._provisionalId || '')
      )
      const updatedProvisionalNews = provisionalNews.filter(
        n => !provisionalIdsToRemove.news.has(n._provisionalId || '')
      )
      const updatedProvisionalAssets = provisionalAssets.filter(
        a => !provisionalIdsToRemove.assets.has(a._provisionalId || '')
      )

      setProvisionalProducts(updatedProvisionalProducts)
      setProvisionalCaseStudies(updatedProvisionalCaseStudies)
      setProvisionalMetrics(updatedProvisionalMetrics)
      setProvisionalNews(updatedProvisionalNews)
      setProvisionalAssets(updatedProvisionalAssets)

      // Save everything at once
      await handleSaveWithState({
        products: mergedProducts,
        caseStudies: mergedCaseStudies,
        metrics: mergedMetrics,
        recentNews: mergedNews,
        contentAssets: mergedAssets,
      }, true)

      // Save updated provisional items
      await saveProvisionalItems({
        provisionalProducts: updatedProvisionalProducts,
        provisionalCaseStudies: updatedProvisionalCaseStudies,
        provisionalMetrics: updatedProvisionalMetrics,
        provisionalNews: updatedProvisionalNews,
        provisionalAssets: updatedProvisionalAssets,
      })

      toast.success(items.length === 1 
        ? t('actions.acceptSuccess', { count: items.length })
        : t('actions.acceptSuccessPlural', { count: items.length }))
    } catch (error) {
      console.error('[Knowledge Base] Error accepting all provisional items:', error)
      toast.error(t('actions.acceptError'))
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
        toast.success(tSyncMessages('saveSuccess'))
      }
    } catch (error) {
      console.error('[Knowledge Base] Error saving knowledge base:', error)
      toast.error(tSyncMessages('saveError'))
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

  // Calculate statistics (removed unused variable)

  if (!currentWorkspace || isLoading) {
    return <BrandedLoading variant="inline" />
  }

  return (
    <div className="flex-1 overflow-auto bg-white">
      <div className="max-w-[1600px] mx-auto py-4 sm:py-6 md:py-8">
        {/* Header */}
        <PageHeader
          title={t('title')}
          subtitle={t('subtitle')}
          icon={Database}
        />

        {!websiteUrl && (
          <div className="mb-6 p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
            <div className="flex items-start gap-2">
              <Globe className="h-5 w-5 text-yellow-600 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-yellow-800">{t('websiteUrlRequired')}</p>
                <p className="text-sm text-yellow-700 mt-1">
                  {t('websiteUrlRequiredDescription')}
                </p>
              </div>
            </div>
          </div>
        )}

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
          onAcceptAllProvisional={handleAcceptAllProvisional}
          onDiscardAllProvisional={handleDiscardAllProvisional}
          onSave={handleSave}
          searchQuery={searchQuery}
          typeFilter={typeFilter}
          sortBy={sortBy}
          sortOrder={sortOrder}
          onTypeFilterChange={setTypeFilter}
          onSortChange={(newSortBy, newSortOrder) => {
            setSortBy(newSortBy)
            setSortOrder(newSortOrder)
          }}
          onSyncFromWebsite={websiteUrl ? handleSyncFromWebsite : undefined}
          isSyncing={isSyncing}
          syncQuota={syncQuota}
          currentPage={currentPage}
          rowsPerPage={rowsPerPage}
          onPageChange={setCurrentPage}
          onRowsPerPageChange={(rows) => {
            setRowsPerPage(rows)
            setCurrentPage(1)
          }}
        />
      </div>
    </div>
  )
}

