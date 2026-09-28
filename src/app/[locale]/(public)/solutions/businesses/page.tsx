import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, faqStructuredData, breadcrumbStructuredData, siteConfig } from '@/lib/seo';
import { BusinessesSolution } from '@/components/solutions/pages/businesses-solution';
import { StructuredData } from '@/components/seo/structured-data';

export const revalidate = 3600;

const META = {
  en: {
    title: 'Social media management for small business | Antwork',
    description:
      'For companies with no one dedicated to social media. Write a week of posts in one sitting from the AI you already use, in your own voice.',
    keywords:
      'social media management for small business, social media for startups, small business social media tool, ai social media scheduler, startup social media',
  },
  es: {
    title: 'Gestión de redes sociales para empresas | Antwork',
    description:
      'Para empresas que no tienen a nadie dedicado a las redes. Escribe una semana de posts de una sentada desde la IA que ya usas, con tu propia voz.',
    keywords:
      'gestión de redes sociales para empresas, redes sociales para startups, herramienta redes sociales pymes, programar posts con ia',
  },
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  const m = META[locale === 'es' ? 'es' : 'en'];
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  return generatePageMetadata({
    locale,
    title: m.title,
    description: m.description,
    type: 'solution',
    path: '/solutions/businesses',
    keywords: m.keywords.split(', '),
    noIndex: isDev,
  });
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const isEs = locale === 'es';
  const c = CONTENT[isEs ? 'es' : 'en'];
  const localePath = isEs ? '/es' : '';
  const pageUrl = `${siteConfig.url}${localePath}/solutions/businesses`;

  return (
    <>
      <BusinessesSolution
        locale={locale}
        eyebrow={c.eyebrow}
        hero={c.hero}
        week={c.week}
        stuck={c.stuck}
        howItWorks={c.howItWorks}
        moments={c.moments}
        safety={c.safety}
        faq={c.faq}
        related={c.related}
        cta={c.cta}
      />
      <StructuredData
        data={[
          breadcrumbStructuredData([
            { name: isEs ? 'Inicio' : 'Home', url: `${siteConfig.url}${localePath}` },
            { name: isEs ? 'Empresas' : 'Businesses', url: pageUrl },
          ]),
          faqStructuredData(c.faq.items),
        ]}
      />
    </>
  );
}

