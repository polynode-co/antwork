"use client"

import { useEffect, useState } from 'react'
import { getAuth } from 'firebase/auth'

export interface IndexedPage {
  id: string
  uri: string
  title?: string
  snippet?: string
}

export function useIndexedPages(workspaceId: string | null) {
  const [pages, setPages] = useState<IndexedPage[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!workspaceId) {
      setPages([])
      return
    }

    const fetchPages = async () => {
      setIsLoading(true)
      setError(null)

      try {
        const auth = getAuth()
        const token = await auth.currentUser?.getIdToken()

        if (!token) {
          throw new Error('Not authenticated')
        }

        const response = await fetch(
          `/api/workspace/${workspaceId}/indexed-pages`,
          {
            headers: {
              'Authorization': `Bearer ${token}`,
            },
          }
        )

        if (!response.ok) {
          throw new Error('Failed to fetch indexed pages')
        }

        const data = await response.json()
        
        if (data.success) {
          setPages(data.pages || [])
        } else {
          throw new Error(data.error || 'Unknown error')
        }
      } catch (err) {
        console.error('Error fetching indexed pages:', err)
        setError(err instanceof Error ? err.message : 'Failed to load pages')
        setPages([])
      } finally {
        setIsLoading(false)
      }
    }

    fetchPages()
  }, [workspaceId])

  return { pages, isLoading, error }
}










