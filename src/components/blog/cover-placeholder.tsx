import Image from 'next/image';

/**
 * What a blog cover slot shows when the post has no drawable cover: the
 * Antwork mark on the band colour, instead of an empty box (#3438). Fills its
 * parent, which is already `relative` and sized by the card.
 * `blog-covers.test.ts` keeps every published post from needing it.
 */
export function CoverPlaceholder() {
  return (
    <span aria-hidden className="absolute inset-0 flex items-center justify-center bg-band">
      <Image src="/logo.svg" alt="" width={64} height={64} className="w-1/4 max-w-16 h-auto opacity-40" />
    </span>
  );
}
