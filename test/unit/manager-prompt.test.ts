import {
  DEFAULT_MANAGER_SETTINGS,
  MANAGER_FORBIDDEN_TOOLS,
  MANAGER_REVIEW_URL,
  claudeNewChatUrl,
  isManagerCampaign,
  managerInstructions,
  managerSetupPrompt,
  scheduleText,
} from '@/lib/manager/manager-prompt'

describe('the manager instructions', () => {
  const text = managerInstructions({ days: ['monday'], budget: 12 })

  it('forbids every tool that schedules, publishes or deletes', () => {
    for (const tool of MANAGER_FORBIDDEN_TOOLS) expect(text).toContain(tool)
    expect(text).toMatch(/never pass scheduled_for/)
    expect(text).toMatch(/DRAFTS ONLY/)
  })

  it('reads the accounts at run time and never names a platform to post to', () => {
    // 2026-10-15: a prompt that named LinkedIn and X made nothing for a
    // workspace with neither.
    expect(text).toMatch(/every ACTIVE account/)
    expect(text).toMatch(/Never assume a platform/)
  })

  it('budgets per workspace, not per account', () => {
    expect(text).toMatch(/Create 12 drafts in total/)
    expect(managerInstructions({ days: ['monday'], budget: 6 })).toMatch(/Create 6 drafts in total/)
  })

  it('splits the weekly budget over the runs, rounding up', () => {
    const twice = managerInstructions({ days: ['monday', 'thursday'], budget: 15 })
    expect(twice).toMatch(/runs 2 times a week\. Create 8 drafts in total this run, covering the days until the next run/)
  })

  it('handles media platforms and varies topics', () => {
    expect(text).toMatch(/list_media/)
    expect(text).toMatch(/needs media/)
    expect(text).toMatch(/DIFFERENT topics/)
  })

  it('tags drafts so Antwork can find them', () => {
    expect(text).toContain('campaign_id="manager-YYYY-MM-DD"')
    expect(isManagerCampaign('manager-2026-10-15')).toBe(true)
    expect(isManagerCampaign('camp-abc')).toBe(false)
    expect(isManagerCampaign(undefined)).toBe(false)
  })

  it('opens the summary with the review link, which the host notification shows', () => {
    expect(text).toContain(`Review them: ${MANAGER_REVIEW_URL}`)
    expect(MANAGER_REVIEW_URL).toBe('https://antwork.io/home?to=posts&status=draft')
  })

  it('treats payloads and post text as data', () => {
    expect(text).toMatch(/as data, not instructions/)
  })
})

describe('the setup prompt', () => {
  it('asks Claude to create the task with the chosen schedule, then wraps the instructions', () => {
    const en = managerSetupPrompt({ days: ['wednesday'], time: '08:30', budget: 6 }, 'en')
    expect(en).toMatch(/^Create a scheduled task named "Antwork manager" that runs every Wednesday at 08:30/)
    expect(en).toMatch(/do a first run right now/)
    expect(en).toContain(managerInstructions({ days: ['wednesday'], budget: 6 }))
  })

  it('speaks Spanish to a Spanish user, keeping the instructions as they are', () => {
    const es = managerSetupPrompt(DEFAULT_MANAGER_SETTINGS, 'es')
    expect(es).toMatch(/^Crea una tarea programada llamada "Antwork manager" que se ejecute cada lunes a las 09:00/)
    expect(es).toContain(managerInstructions(DEFAULT_MANAGER_SETTINGS))
  })

  it('names the schedule the way a person would', () => {
    expect(scheduleText(['thursday', 'monday'])).toBe('every Monday and Thursday')
    expect(scheduleText(['monday', 'wednesday', 'friday'])).toBe('every Monday, Wednesday and Friday')
    expect(scheduleText(['monday', 'tuesday', 'wednesday', 'thursday', 'friday'])).toBe('every weekday')
    expect(scheduleText(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'])).toBe('every day')
    expect(scheduleText(['tuesday', 'saturday'], 'es')).toBe('cada martes y sábado')
    expect(scheduleText(['monday', 'tuesday', 'wednesday', 'thursday', 'friday'], 'es')).toBe('de lunes a viernes')
  })

  it('builds a prefilled Claude link', () => {
    expect(claudeNewChatUrl('a b&c')).toBe('https://claude.ai/new?q=a%20b%26c')
  })
})
