import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, faqStructuredData, breadcrumbStructuredData, siteConfig } from '@/lib/seo';
import { AgenciesSolution } from '@/components/solutions/pages/agencies-solution';
import { StructuredData } from '@/components/seo/structured-data';

export const revalidate = 3600;

const META = {
  en: {
    title: 'Social media management for agencies | Antwork',
    description:
      'Run every client from its own workspace, in its own voice, without them bleeding into each other. Built for agencies, freelancers and community managers.',
    keywords:
      'social media management for agencies, agency social media tool, community manager tool, manage multiple clients social media, white label social media',
  },
  es: {
    title: 'Gestión de redes sociales para agencias | Antwork',
    description:
      'Lleva cada cliente en su propio espacio y con su propia voz, sin que se mezclen. Pensado para agencias, freelance y community managers.',
    keywords:
      'gestión de redes sociales para agencias, herramienta para agencias, community manager, gestionar varios clientes redes sociales',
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
    path: '/solutions/agencies',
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
  const pageUrl = `${siteConfig.url}${localePath}/solutions/agencies`;

  return (
    <>
      <AgenciesSolution
        locale={locale}
        eyebrow={c.eyebrow}
        hero={c.hero}
        roster={c.roster}
        setup={c.setup}
        approval={c.approval}
        reporting={c.reporting}
        faq={c.faq}
        related={c.related}
        cta={c.cta}
      />
      <StructuredData
        data={[
          breadcrumbStructuredData([
            { name: isEs ? 'Inicio' : 'Home', url: `${siteConfig.url}${localePath}` },
            { name: isEs ? 'Agencias' : 'Agencies', url: pageUrl },
          ]),
          faqStructuredData(c.faq.items),
        ]}
      />
    </>
  );
}

const CONTENT = {
  en: {
    eyebrow: 'Agencies',
    hero: {
      title: 'Every client, in their own voice',
      subtitle:
        'Each client gets its own workspace and its own connected accounts. You get one place to work from, and an assistant that already knows which brand it is writing as.',
      cta: 'Start free',
    },
    roster: {
      label: 'Your clients',
      clients: [
        { name: 'Northwind Coffee', voice: 'warm · playful', status: 'Approved' },
        { name: 'Vela Studio', voice: 'minimal · dry', status: '2 awaiting', pending: true },
        { name: 'Kestrel Legal', voice: 'formal · precise', status: 'Approved' },
        { name: 'Bloom Dental', voice: 'plain · friendly', status: '1 awaiting', pending: true },
      ],
      note: 'Switching client switches the accounts, the calendar, the media and the voice. Nothing bleeds between them.',
    },
    setup: {
      title: 'One workspace per client, set up once',
      subtitle: 'The separation is structural, not a naming convention you have to maintain.',
      steps: [
        {
          title: 'Create the workspace',
          description:
            'Name it after the client and connect their accounts. Accounts, calendar and media library all belong to that workspace and nowhere else.',
        },
        {
          title: 'Let it learn their voice',
          description:
            'Before every draft, your AI reads what that account has already published through Antwork, so you are not re-describing the brand in a prompt every Monday.',
        },
        {
          title: 'Draft from your assistant',
          description:
            'Work in Claude or ChatGPT. Name the client and it drafts in their voice, not in your agency house style and not in generic marketing English.',
        },
      ],
    },
    approval: {
      title: 'Review that does not live in email',
      subtitle:
        'The thing that makes agency work slow is rarely the writing. It is the round trip to get it signed off.',
      items: [
        {
          title: 'Reviewers see one workspace',
          description:
            'Add the client contact or an account lead to that single workspace. They can see its drafts and nothing from the rest of your roster.',
        },
        {
          title: 'Comments land on the post',
          description:
            'Feedback attaches to the draft it refers to, so "change the second one" stops being a guessing game across a thread.',
        },
        {
          title: 'Sending it back cancels the slot',
          description:
            'Disapproving a scheduled post pulls it out of the queue, so nothing publishes while the copy is still being argued about.',
        },
        {
          title: 'Approved posts keep their slot',
          description:
            'Nothing gets copied into a separate scheduler afterwards. The post goes out from the place it was reviewed.',
        },
      ],
    },
    reporting: {
      title: 'Month-end across the whole roster',
      subtitle: 'Ask for one client or all of them, without opening four dashboards.',
      label: 'Across 4 clients',
      metrics: [
        { value: '128', label: 'Posts published' },
        { value: '41.2k', label: 'Impressions' },
        { value: '3.8%', label: 'Engagement' },
        { value: '11', label: 'Accounts' },
      ],
      note: 'Numbers come back per account, re-read from each platform at the moment you ask rather than from an overnight snapshot.',
    },
    faq: {
      title: 'What agencies ask first',
      items: [
        {
          question: 'Is this any different if I am an in-house community manager?',
          answer:
            'The tool does not care how you are employed. Whether you are an agency, a freelancer or the community manager inside a company, the hard part is the same: several accounts, several voices, and sign-off from someone who is not you. That is what this page is about.',
        },
        {
          question: 'How many clients can I run?',
          answer:
            'There is no cap on workspaces. On the Pro plan there is no cap on connected accounts or posts either, so the limit is your capacity rather than your plan.',
        },
        {
          question: 'Can one client see another?',
          answer:
            'No. A workspace is a wall. Connected accounts, drafts, media and analytics never cross between workspaces, and membership is granted per workspace.',
        },
        {
          question: 'Do my clients need an Antwork account to approve posts?',
          answer:
            'Yes. Review happens inside the workspace, so a reviewer needs a login and membership of that one workspace. There is no public approval link today, and a reviewer added to one client can never see the others.',
        },
        {
          question: 'Is Antwork white-labelled?',
          answer:
            'Not today. A client who logs in to review posts sees Antwork. If your clients never log in and you present the work yourself, that never comes up.',
        },
        {
          question: 'Will every client end up sounding the same?',
          answer:
            'That is the failure mode we built against. The voice is read per account, fresh, from what that account has actually published, so a law firm and a coffee roaster do not converge on the same cheerful middle.',
        },
      ],
    },
    related: {
      title: 'Read next',
      items: [
        {
          href: '/features/workspaces',
          title: 'Workspaces',
          description: 'How the wall between clients actually works, and what belongs to each one.',
        },
        {
          href: '/features/voice-profiles',
          title: 'Voice profiles',
          description: 'How a brand voice gets learned from published posts instead of a prompt.',
        },
        {
          href: '/solutions/businesses',
          title: 'For businesses',
          description: 'Running one brand rather than a whole roster? This is the shorter version.',
        },
      ],
    },
    cta: {
      title: 'Add your first two clients free',
      description: 'Two connected accounts and twenty posts a month, no card. Enough to run one client end to end before you decide.',
      button: 'Start free',
    },
  },
  es: {
    eyebrow: 'Agencias',
    hero: {
      title: 'Cada cliente, con su propia voz',
      subtitle:
        'Cada cliente tiene su propio espacio y sus propias cuentas conectadas. Tú tienes un único sitio desde el que trabajar, y un asistente que ya sabe para qué marca está escribiendo.',
      cta: 'Empieza gratis',
    },
    roster: {
      label: 'Tus clientes',
      clients: [
        { name: 'Northwind Coffee', voice: 'cercana · con humor', status: 'Aprobado' },
        { name: 'Vela Studio', voice: 'sobria · seca', status: '2 pendientes', pending: true },
        { name: 'Kestrel Legal', voice: 'formal · precisa', status: 'Aprobado' },
        { name: 'Bloom Dental', voice: 'llana · amable', status: '1 pendiente', pending: true },
      ],
      note: 'Cambiar de cliente cambia las cuentas, el calendario, los archivos y la voz. Nada se mezcla entre ellos.',
    },
    setup: {
      title: 'Un espacio por cliente, configurado una vez',
      subtitle: 'La separación es estructural, no una convención de nombres que tengas que mantener a mano.',
      steps: [
        {
          title: 'Crea el espacio',
          description:
            'Ponle el nombre del cliente y conecta sus cuentas. Cuentas, calendario y biblioteca de medios pertenecen a ese espacio y a ningún otro.',
        },
        {
          title: 'Deja que aprenda su voz',
          description:
            'Antes de cada borrador, tu IA lee a través de Antwork lo que esa cuenta ya ha publicado, así no tienes que volver a describir la marca en un prompt cada lunes.',
        },
        {
          title: 'Redacta desde tu asistente',
          description:
            'Trabaja en Claude o ChatGPT. Nombra al cliente y redacta en su voz, no en el estilo de tu agencia ni en un español de marketing genérico.',
        },
      ],
    },
    approval: {
      title: 'Revisión que no vive en el correo',
      subtitle:
        'Lo que hace lento el trabajo de agencia casi nunca es escribir. Es la ida y vuelta hasta conseguir el visto bueno.',
      items: [
        {
          title: 'Quien revisa ve un solo espacio',
          description:
            'Añade al contacto del cliente o al responsable de cuenta a ese espacio concreto. Verá sus borradores y nada del resto de tu cartera.',
        },
        {
          title: 'Los comentarios van en el post',
          description:
            'El comentario queda pegado al borrador al que se refiere, así "cambia el segundo" deja de ser una adivinanza dentro de un hilo.',
        },
        {
          title: 'Devolverlo cancela el hueco',
          description:
            'Rechazar un post programado lo saca de la cola, así nada se publica mientras todavía se está discutiendo el texto.',
        },
        {
          title: 'Lo aprobado mantiene su hueco',
          description:
            'No hay que copiar nada después a otro programador. El post sale desde el mismo sitio donde se revisó.',
        },
      ],
    },
    reporting: {
      title: 'Cierre de mes de toda la cartera',
      subtitle: 'Pregunta por un cliente o por todos, sin abrir cuatro paneles.',
      label: 'En 4 clientes',
      metrics: [
        { value: '128', label: 'Posts publicados' },
        { value: '41,2k', label: 'Impresiones' },
        { value: '3,8%', label: 'Interacción' },
        { value: '11', label: 'Cuentas' },
      ],
      note: 'Los números llegan por cuenta, releídos de cada plataforma en el momento en que preguntas y no de una copia de la noche anterior.',
    },
    faq: {
      title: 'Lo que preguntan las agencias',
      items: [
        {
          question: '¿Cambia algo si soy community manager en plantilla?',
          answer:
            'A la herramienta le da igual cómo estés contratado. Seas agencia, freelance o el community manager dentro de una empresa, la parte difícil es la misma: varias cuentas, varias voces y una aprobación que no depende de ti. De eso va esta página.',
        },
        {
          question: '¿Cuántos clientes puedo llevar?',
          answer:
            'No hay límite de espacios. En el plan Pro tampoco hay límite de cuentas conectadas ni de posts, así que el techo lo pone tu capacidad y no tu plan.',
        },
        {
          question: '¿Puede un cliente ver a otro?',
          answer:
            'No. Un espacio es un muro. Las cuentas conectadas, los borradores, los archivos y las analíticas nunca cruzan de un espacio a otro, y el acceso se concede espacio por espacio.',
        },
        {
          question: '¿Mis clientes necesitan cuenta en Antwork para aprobar?',
          answer:
            'Sí. La revisión ocurre dentro del espacio, así que quien revise necesita acceso y pertenecer a ese espacio concreto. Hoy no hay enlace público de aprobación, y quien entra en un cliente nunca ve los demás.',
        },
        {
          question: '¿Antwork es de marca blanca?',
          answer:
            'Hoy no. Un cliente que entre a revisar posts verá Antwork. Si tus clientes no entran nunca y presentas tú el trabajo, esto no llega a aparecer.',
        },
        {
          question: '¿No van a acabar sonando todos igual?',
          answer:
            'Ese es justo el fallo contra el que está construido. La voz se lee, al momento y por cuenta, de lo que cada cuenta ha publicado de verdad, así que un despacho de abogados y una tostadora de café no convergen en el mismo tono alegre de siempre.',
        },
      ],
    },
    related: {
      title: 'Sigue por aquí',
      items: [
        {
          href: '/features/workspaces',
          title: 'Espacios de trabajo',
          description: 'Cómo funciona de verdad el muro entre clientes y qué pertenece a cada uno.',
        },
        {
          href: '/features/voice-profiles',
          title: 'Perfiles de voz',
          description: 'Cómo se aprende una voz de marca a partir de posts publicados en vez de un prompt.',
        },
        {
          href: '/solutions/businesses',
          title: 'Para empresas',
          description: '¿Llevas una sola marca y no una cartera de clientes? Esta es la versión corta.',
        },
      ],
    },
    cta: {
      title: 'Añade tus dos primeros clientes gratis',
      description: 'Dos cuentas conectadas y veinte posts al mes, sin tarjeta. Suficiente para llevar un cliente de principio a fin antes de decidir.',
      button: 'Empieza gratis',
    },
  },
};
