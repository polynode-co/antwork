import type { ReactNode } from 'react'
import { BellOff } from 'lucide-react'
import type { PublicRoutine } from '@/lib/routines/routines'

type Translate = (key: string, values?: Record<string, string | number>) => string

/** "Thursday" and "07:00" in the routine's own zone. */
function dueParts(iso: string, zone: string, locale: string): { day: string; time: string } {
  const at = new Date(iso)
  return {
    day: new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: zone }).format(at),
    time: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone }).format(at),
  }
}

/**
 * Ahead of a ChatGPT routine's run, ChatGPT is not subscribed to it (#3005,
 * `src/lib/routines/listen-check.ts`): said before the run is missed, with
 * the way to fix it. `named` on the list, where the notice has to say which
 * routine; the routine's own page says "this routine".
 */
export function ListenWarning({
  routine,
  named,
  locale,
  t,
  action,
}: {
  routine: Pick<PublicRoutine, 'name' | 'cadence'> & { warning: NonNullable<PublicRoutine['warning']> }
  named: boolean
  locale: string
  t: Translate
  action: ReactNode
}) {
  const { day, time } = dueParts(routine.warning.dueAt, routine.cadence.timezone, locale)
  return (
    <div role="alert" className="flex flex-col md:flex-row md:items-center gap-3 px-4 py-3 bg-white border border-rule rounded-[8px]">
      <div className="flex items-start gap-3 flex-1 min-w-0">
        <BellOff className="w-4 h-4 mt-[2px] shrink-0 text-flame" aria-hidden />
        <p className="font-sans text-[13px] leading-[1.5] text-ink-soft min-w-0">
          <span className="font-semibold text-ink">
            {named ? t('listenWarning.title', { name: routine.name, day, time }) : t('listenWarning.titleHere', { day, time })}
          </span>{' '}
          {t('listenWarning.body')}
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0 pl-7 md:pl-0">{action}</div>
    </div>
  )
}
