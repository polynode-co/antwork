/**
 * The conversations `PromptShowcase` plays on an /automate/<client> page: a
 * request, what Antwork did, and what came back.
 *
 * Every draft, time and bar is an example for one labelled example account
 * (Nighthawk Pizza, as on the landing), never a measurement: the bars carry no
 * numbers, and the window says it is an example.
 */

export type DemoPlatform = 'instagram' | 'linkedin' | 'x'

export type DemoResult =
  | {
      kind: 'drafts'
      tools: string[]
      intro: string
      drafts: { platform: DemoPlatform; when: string; text: string; status: 'draft' | 'scheduled' }[]
      close: string
    }
  | {
      kind: 'answer'
      tools: string[]
      /** Relative heights, 0-1; shown without numbers. */
      bars: { platform: DemoPlatform; value: number }[]
      text: string
    }

export type DemoGroup = 'plan' | 'publish' | 'learn'
export type DemoConversation = { prompt: string; result: DemoResult }

type DemoCopy = {
  groups: Record<DemoGroup, DemoConversation[]>
  platformNames: Record<DemoPlatform, string>
  status: { draft: string; scheduled: string }
  example: string
}

export const PROMPT_DEMO: Record<'en' | 'es', DemoCopy> = {
  en: {
    platformNames: { instagram: 'Instagram', linkedin: 'LinkedIn', x: 'X' },
    status: { draft: 'Draft · not published', scheduled: 'Scheduled' },
    example: 'Example account: Nighthawk Pizza',
    groups: {
      plan: [
        {
          prompt: "Plan next week's posts for Instagram, LinkedIn and X, and show me the calendar.",
          result: {
            kind: 'drafts',
            tools: ['Read recent posts on 3 accounts', 'Saved 3 drafts for next week'],
            intro: "Here's next week, one post per account, each in that account's style:",
            drafts: [
              { platform: 'instagram', when: 'Tue 9:00', text: 'Fresh batch out of the oven. Three new pies on the menu this week. Which one first?', status: 'draft' },
              { platform: 'linkedin', when: 'Wed 8:30', text: 'We doubled our Thursday prep after last month. Here is what changed in the kitchen.', status: 'draft' },
              { platform: 'x', when: 'Thu 12:00', text: 'New menu drop Thursday. Three pies, one oven, zero shortcuts.', status: 'draft' },
            ],
            close: 'Publish now, schedule them, or keep them as drafts?',
          },
        },
        {
          prompt: 'Turn this blog post into a post for each of my accounts.',
          result: {
            kind: 'drafts',
            tools: ['Read the blog post', 'Read recent posts on 3 accounts', 'Saved 3 drafts'],
            intro: 'Three versions of “How we make our dough”, one per account:',
            drafts: [
              { platform: 'instagram', when: 'Draft', text: '72 hours. That is how long our dough rests before it meets the oven. Swipe for the steps.', status: 'draft' },
              { platform: 'linkedin', when: 'Draft', text: 'Slow dough is a business decision, not just a recipe. Why we rest ours for 72 hours.', status: 'draft' },
              { platform: 'x', when: 'Draft', text: 'Our dough rests 72 hours. Worth every one.', status: 'draft' },
            ],
            close: 'Want me to schedule them for this week?',
          },
        },
      ],
      publish: [
        {
          prompt: 'Post this announcement to all my accounts, each in its own style.',
          result: {
            kind: 'drafts',
            tools: ['Read recent posts on 3 accounts', 'Saved 3 drafts'],
            intro: 'Ready to go out, each written for its account:',
            drafts: [
              { platform: 'instagram', when: 'Ready', text: 'We are open Sundays from November. Same oven, one more day.', status: 'draft' },
              { platform: 'linkedin', when: 'Ready', text: 'From November we open Sundays: two new shifts and a longer week for the team.', status: 'draft' },
              { platform: 'x', when: 'Ready', text: 'Sundays are pizza days now. From November.', status: 'draft' },
            ],
            close: 'Publish all three now?',
          },
        },
        {
          prompt: 'Schedule the LinkedIn and X versions for Tuesday at 9am.',
          result: {
            kind: 'drafts',
            tools: ['Scheduled 2 posts'],
            intro: 'Done. Both go out Tuesday at 9:00:',
            drafts: [
              { platform: 'linkedin', when: 'Tue 9:00', text: 'From November we open Sundays: two new shifts and a longer week for the team.', status: 'scheduled' },
              { platform: 'x', when: 'Tue 9:00', text: 'Sundays are pizza days now. From November.', status: 'scheduled' },
            ],
            close: 'Instagram stays a draft until you say so.',
          },
        },
      ],
      learn: [
        {
          prompt: 'Which account did best last month, and why?',
          result: {
            kind: 'answer',
            tools: ['Read metrics on 3 accounts'],
            bars: [
              { platform: 'instagram', value: 1 },
              { platform: 'linkedin', value: 0.62 },
              { platform: 'x', value: 0.35 },
            ],
            text: 'Instagram, by saves. Your carousels did best, especially the ones showing the kitchen. More of those next month?',
          },
        },
        {
          prompt: 'Compare my Instagram and LinkedIn engagement this quarter.',
          result: {
            kind: 'answer',
            tools: ['Read metrics on 2 accounts'],
            bars: [
              { platform: 'instagram', value: 0.9 },
              { platform: 'linkedin', value: 0.7 },
            ],
            text: 'Instagram gets more saves, LinkedIn more comments. Behind-the-scenes posts did well on both.',
          },
        },
      ],
    },
  },
  es: {
    platformNames: { instagram: 'Instagram', linkedin: 'LinkedIn', x: 'X' },
    status: { draft: 'Borrador · sin publicar', scheduled: 'Programado' },
    example: 'Cuenta de ejemplo: Nighthawk Pizza',
    groups: {
      plan: [
        {
          prompt: 'Planifica las publicaciones de la semana que viene para Instagram, LinkedIn y X, y enséñame el calendario.',
          result: {
            kind: 'drafts',
            tools: ['Leídas las últimas publicaciones de 3 cuentas', 'Guardados 3 borradores'],
            intro: 'Esta es la semana que viene, una publicación por cuenta, cada una con su estilo:',
            drafts: [
              { platform: 'instagram', when: 'Mar 9:00', text: 'Recién salidas del horno. Tres pizzas nuevas esta semana. ¿Cuál primero?', status: 'draft' },
              { platform: 'linkedin', when: 'Mié 8:30', text: 'Duplicamos la preparación de los jueves tras el mes pasado. Esto es lo que cambió en la cocina.', status: 'draft' },
              { platform: 'x', when: 'Jue 12:00', text: 'Carta nueva el jueves. Tres pizzas, un horno, cero atajos.', status: 'draft' },
            ],
            close: '¿Las publico ya, las programo o las dejo como borradores?',
          },
        },
        {
          prompt: 'Convierte este artículo del blog en una publicación para cada una de mis cuentas.',
          result: {
            kind: 'drafts',
            tools: ['Leído el artículo', 'Leídas las últimas publicaciones de 3 cuentas', 'Guardados 3 borradores'],
            intro: 'Tres versiones de «Cómo hacemos nuestra masa», una por cuenta:',
            drafts: [
              { platform: 'instagram', when: 'Borrador', text: '72 horas. Eso reposa nuestra masa antes de entrar al horno. Desliza para ver los pasos.', status: 'draft' },
              { platform: 'linkedin', when: 'Borrador', text: 'Una masa lenta es una decisión de negocio, no solo una receta. Por qué la dejamos 72 horas.', status: 'draft' },
              { platform: 'x', when: 'Borrador', text: 'Nuestra masa reposa 72 horas. Merecen la pena.', status: 'draft' },
            ],
            close: '¿Las programo para esta semana?',
          },
        },
      ],
      publish: [
        {
          prompt: 'Publica este anuncio en todas mis cuentas, cada una con su estilo.',
          result: {
            kind: 'drafts',
            tools: ['Leídas las últimas publicaciones de 3 cuentas', 'Guardados 3 borradores'],
            intro: 'Listas para salir, cada una escrita para su cuenta:',
            drafts: [
              { platform: 'instagram', when: 'Lista', text: 'Desde noviembre abrimos los domingos. El mismo horno, un día más.', status: 'draft' },
              { platform: 'linkedin', when: 'Lista', text: 'Desde noviembre abrimos los domingos: dos turnos nuevos y una semana más larga para el equipo.', status: 'draft' },
              { platform: 'x', when: 'Lista', text: 'Los domingos ahora son de pizza. Desde noviembre.', status: 'draft' },
            ],
            close: '¿Publico las tres ya?',
          },
        },
        {
          prompt: 'Programa las versiones de LinkedIn y X para el martes a las 9.',
          result: {
            kind: 'drafts',
            tools: ['Programadas 2 publicaciones'],
            intro: 'Hecho. Las dos salen el martes a las 9:00:',
            drafts: [
              { platform: 'linkedin', when: 'Mar 9:00', text: 'Desde noviembre abrimos los domingos: dos turnos nuevos y una semana más larga para el equipo.', status: 'scheduled' },
              { platform: 'x', when: 'Mar 9:00', text: 'Los domingos ahora son de pizza. Desde noviembre.', status: 'scheduled' },
            ],
            close: 'La de Instagram sigue como borrador hasta que me digas.',
          },
        },
      ],
      learn: [
        {
          prompt: '¿Qué cuenta funcionó mejor el mes pasado, y por qué?',
          result: {
            kind: 'answer',
            tools: ['Leídas las métricas de 3 cuentas'],
            bars: [
              { platform: 'instagram', value: 1 },
              { platform: 'linkedin', value: 0.62 },
              { platform: 'x', value: 0.35 },
            ],
            text: 'Instagram, por guardados. Tus carruseles funcionaron mejor, sobre todo los de la cocina. ¿Más de esos el mes que viene?',
          },
        },
        {
          prompt: 'Compara la interacción de mi Instagram y mi LinkedIn este trimestre.',
          result: {
            kind: 'answer',
            tools: ['Leídas las métricas de 2 cuentas'],
            bars: [
              { platform: 'instagram', value: 0.9 },
              { platform: 'linkedin', value: 0.7 },
            ],
            text: 'Instagram consigue más guardados y LinkedIn más comentarios. Las publicaciones de detrás de las cámaras funcionaron bien en las dos.',
          },
        },
      ],
    },
  },
}
