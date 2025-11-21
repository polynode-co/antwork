"use client"

import React, { useState, useEffect, useRef } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { DatabaseService } from '@/services/database-service'
import { BrandDNA, KnowledgeBase, ProductService } from '@/types/database'
import { toast } from 'sonner'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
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
import { Package, Plus, Edit, Trash2, ArrowUp, ArrowDown, ArrowUpDown, RefreshCw, Check, X } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'

type SortColumn = 'name' | 'description'
type SortOrder = 'asc' | 'desc'

interface ProvisionalProduct extends ProductService {
  _provisional?: boolean
  _provisionalId?: string
}

export default function ProductsPage() {
  const { currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [websiteUrl, setWebsiteUrl] = useState<string>('')
  const [products, setProducts] = useState<ProductService[]>([])
  const [provisionalProducts, setProvisionalProducts] = useState<ProvisionalProduct[]>([])
  const [sortBy, setSortBy] = useState<SortColumn>('name')
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [productForm, setProductForm] = useState<ProductService>({ 
    name: '', 
    description: '', 
    keyFeatures: [], 
    benefits: [] 
  })
  
  // Use refs to track current state for synchronous access
  const productsRef = useRef<ProductService[]>([])
  const provisionalProductsRef = useRef<ProvisionalProduct[]>([])
  
  // Keep refs in sync with state
  useEffect(() => {
    productsRef.current = products
  }, [products])
  
  useEffect(() => {
    provisionalProductsRef.current = provisionalProducts
  }, [provisionalProducts])

  useEffect(() => {
    const loadProducts = async () => {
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

        // Load products from knowledge_base collection
        const kbDoc = await DatabaseService.getDoc(
          `knowledge_base/${currentWorkspace.id}`
        )
        
        if (kbDoc.exists()) {
          const kb = kbDoc.data() as KnowledgeBase
          setProducts(Array.isArray(kb.products) ? kb.products : [])
        }
      } catch (error) {
        console.error('Error loading products:', error)
        toast.error('Failed to load products')
      } finally {
        setIsLoading(false)
      }
    }

    loadProducts()
  }, [currentWorkspace])

  // Sync products from website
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
        throw new Error(errorData.error || 'Failed to sync products')
      }

      const result = await response.json()
      const extractedProducts = result.data.products || []

      if (extractedProducts.length === 0) {
        toast.info('No products found on your website')
        return
      }

      // Check for duplicates against both existing and provisional products using refs
      const currentProducts = productsRef.current
      const currentProvisional = provisionalProductsRef.current
      
      const existingProductNames = new Set(currentProducts.map(p => p.name.toLowerCase()))
      const provisionalProductNames = new Set(currentProvisional.map(p => p.name.toLowerCase()))
      const allExistingNames = new Set([...Array.from(existingProductNames), ...Array.from(provisionalProductNames)])
      
      const newProducts = extractedProducts.filter((p: ProductService) => 
        !allExistingNames.has(p.name.toLowerCase())
      )

      if (newProducts.length === 0) {
        toast.info('All products from your website already exist in your knowledge base')
        return
      }

      // Add new products as provisional (pending user review)
      const provisionalItems: ProvisionalProduct[] = newProducts.map((p: ProductService) => ({
        ...p,
        _provisional: true,
        _provisionalId: `provisional-${Date.now()}-${Math.random()}`
      }))
      
      // Use functional update to avoid stale closure
      setProvisionalProducts(prev => [...provisionalItems, ...prev])
      
      toast.success(`Found ${newProducts.length} new product${newProducts.length > 1 ? 's' : ''}. Review and accept them below.`)
    } catch (error) {
      console.error('Error syncing products:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to sync products')
    } finally {
      setIsSyncing(false)
    }
  }

  // Accept a provisional product (move to permanent list)
  const handleAcceptProvisional = async (provisionalId: string) => {
    // Find the item first (before state update)
    const provisionalProduct = provisionalProducts.find(p => p._provisionalId === provisionalId)
    if (!provisionalProduct) {
      console.warn('[Products] Product not found in provisional list:', provisionalId)
      return
    }
    
    // Remove provisional properties
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { _provisional, _provisionalId, ...productToAccept } = provisionalProduct
    
    // Capture current state for error recovery
    const currentProductsState = products
    const currentProvisionalState = provisionalProducts
    
    // Update state to add product and remove provisional item
    setProducts([productToAccept, ...products])
    setProvisionalProducts(provisionalProducts.filter(p => p._provisionalId !== provisionalId))

    console.log('[Products] Accepting provisional product:', {
      provisionalId,
      productToAdd: productToAccept.name,
      currentProductsCount: currentProductsState.length,
      currentProducts: currentProductsState.map(p => p.name),
      updatedProductsCount: currentProductsState.length + 1,
      updatedProducts: [productToAccept.name, ...currentProductsState.map(p => p.name)]
    })

    try {
      // Calculate the final products list to save
      const updatedProducts = [productToAccept, ...currentProductsState]
      
      console.log('[Products] Saving products to database:', {
        count: updatedProducts.length,
        products: updatedProducts.map(p => p.name)
      })
      
      // Save to database with the calculated list
      await saveProducts(updatedProducts)
      
      console.log('[Products] Successfully saved products to database')
      toast.success(`Added "${productToAccept.name}" to your products`)
    } catch (error) {
      console.error('[Products] Error accepting provisional product:', error)
      toast.error('Failed to add product')
      
      // Revert state changes on error
      setProducts(currentProductsState)
      setProvisionalProducts(currentProvisionalState)
    }
  }

  // Discard a provisional product
  const handleDiscardProvisional = (provisionalId: string) => {
    const product = provisionalProducts.find(p => p._provisionalId === provisionalId)
    setProvisionalProducts(provisionalProducts.filter(p => p._provisionalId !== provisionalId))
    
    if (product) {
      toast.success(`Discarded "${product.name}"`)
    }
  }

  // Save products to knowledge_base collection
  const saveProducts = async (productsToSave: ProductService[]) => {
    if (!currentWorkspace) {
      console.warn('[Products] Cannot save: no current workspace')
      return
    }

    console.log('[Products] saveProducts called:', {
      workspaceId: currentWorkspace.id,
      productsCount: productsToSave.length,
      products: productsToSave.map(p => p.name)
    })

    try {
      const kbDoc = await DatabaseService.getDoc(
        `knowledge_base/${currentWorkspace.id}`
      )
      
      // Build the knowledge base object, preserving existing fields
      const kb: Record<string, unknown> = {
        workspaceId: currentWorkspace.id,
      }

      if (kbDoc.exists()) {
        const existingData = kbDoc.data()
        console.log('[Products] Existing knowledge base data:', {
          hasProducts: !!existingData.products,
          existingProductsCount: existingData.products?.length || 0,
          existingProducts: existingData.products?.map((p: ProductService) => p.name) || [],
          allKeys: Object.keys(existingData)
        })
        
        // Preserve all existing fields except products (we'll update that)
        Object.keys(existingData).forEach(key => {
          if (key !== 'products' && key !== 'updatedAt') {
            kb[key] = existingData[key]
          }
        })
      } else {
        kb.createdAt = new Date()
        console.log('[Products] Creating new knowledge base document')
      }

      // Always set products (even if empty array, to ensure it's saved)
      kb.products = productsToSave
      console.log('[Products] Setting products in knowledge base:', {
        count: productsToSave.length,
        products: productsToSave.map(p => p.name)
      })

      console.log('[Products] Final knowledge base data to save:', {
        workspaceId: kb.workspaceId,
        productsCount: (kb.products as ProductService[])?.length || 0,
        products: (kb.products as ProductService[])?.map(p => p.name) || [],
        allKeys: Object.keys(kb)
      })

      await DatabaseService.setDoc(
        `knowledge_base/${currentWorkspace.id}`,
        kb
      )
      
      console.log('[Products] Successfully saved to database')
      
      // Verify the save by reading back
      const verifyDoc = await DatabaseService.getDoc(
        `knowledge_base/${currentWorkspace.id}`
      )
      if (verifyDoc.exists()) {
        const savedData = verifyDoc.data()
        console.log('[Products] Verification - saved data:', {
          productsCount: savedData.products?.length || 0,
          products: savedData.products?.map((p: ProductService) => p.name) || []
        })
      }
    } catch (error) {
      console.error('[Products] Error in saveProducts:', error)
      throw error
    }
  }

  const handleSave = async () => {
    if (!currentWorkspace) return

    setIsSaving(true)
    try {
      await saveProducts(products)
      toast.success('Products saved successfully!')
    } catch (error) {
      console.error('Error saving products:', error)
      toast.error('Failed to save products')
    } finally {
      setIsSaving(false)
    }
  }

  const handleOpenAddDialog = () => {
    setEditingIndex(null)
    setProductForm({ name: '', description: '', keyFeatures: [], benefits: [] })
    setDialogOpen(true)
  }

  const handleOpenEditDialog = (index: number) => {
    setEditingIndex(index)
    setProductForm(products[index])
    setDialogOpen(true)
  }

  const handleDelete = async (index: number) => {
    if (!confirm('Are you sure you want to delete this product?')) return

    try {
      const updated = products.filter((_, i) => i !== index)
      setProducts(updated)
      await handleSave()
      toast.success('Product deleted successfully')
    } catch {
      toast.error('Failed to delete product')
    }
  }

  const handleFormSubmit = async () => {
    if (!productForm.name || !productForm.description) {
      toast.error('Please fill in Name and Description')
      return
    }

    setIsSaving(true)
    try {
      if (editingIndex !== null) {
        const updated = [...products]
        updated[editingIndex] = productForm
        setProducts(updated)
      } else {
        setProducts([...products, productForm])
      }
      
      await handleSave()
      setDialogOpen(false)
      setEditingIndex(null)
      setProductForm({ name: '', description: '', keyFeatures: [], benefits: [] })
    } catch {
      toast.error('Failed to save product')
    } finally {
      setIsSaving(false)
    }
  }

  const sortedProducts = [...products].sort((a, b) => {
    const aValue = sortBy === 'name' ? a.name : a.description
    const bValue = sortBy === 'name' ? b.name : b.description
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
  const totalProducts = products.length
  const productsWithFeatures = products.filter(p => Array.isArray(p.keyFeatures) && p.keyFeatures.length > 0).length
  const productsWithPricing = products.filter(p => p.pricing && p.pricing.trim() !== '').length
  const avgFeaturesPerProduct = products.length > 0 
    ? products.reduce((sum, p) => sum + (Array.isArray(p.keyFeatures) ? p.keyFeatures.length : 0), 0) / products.length 
    : 0

  return (
    <div className="flex-1 overflow-auto px-8 xl:px-12 2xl:px-16 py-6 bg-sidebar relative">
      <style jsx global>{`
        @keyframes pulse-subtle {
          0%, 100% {
            opacity: 1;
          }
          50% {
            opacity: 0.95;
          }
        }
        .animate-pulse-subtle {
          animation: pulse-subtle 2s ease-in-out infinite;
        }
      `}</style>
      <div className="max-w-[1600px] mx-auto space-y-8">
        {/* Header */}
        <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-palette-navy flex items-center gap-3">
                <Package className="h-6 w-6 text-blue-600" />
                Products & Services
              </h1>
              <p className="text-gray-600 mt-2">
                Manage your products and services used for AI content generation.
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
                  <p className="text-sm text-gray-600 mb-1">Total Products</p>
                  <p className="text-3xl font-bold text-palette-navy">{totalProducts}</p>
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
                  <p className="text-sm text-gray-600 mb-1">With Features</p>
                  <p className="text-3xl font-bold text-palette-navy">{productsWithFeatures}</p>
                </div>
                <div className="p-3 bg-green-100 rounded-lg">
                  <Package className="h-6 w-6 text-green-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white border border-gray-200">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">With Pricing</p>
                  <p className="text-3xl font-bold text-palette-navy">{productsWithPricing}</p>
                </div>
                <div className="p-3 bg-purple-100 rounded-lg">
                  <Package className="h-6 w-6 text-purple-600" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white border border-gray-200">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">Avg Features</p>
                  <p className="text-3xl font-bold text-palette-navy">{avgFeaturesPerProduct.toFixed(1)}</p>
                </div>
                <div className="p-3 bg-orange-100 rounded-lg">
                  <Package className="h-6 w-6 text-orange-600" />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Products Table */}
        <Card className="border-gray-200 bg-white shadow-sm overflow-hidden">
          <CardContent className="p-0">
            <div className="p-6 border-b border-gray-200">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-lg font-semibold text-palette-navy">All Products</h2>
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
                    Add Product
                  </Button>
                </div>
              </div>
              {provisionalProducts.length > 0 && (
                <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 flex items-start gap-3">
                  <div className="bg-yellow-100 rounded-full p-1.5 mt-0.5">
                    <Package className="h-4 w-4 text-yellow-700" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-yellow-900">
                      {provisionalProducts.length} new product{provisionalProducts.length > 1 ? 's' : ''} pending review
                    </p>
                    <p className="text-xs text-yellow-700 mt-0.5">
                      Review the highlighted items below and click the check mark to add them or the X to discard them.
                    </p>
                  </div>
                </div>
              )}
            </div>
            <Table>
              <TableHeader>
                <TableRow className="border-b border-gray-200 bg-gradient-to-r from-gray-50 to-gray-50/80">
                  <TableHead 
                    className="w-[250px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                    onClick={() => handleSortChange('name')}
                  >
                    <div className="flex items-center gap-2">
                      <span>Name</span>
                      {getSortIcon('name')}
                    </div>
                  </TableHead>
                  <TableHead 
                    className="px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                    onClick={() => handleSortChange('description')}
                  >
                    <div className="flex items-center gap-2">
                      <span>Description</span>
                      {getSortIcon('description')}
                    </div>
                  </TableHead>
                  <TableHead className="px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">Features</TableHead>
                  <TableHead className="px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">Pricing</TableHead>
                  <TableHead className="w-[150px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {/* Provisional Products (Pending Review) */}
                {provisionalProducts.map((product) => (
                  <TableRow 
                    key={product._provisionalId}
                    className="border-b border-yellow-300 bg-gradient-to-r from-yellow-50 via-yellow-100/50 to-yellow-50 animate-pulse-subtle group"
                  >
                    <TableCell className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary" className="bg-yellow-200 text-yellow-800 text-xs font-semibold">
                          NEW
                        </Badge>
                        <div className="text-sm font-medium text-gray-900">
                          {product.name}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="px-5 py-3">
                      <div className="text-sm text-gray-700 line-clamp-2 max-w-[400px]">
                        {product.description || (
                          <span className="text-gray-400 italic">No description</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="px-5 py-3">
                      <div className="flex flex-wrap gap-1">
                        {Array.isArray(product.keyFeatures) && product.keyFeatures.length > 0 ? (
                          product.keyFeatures.slice(0, 3).map((feature, idx) => (
                            <Badge key={idx} variant="outline" className="text-xs">
                              {feature}
                            </Badge>
                          ))
                        ) : (
                          <span className="text-sm text-gray-400">—</span>
                        )}
                        {Array.isArray(product.keyFeatures) && product.keyFeatures.length > 3 && (
                          <Badge variant="outline" className="text-xs">
                            +{product.keyFeatures.length - 3}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="px-5 py-3">
                      <div className="text-sm text-gray-600">
                        {product.pricing || <span className="text-gray-400">—</span>}
                      </div>
                    </TableCell>
                    <TableCell className="px-5 py-3" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-9 w-9 p-0 bg-green-50 hover:bg-green-100 text-green-600 hover:text-green-700 rounded-md border-2 border-green-200 hover:border-green-300 transition-all"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleAcceptProvisional(product._provisionalId!)
                          }}
                          title="Accept and Add Product"
                        >
                          <Check className="h-5 w-5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-9 w-9 p-0 bg-red-50 hover:bg-red-100 text-red-600 hover:text-red-700 rounded-md border-2 border-red-200 hover:border-red-300 transition-all"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleDiscardProvisional(product._provisionalId!)
                          }}
                          title="Discard Product"
                        >
                          <X className="h-5 w-5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                
                {/* Regular Products */}
                {sortedProducts.length === 0 && provisionalProducts.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center py-12 text-gray-500">
                      No products yet. Click &quot;Add Product&quot; to get started.
                    </TableCell>
                  </TableRow>
                ) : (
                  sortedProducts.map((product, index) => {
                    const originalIndex = products.findIndex(p => p === product)
                    return (
                      <TableRow 
                        key={index}
                        className="border-b border-gray-100 hover:bg-gradient-to-r hover:from-blue-50/30 hover:to-purple-50/20 transition-all duration-200 group"
                      >
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm font-medium text-gray-900">
                            {product.name}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm text-gray-700 line-clamp-2 max-w-[400px]">
                            {product.description || (
                              <span className="text-gray-400 italic">No description</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {Array.isArray(product.keyFeatures) && product.keyFeatures.length > 0 ? (
                              product.keyFeatures.slice(0, 3).map((feature, idx) => (
                                <Badge key={idx} variant="outline" className="text-xs">
                                  {feature}
                                </Badge>
                              ))
                            ) : (
                              <span className="text-sm text-gray-400">—</span>
                            )}
                            {Array.isArray(product.keyFeatures) && product.keyFeatures.length > 3 && (
                              <Badge variant="outline" className="text-xs">
                                +{product.keyFeatures.length - 3}
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-2.5">
                          <div className="text-sm text-gray-600">
                            {product.pricing || <span className="text-gray-400">—</span>}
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
                              title="Edit Product"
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
                              title="Delete Product"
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
                {editingIndex !== null ? 'Edit Product/Service' : 'Add Product/Service'}
              </DialogTitle>
              <DialogDescription>
                {editingIndex !== null 
                  ? 'Update the product information below.'
                  : 'Fill in the details to add a new product or service.'}
              </DialogDescription>
            </DialogHeader>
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
            <div className="flex justify-end gap-2 mt-6">
              <Button variant="outline" onClick={() => {
                setDialogOpen(false)
                setEditingIndex(null)
                setProductForm({ name: '', description: '', keyFeatures: [], benefits: [] })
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

