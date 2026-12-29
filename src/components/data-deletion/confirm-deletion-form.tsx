'use client'

import { useState } from 'react'
import { Trash2 } from 'lucide-react'

/**
 * A plain form, so it works before the page's script loads. The script only
 * stops a second click, which would answer that the link was already used.
 */
export function ConfirmDeletionForm({ token, label, sendingLabel }: { token: string; label: string; sendingLabel: string }) {
  const [sending, setSending] = useState(false)

  return (
    <form method="post" action="/api/data-deletion-request/verify" onSubmit={() => setSending(true)}>
      <input type="hidden" name="token" value={token} />
      <button
        type="submit"
        disabled={sending}
        className="w-full py-3.5 px-5 inline-flex items-center justify-center gap-2 font-sans text-[14px] font-semibold bg-[#B91C1C] text-[#FDFCF9] hover:bg-[#991B1B] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Trash2 className="w-3.5 h-3.5" />
        {sending ? sendingLabel : label}
      </button>
    </form>
  )
}
