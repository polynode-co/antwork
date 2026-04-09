'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Trash2, Plus, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { WorkspaceContact } from '@/types/database'
import Image from 'next/image'

const PLATFORM_LOGOS: Record<string, string> = {
  x: '/images/logos/x.svg',
  linkedin: '/images/logos/linkedin.svg',
  instagram: '/images/logos/instagram.svg',
  facebook: '/images/logos/facebook.svg',
  threads: '/images/logos/threads.svg',
  tiktok: '/images/logos/tiktok.svg',
  youtube: '/images/logos/youtube.svg',
  pinterest: '/images/logos/pinterest.svg',
}

const INVERT_PLATFORMS = new Set(['x', 'tiktok', 'threads'])

interface ContactsManagerProps {
  workspaceId: string
  getAuthToken: () => Promise<string | undefined>
}

export function ContactsManager({ workspaceId, getAuthToken }: ContactsManagerProps) {
  const [contacts, setContacts] = useState<WorkspaceContact[]>([])
  const [loading, setLoading] = useState(true)
  const [newName, setNewName] = useState('')
  const [adding, setAdding] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const fetchContacts = useCallback(async () => {
    try {
      const token = await getAuthToken()
      if (!token) return
      const res = await fetch(`/api/workspace/${workspaceId}/contacts`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (res.ok) {
        const data = await res.json()
        setContacts(data.contacts || [])
      }
    } catch (err) {
      console.error('Failed to fetch contacts:', err)
    } finally {
      setLoading(false)
    }
  }, [workspaceId, getAuthToken])

  useEffect(() => {
    fetchContacts()
  }, [fetchContacts])

  const handleAdd = async () => {
    if (!newName.trim()) return
    setAdding(true)
    try {
      const token = await getAuthToken()
      if (!token) return
      const res = await fetch(`/api/workspace/${workspaceId}/contacts`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: newName.trim(), source: 'manual' }),
      })
      if (res.ok) {
        setNewName('')
        toast.success('Contact added')
        fetchContacts()
      } else {
        toast.error('Failed to add contact')
      }
    } catch {
      toast.error('Failed to add contact')
    } finally {
      setAdding(false)
    }
  }

  const handleDelete = async (contactId: string) => {
    setDeletingId(contactId)
    try {
      const token = await getAuthToken()
      if (!token) return
      const res = await fetch(`/api/workspace/${workspaceId}/contacts/${contactId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (res.ok) {
        setContacts(prev => prev.filter(c => c.id !== contactId))
        toast.success('Contact deleted')
      } else {
        toast.error('Failed to delete contact')
      }
    } catch {
      toast.error('Failed to delete contact')
    } finally {
      setDeletingId(null)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-5 h-5 animate-spin text-[#555555]" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Add new contact */}
      <div className="flex items-center gap-2">
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Contact name (e.g. Acme Corp)"
          className="flex-1 bg-[#0F0F0F] border-[#222222] text-white text-sm"
          onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
        />
        <Button
          onClick={handleAdd}
          disabled={adding || !newName.trim()}
          size="sm"
          className="bg-[#FF6D1F] hover:bg-[#FF6D1F]/90 text-[#0A0A0A] font-semibold"
        >
          {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          Add
        </Button>
      </div>

      {/* Contacts list */}
      {contacts.length === 0 ? (
        <div className="text-center py-8">
          <p className="text-sm text-[#555555]">No contacts yet.</p>
          <p className="text-xs text-[#444444] mt-1">Add contacts manually or they&apos;ll appear automatically when you mention people in posts.</p>
        </div>
      ) : (
        <div className="space-y-1">
          {contacts.map(contact => (
            <div
              key={contact.id}
              className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg hover:bg-[#0F0F0F] transition-colors group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-sm font-medium text-white truncate">{contact.displayName}</span>
                <div className="flex items-center gap-1">
                  {Object.keys(contact.handles || {}).map(platform => {
                    const logo = PLATFORM_LOGOS[platform]
                    if (!logo) return null
                    return (
                      <Image
                        key={platform}
                        src={logo}
                        alt={platform}
                        width={12}
                        height={12}
                        className={INVERT_PLATFORMS.has(platform) ? 'invert' : ''}
                      />
                    )
                  })}
                </div>
                <span className={`text-[10px] font-jetbrains px-1.5 py-0.5 rounded ${
                  contact.source === 'history'
                    ? 'bg-blue-500/10 text-blue-400'
                    : 'bg-[#222222] text-[#777777]'
                }`}>
                  {contact.source}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-[#555555] font-jetbrains">
                  {contact.usageCount}x
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleDelete(contact.id)}
                  disabled={deletingId === contact.id}
                  className="h-7 w-7 p-0 opacity-0 group-hover:opacity-100 transition-opacity text-[#555555] hover:text-red-400"
                >
                  {deletingId === contact.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