const CONTENT = {
  en: {
    eyebrow: 'Businesses & startups',
    hero: {
      title: 'Social media without a social media team',
      subtitle:
        'Nobody here does this full time, and hiring for it is not the next thing you need. Write the week in one sitting from the AI you already have open, and let it go out on its own.',
      cta: 'Start free',
    },
    week: {
      label: 'Monday, once',
      prompt: 'Plan next week for us. Two LinkedIn, one Instagram. We shipped the new billing page.',
      days: [
        { day: 'Mon', post: 'Billing page is live, and why we rebuilt it', platform: 'linkedin' as const },
        { day: 'Wed', post: 'Behind the rebuild: three things we got wrong', platform: 'linkedin' as const },
        { day: 'Fri', post: 'Team shot from launch day', platform: 'instagram' as const },
      ],
      note: 'Drafted, scheduled and queued in one exchange. You look at it again on Friday, or you do not.',
    },
    stuck: {
      title: 'Where it actually breaks down',
      subtitle: 'Not for lack of a tool. Most companies already pay for one.',
      problemLabel: 'What happens',
      promiseLabel: 'What changes',
      items: [
        {
          problem:
            'You post three times in a good week, then nothing for a month because something caught fire. The account looks abandoned right when someone checks it before a sales call.',
          promise:
            'A week gets written in one sitting and publishes on its own. Quiet weeks stop being visible from outside the company.',
        },
        {
          problem:
            'Writing the post takes twenty minutes, but deciding what to post takes the whole afternoon, so it slides to next week again.',
          promise:
            'Your assistant already knows what you shipped and how the account sounds. You approve or redirect instead of starting at a blank box.',
        },
        {
          problem:
            'It reads like a company wrote it, because a different person wrote each one and none of them agreed on a voice.',
          promise:
            'The voice comes from what the account has already published, so the posts sound like the same company on Monday and on Friday.',
        },
      ],
    },
    howItWorks: {
      title: 'A week in one sitting',
      steps: [
        {
          title: 'Connect the accounts once',
          description:
            'LinkedIn, Instagram, X and the rest. This is the only part that looks like setting up a tool.',
        },
        {
          title: 'Tell your assistant what happened',
          description:
            'A shipped feature, a hire, a customer story. One sentence is enough context for a week of posts.',
        },
        {
          title: 'Approve the week',
          description:
            'Read them together, change the one that is off, and let the rest go. Editing three drafts is faster than writing one.',
        },
        {
          title: 'Get on with your actual job',
          description:
            'Posts publish on their schedule. Nothing needs a person present at nine on a Tuesday.',
        },
      ],
    },
    moments: {
      title: 'The moments that actually matter',
      subtitle: 'Most of a company year is quiet. These are the weeks worth getting right.',
      items: [
        {
          title: 'Launch day',
          description:
            'One announcement, shaped differently per platform, queued across the day instead of posted five times in one minute.',
        },
        {
          title: 'Building in public',
          description:
            'The steady drip that makes a young company look alive: what shipped, what broke, what you learned. It compounds precisely because it is boring to maintain.',
        },
        {
          title: 'Hiring',
          description:
            'A role posted the same week it opens, from the account candidates actually check, without waiting for someone to find the time.',
        },
        {
          title: 'Customer stories',
          description:
            'The thing you meant to post about that great call and never did, written while you still remember the details.',
        },
        {
          title: 'Recurring updates',
          description:
            'The monthly changelog or the weekly tip that nobody owns, running on a schedule rather than on someone remembering.',
        },
        {
          title: 'Events',
          description:
            'Before, during and after a conference, queued in advance so nobody is drafting posts from a booth.',
        },
      ],
    },
    safety: {
      title: 'Before it goes out',
      subtitle: 'Automation is only comfortable if the wrong thing cannot publish itself.',
      items: [
        {
          title: 'Nothing publishes unreviewed',
          description:
            'Drafting and publishing are separate steps. A post sits as a draft until a person schedules or publishes it.',
        },
        {
          title: 'Pull it back before it lands',
          description:
            'Disapproving a scheduled post removes it from the queue and cancels its slot, right up until it goes out.',
        },
        {
          title: 'It fits the platform',
          description:
            'Character limits and media rules are checked per platform, so a post does not get truncated into nonsense.',
        },
        {
          title: 'One voice, on the record',
          description:
            'Posts are drafted against the account\'s own recent posts, which are a much easier thing to hand to a new hire than a tone-of-voice PDF.',
        },
      ],
    },
    faq: {
      title: 'Reasonable questions',
      items: [
        {
          question: 'We are a startup, not a small business. Is this the same page?',
          answer:
            'Yes, deliberately. A four-person startup and a twelve-person company have the same problem: social matters, nobody owns it, and it is nobody\'s main job. The launch-day and build-in-public material above is the part written for you.',
        },
        {
          question: 'Do I need to learn another tool?',
          answer:
            'You work in Claude, ChatGPT or whichever assistant you already use. Antwork connects to it, so the drafting happens in a window you already have open. The web app is there when you want a calendar view, not as the place you live.',
        },
        {
          question: 'Is it actually free to start?',
          answer:
            'Two connected accounts and twenty posts a month, no card. That is a real month of posting for most companies at this size, not a seven-day trial.',
        },
        {
          question: 'Will it post something embarrassing?',
          answer:
            'It cannot publish on its own. Drafting and publishing are separate steps, and a scheduled post can be pulled out of the queue any time before it goes.',
        },
        {
          question: 'What if we already pay for a scheduler?',
          answer:
            'Then you already have the easy half. The part that does not get solved by a calendar is deciding what to write and writing it, which is where the week actually goes.',
        },
      ],
    },
    related: {
      title: 'Read next',
      items: [
        {
          href: '/features/scheduling',
          title: 'Scheduling',
          description: 'What the queue looks like once a week of posts is in it.',
        },
        {
          href: '/features/ai-content',
          title: 'AI drafting',
          description: 'One sentence in, a finished post out, in the chat you already use.',
        },
        {
          href: '/solutions/agencies',
          title: 'For agencies',
          description: 'Running social for clients rather than for yourself? Start here instead.',
        },
      ],
    },
    cta: {
      title: 'Write next week in the next ten minutes',
      description: 'Two accounts and twenty posts a month, free, no card. Enough to find out whether this survives a real week.',
      button: 'Start free',
    },
  },
  es: {
    eyebrow: 'Empresas y startups',
    hero: {
      title: 'Redes sociales sin un equipo de redes',
      subtitle:
        'Aquí nadie se dedica a esto a tiempo completo, y contratar a alguien no es lo siguiente que necesitas. Escribe la semana de una sentada desde la IA que ya tienes abierta y deja que salga sola.',
      cta: 'Empieza gratis',
    },
    week: {
      label: 'Lunes, una vez',
      prompt: 'Planifica la semana que viene. Dos de LinkedIn, uno de Instagram. Hemos sacado la nueva página de facturación.',
      days: [
        { day: 'Lun', post: 'La página de facturación ya está, y por qué la rehicimos', platform: 'linkedin' as const },
        { day: 'Mié', post: 'Detrás del cambio: tres cosas que hicimos mal', platform: 'linkedin' as const },
        { day: 'Vie', post: 'Foto del equipo el día del lanzamiento', platform: 'instagram' as const },
      ],
      note: 'Redactado, programado y en cola en una sola conversación. El viernes lo miras otra vez, o no.',
    },
    stuck: {
      title: 'Dónde se rompe de verdad',
      subtitle: 'No por falta de herramienta. Casi todas las empresas ya pagan una.',
      problemLabel: 'Lo que pasa',
      promiseLabel: 'Lo que cambia',
      items: [
        {
          problem:
            'Publicas tres veces en una buena semana y luego nada en un mes porque se lió algo. La cuenta parece abandonada justo cuando alguien la mira antes de una llamada de ventas.',
          promise:
            'La semana se escribe de una sentada y se publica sola. Las semanas malas dejan de verse desde fuera de la empresa.',
        },
        {
          problem:
            'Escribir el post son veinte minutos, pero decidir qué publicar se lleva la tarde entera, así que otra vez se va a la semana siguiente.',
          promise:
            'Tu asistente ya sabe qué habéis sacado y cómo suena la cuenta. Apruebas o rediriges en vez de empezar delante de una caja en blanco.',
        },
        {
          problem:
            'Se nota que lo ha escrito una empresa, porque cada post lo escribió una persona distinta y ninguna se puso de acuerdo en el tono.',
          promise:
            'La voz sale de lo que la cuenta ya ha publicado, así que los posts suenan a la misma empresa el lunes y el viernes.',
        },
      ],
    },
    howItWorks: {
      title: 'Una semana de una sentada',
      steps: [
        {
          title: 'Conecta las cuentas una vez',
          description:
            'LinkedIn, Instagram, X y las demás. Esta es la única parte que se parece a configurar una herramienta.',
        },
        {
          title: 'Cuéntale a tu asistente qué ha pasado',
          description:
            'Una función nueva, una incorporación, un caso de cliente. Con una frase hay contexto suficiente para una semana.',
        },
        {
          title: 'Aprueba la semana',
          description:
            'Léelos juntos, cambia el que no encaje y deja ir el resto. Editar tres borradores es más rápido que escribir uno.',
        },
        {
          title: 'Vuelve a tu trabajo de verdad',
          description:
            'Los posts salen a su hora. Nadie tiene que estar delante un martes a las nueve.',
        },
      ],
    },
    moments: {
      title: 'Los momentos que sí importan',
      subtitle: 'Casi todo el año de una empresa es tranquilo. Estas son las semanas que conviene no fallar.',
      items: [
        {
          title: 'Día de lanzamiento',
          description:
            'Un anuncio, con forma distinta en cada plataforma, repartido a lo largo del día en vez de publicado cinco veces en un minuto.',
        },
        {
          title: 'Construir en público',
          description:
            'El goteo constante que hace que una empresa joven parezca viva: qué has sacado, qué se rompió, qué aprendiste. Funciona precisamente porque es aburrido de mantener.',
        },
        {
          title: 'Contratar',
          description:
            'Una vacante publicada la misma semana que se abre, desde la cuenta que los candidatos miran de verdad, sin esperar a que alguien saque el rato.',
        },
        {
          title: 'Casos de cliente',
          description:
            'Eso que ibas a publicar sobre aquella llamada buenísima y nunca publicaste, escrito mientras aún recuerdas los detalles.',
        },
        {
          title: 'Novedades recurrentes',
          description:
            'El changelog mensual o el consejo semanal que no tiene dueño, funcionando por calendario y no porque alguien se acuerde.',
        },
        {
          title: 'Eventos',
          description:
            'Antes, durante y después de un congreso, en cola por adelantado para que nadie redacte posts desde un stand.',
        },
      ],
    },
    safety: {
      title: 'Antes de que salga',
      subtitle: 'Automatizar solo se disfruta si lo que no debe publicarse no puede publicarse solo.',
      items: [
        {
          title: 'Nada se publica sin revisar',
          description:
            'Redactar y publicar son pasos distintos. Un post se queda en borrador hasta que una persona lo programa o lo publica.',
        },
        {
          title: 'Recupéralo antes de que salga',
          description:
            'Rechazar un post programado lo saca de la cola y cancela su hueco, hasta el mismo momento de publicarse.',
        },
        {
          title: 'Encaja en la plataforma',
          description:
            'Los límites de caracteres y las reglas de medios se comprueban por plataforma, así un post no acaba cortado a media frase.',
        },
        {
          title: 'Una sola voz, por escrito',
          description:
            'Los posts se redactan contra las publicaciones recientes de la propia cuenta, algo mucho más fácil de pasarle a alguien nuevo que un PDF de tono de marca.',
        },
      ],
    },
    faq: {
      title: 'Preguntas razonables',
      items: [
        {
          question: 'Somos una startup, no una pyme. ¿Es la misma página?',
          answer:
            'Sí, a propósito. Una startup de cuatro personas y una empresa de doce tienen el mismo problema: las redes importan, no son de nadie y no son el trabajo principal de nadie. La parte de lanzamiento y de construir en público está escrita para vosotros.',
        },
        {
          question: '¿Tengo que aprender otra herramienta?',
          answer:
            'Trabajas en Claude, ChatGPT o el asistente que ya uses. Antwork se conecta ahí, así que redactar ocurre en una ventana que ya tienes abierta. La app web está para cuando quieras ver el calendario, no para vivir dentro.',
        },
        {
          question: '¿De verdad se puede empezar gratis?',
          answer:
            'Dos cuentas conectadas y veinte posts al mes, sin tarjeta. Para una empresa de este tamaño eso es un mes real de publicaciones, no una prueba de siete días.',
        },
        {
          question: '¿Va a publicar algo embarazoso?',
          answer:
            'No puede publicar por su cuenta. Redactar y publicar son pasos distintos, y un post programado se puede sacar de la cola en cualquier momento antes de salir.',
        },
        {
          question: '¿Y si ya pagamos un programador de posts?',
          answer:
            'Entonces ya tenéis la mitad fácil resuelta. Lo que no arregla un calendario es decidir qué escribir y escribirlo, que es donde se va la semana.',
        },
      ],
    },
    related: {
      title: 'Sigue por aquí',
      items: [
        {
          href: '/features/scheduling',
          title: 'Programación',
          description: 'Qué aspecto tiene la cola cuando ya hay una semana de posts dentro.',
        },
        {
          href: '/features/ai-content',
          title: 'Redacción con IA',
          description: 'Una frase entra, un post terminado sale, en el chat que ya usas.',
        },
        {
          href: '/solutions/agencies',
          title: 'Para agencias',
          description: '¿Llevas redes de clientes y no las tuyas? Empieza por aquí.',
        },
      ],
    },
    cta: {
      title: 'Escribe la semana que viene en diez minutos',
      description: 'Dos cuentas y veinte posts al mes, gratis y sin tarjeta. Suficiente para ver si esto aguanta una semana real.',
      button: 'Empieza gratis',
    },
  },
};
