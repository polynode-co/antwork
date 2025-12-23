"use client"

import React, { useState } from 'react'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { ProductService, BusinessMetric } from '@/types/database'
import { Plus, Package, TrendingUp, Edit, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'

interface KnowledgeBaseFormProps {
  products: ProductService[]
  metrics: BusinessMetric[]
  onProductsChange: (products: ProductService[]) => void
  onMetricsChange: (metrics: BusinessMetric[]) => void
}

export function KnowledgeBaseForm({
  products,
  metrics,
  onProductsChange,
  onMetricsChange,
}: KnowledgeBaseFormProps) {
  const [editingProduct, setEditingProduct] = useState<{ index: number; data: ProductService } | null>(null)
  const [editingMetric, setEditingMetric] = useState<{ index: number; data: BusinessMetric } | null>(null)
  const [showProductForm, setShowProductForm] = useState(false)
  const [showMetricForm, setShowMetricForm] = useState(false)

  // Product form state
  const [productForm, setProductForm] = useState<ProductService>({
    name: '',
    description: '',
    keyFeatures: [],
    pricing: '',
  })

  // Metric form state
  const [metricForm, setMetricForm] = useState<BusinessMetric>({
    description: '',
  })

  const handleAddProduct = () => {
    if (!productForm.name || !productForm.description) {
      toast.error('Please enter product name and description')
      return
    }

    if (editingProduct !== null) {
      const updated = [...products]
      updated[editingProduct.index] = productForm
      onProductsChange(updated)
      toast.success('Product updated')
    } else {
      onProductsChange([...products, productForm])
      toast.success('Product added')
    }

    setProductForm({ name: '', description: '', keyFeatures: [], pricing: '' })
    setShowProductForm(false)
    setEditingProduct(null)
  }

  const handleDeleteProduct = (index: number) => {
    if (confirm('Are you sure you want to delete this product?')) {
      onProductsChange(products.filter((_, i) => i !== index))
      toast.success('Product deleted')
    }
  }

  const handleEditProduct = (index: number) => {
    setEditingProduct({ index, data: products[index] })
    setProductForm(products[index])
    setShowProductForm(true)
  }

  const handleAddMetric = () => {
    if (!metricForm.description) {
      toast.error('Please enter a metric description')
      return
    }

    if (editingMetric !== null) {
      const updated = [...metrics]
      updated[editingMetric.index] = metricForm
      onMetricsChange(updated)
      toast.success('Metric updated')
    } else {
      onMetricsChange([...metrics, metricForm])
      toast.success('Metric added')
    }

    setMetricForm({ description: '' })
    setShowMetricForm(false)
    setEditingMetric(null)
  }

  const handleDeleteMetric = (index: number) => {
    if (confirm('Are you sure you want to delete this metric?')) {
      onMetricsChange(metrics.filter((_, i) => i !== index))
      toast.success('Metric deleted')
    }
  }

  const handleEditMetric = (index: number) => {
    setEditingMetric({ index, data: metrics[index] })
    setMetricForm(metrics[index])
    setShowMetricForm(true)
  }

  const handleAddFeature = () => {
    setProductForm({
      ...productForm,
      keyFeatures: [...(productForm.keyFeatures || []), '']
    })
  }

  const handleUpdateFeature = (index: number, value: string) => {
    const updated = [...(productForm.keyFeatures || [])]
    updated[index] = value
    setProductForm({ ...productForm, keyFeatures: updated })
  }

  const handleRemoveFeature = (index: number) => {
    setProductForm({
      ...productForm,
      keyFeatures: (productForm.keyFeatures || []).filter((_, i) => i !== index)
    })
  }

  const handleCancelProduct = () => {
    setProductForm({ name: '', description: '', keyFeatures: [], pricing: '' })
    setShowProductForm(false)
    setEditingProduct(null)
  }

  const handleCancelMetric = () => {
    setMetricForm({ description: '' })
    setShowMetricForm(false)
    setEditingMetric(null)
  }

  return (
    <div className="space-y-8">
      <div className="space-y-6">
        <div className="border-b border-gray-200 pb-4">
          <h3 className="text-lg font-semibold text-palette-navy mb-1 flex items-center gap-2">
            <Package className="w-5 h-5 text-palette-orange" />
            Products & Services
          </h3>
          <p className="text-sm text-gray-600">
            Add up to 5 core products or services that you offer
          </p>
        </div>

        {/* Product List */}
        {products.length > 0 && (
          <div className="space-y-3">
            {products.map((product, index) => (
              <Card key={index} className="border-gray-200">
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <h4 className="font-semibold text-palette-navy">{product.name}</h4>
                      <p className="text-sm text-gray-600 mt-1">{product.description}</p>
                      {product.keyFeatures && product.keyFeatures.length > 0 && (
                        <div className="mt-2">
                          <p className="text-xs font-medium text-gray-500 mb-1">Key Features:</p>
                          <ul className="list-disc list-inside text-sm text-gray-600 space-y-0.5">
                            {product.keyFeatures.map((feature, i) => (
                              <li key={i}>{feature}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {product.pricing && (
                        <p className="text-sm text-gray-600 mt-2">
                          <span className="font-medium">Pricing:</span> {product.pricing}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleEditProduct(index)}
                        className="text-gray-600 hover:text-palette-orange"
                      >
                        <Edit className="w-4 h-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteProduct(index)}
                        className="text-gray-600 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {/* Add/Edit Product Form */}
        {showProductForm ? (
          <Card className="border-palette-orange/30 bg-palette-orange/5">
            <CardContent className="p-4 space-y-4">
              <div className="flex items-center justify-between mb-2">
                <h4 className="font-semibold text-palette-navy">
                  {editingProduct !== null ? 'Edit Product' : 'Add New Product'}
                </h4>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleCancelProduct}
                  className="text-gray-600 hover:text-gray-900"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
              
              <div className="space-y-3">
                <div>
                  <Label htmlFor="product-name">Product/Service Name *</Label>
                  <Input
                    id="product-name"
                    value={productForm.name}
                    onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                    placeholder="e.g., Premium Website Package"
                  />
                </div>

                <div>
                  <Label htmlFor="product-description">Description *</Label>
                  <Textarea
                    id="product-description"
                    value={productForm.description}
                    onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                    placeholder="Brief description of what this product/service offers"
                    rows={3}
                  />
                </div>

                <div>
                  <Label>Key Features (optional)</Label>
                  <div className="space-y-2">
                    {productForm.keyFeatures?.map((feature, index) => (
                      <div key={index} className="flex items-center gap-2">
                        <Input
                          value={feature}
                          onChange={(e) => handleUpdateFeature(index, e.target.value)}
                          placeholder={`Feature ${index + 1}`}
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRemoveFeature(index)}
                          className="text-gray-600 hover:text-red-600"
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    ))}
                    {(productForm.keyFeatures?.length || 0) < 5 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleAddFeature}
                        className="w-full"
                      >
                        <Plus className="w-4 h-4 mr-2" />
                        Add Feature
                      </Button>
                    )}
                  </div>
                </div>

                <div>
                  <Label htmlFor="product-pricing">Pricing (optional)</Label>
                  <Input
                    id="product-pricing"
                    value={productForm.pricing || ''}
                    onChange={(e) => setProductForm({ ...productForm, pricing: e.target.value })}
                    placeholder="e.g., $99/month or Starting at $500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCancelProduct}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={handleAddProduct}
                  className="bg-palette-orange hover:bg-palette-orange/90"
                >
                  {editingProduct !== null ? 'Update Product' : 'Add Product'}
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowProductForm(true)}
            className="w-full border-dashed"
            disabled={products.length >= 5}
          >
            <Plus className="w-4 h-4 mr-2" />
            Add Product/Service {products.length > 0 && `(${products.length}/5)`}
          </Button>
        )}
      </div>

      {/* Business Metrics Section */}
      <div className="space-y-6">
        <div className="border-b border-gray-200 pb-4">
          <h3 className="text-lg font-semibold text-palette-navy mb-1 flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-palette-orange" />
            Business Metrics & Achievements
          </h3>
          <p className="text-sm text-gray-600">
            Add up to 10 key metrics, achievements, or proof points (e.g., "Served 1000+ customers", "99% satisfaction rate")
          </p>
        </div>

        {/* Metrics List */}
        {metrics.length > 0 && (
          <div className="space-y-3">
            {metrics.map((metric, index) => (
              <Card key={index} className="border-gray-200">
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-4">
                    <p className="text-sm text-gray-700 flex-1">{metric.description}</p>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleEditMetric(index)}
                        className="text-gray-600 hover:text-palette-orange"
                      >
                        <Edit className="w-4 h-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteMetric(index)}
                        className="text-gray-600 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {/* Add/Edit Metric Form */}
        {showMetricForm ? (
          <Card className="border-palette-orange/30 bg-palette-orange/5">
            <CardContent className="p-4 space-y-4">
              <div className="flex items-center justify-between mb-2">
                <h4 className="font-semibold text-palette-navy">
                  {editingMetric !== null ? 'Edit Metric' : 'Add New Metric'}
                </h4>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleCancelMetric}
                  className="text-gray-600 hover:text-gray-900"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
              
              <div>
                <Label htmlFor="metric-description">Metric Description *</Label>
                <Textarea
                  id="metric-description"
                  value={metricForm.description}
                  onChange={(e) => setMetricForm({ ...metricForm, description: e.target.value })}
                  placeholder="e.g., Served 1000+ satisfied customers worldwide"
                  rows={2}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCancelMetric}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={handleAddMetric}
                  className="bg-palette-orange hover:bg-palette-orange/90"
                >
                  {editingMetric !== null ? 'Update Metric' : 'Add Metric'}
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowMetricForm(true)}
            className="w-full border-dashed"
            disabled={metrics.length >= 10}
          >
            <Plus className="w-4 h-4 mr-2" />
            Add Metric/Achievement {metrics.length > 0 && `(${metrics.length}/10)`}
          </Button>
        )}
      </div>
    </div>
  )
}

