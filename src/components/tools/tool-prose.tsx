import React from 'react';

export type ProseBlock =
  | { title: string; paragraphs: string[] }
  | { title: string; intro?: string; items: string[] };

/**
 * The supporting prose under a tool, in the new design's card language.
 *
 * Each page builds its own array from its own keys rather than this component
 * walking the message tree: the `about` namespaces grew independently and no
 * two have the same shape, so guessing at runtime would fail silently the first
 * time somebody adds a section.
 */
export default function ToolProse({
  eyebrow,
  blocks,
}: {
  eyebrow?: string;
  blocks: ProseBlock[];
}) {
  return (
    <section className="py-16 px-4 bg-[#FDFCF9]">
      <div className="container mx-auto">
        {eyebrow && (
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-6">
            {eyebrow}
          </p>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {blocks.map((block) => (
            <div
              key={block.title}
              className="bg-[#FDFCF9] border border-[#D8D3C9] rounded p-6 flex flex-col gap-3"
            >
              <h2 className="font-ibm-plex text-[19px] font-semibold tracking-[-0.3px] text-[#1A1A1A]">
                {block.title}
              </h2>
              {'paragraphs' in block ? (
                block.paragraphs.map((p, i) => (
                  <p key={i} className="text-[14px] leading-[23px] text-[#555555]">
                    {p}
                  </p>
                ))
              ) : (
                <>
                  {block.intro && (
                    <p className="text-[14px] leading-[23px] text-[#555555]">{block.intro}</p>
                  )}
                  <ul className="flex flex-col gap-2">
                    {block.items.map((item, i) => (
                      <li key={i} className="flex gap-2.5 text-[14px] leading-[22px] text-[#555555]">
                        <span className="font-mono text-[10px] font-semibold text-[#FF6D1F] pt-1 shrink-0">
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <span dangerouslySetInnerHTML={{ __html: item }} />
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
