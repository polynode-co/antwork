import Image from 'next/image';

/**
 * A quote with the person who said it: a round headshot, their name and role,
 * and their company's logo. For customer stories, where the face and the
 * company are part of the claim.
 *
 * Used from MDX as `<PersonQuote name="…" role="…" photo="/blog/…" photoAlt="…"
 * logo="/blog/….svg" logoAlt="…" quote="…" />`. Paths are site-relative
 * files under `public/`, so a new headshot or logo is a file replacement.
 */
export function PersonQuote({
  name,
  role,
  photo,
  photoAlt,
  logo,
  logoAlt,
  quote,
}: {
  name: string;
  role: string;
  photo: string;
  photoAlt: string;
  logo?: string;
  logoAlt?: string;
  quote: string;
}) {
  return (
    <figure className="my-10 rounded-[4px] border-[1.5px] border-ink bg-paper p-5 shadow-[0_5px_0_0_theme(colors.lift)] md:p-8">
      <blockquote className="m-0 border-0 p-0 font-ibm-plex text-[21px] font-bold leading-[1.3] text-ink md:text-[26px]">
        “{quote}”
      </blockquote>
      <figcaption className="mt-6 flex flex-wrap items-center gap-4 border-t border-rule pt-5">
        <Image
          src={photo}
          alt={photoAlt}
          width={112}
          height={112}
          className="h-14 w-14 shrink-0 rounded-full border-[1.5px] border-ink object-cover"
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-sans text-[15px] font-semibold text-ink">{name}</span>
          <span className="font-sans text-[13.5px] text-ink-soft">{role}</span>
        </span>
        {logo && (
          // An SVG goes through as is: there is nothing for the optimizer to resize.
          <Image src={logo} alt={logoAlt ?? ''} width={140} height={32} unoptimized className="h-8 w-auto shrink-0" />
        )}
      </figcaption>
    </figure>
  );
}
