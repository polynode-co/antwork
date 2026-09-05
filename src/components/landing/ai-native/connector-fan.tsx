import React from 'react'
import Image from 'next/image'

/**
 * The wiring between the two hero grids: eight rows fanning into one hub and
 * back out again.
 *
 * It replaces a single arrow in a circle, which said "left, then right" and
 * nothing else. The claim the hero makes is that ANY of those clients reaches
 * ANY of those platforms through one thing in the middle, and eight-in,
 * eight-out is that sentence drawn rather than asserted.
 *
 * Desktop only. Below `md` the grids stack vertically, so a horizontal fan
 * would connect a column to the column beneath it — which is not what it
 * means. The stacked layout keeps the arrows in the two headers instead.
 *
 * The ports are pinned to the row centres of a 4-row grid whose cards are
 * 76px tall with 16px gutters (`gap-4`): 38, then every 92px. Both grids have
 * to keep that rhythm or the curves stop meeting the cards they point at,
 * which is the one way this drawing can be wrong without looking broken.
 */
const CARD_HEIGHT = 76
const ROW_GAP = 16
const ROW_CENTRES = [0, 1, 2, 3].map((i) => CARD_HEIGHT / 2 + i * (CARD_HEIGHT + ROW_GAP))
const WIDTH = 260
const HEIGHT = 352
const HUB_X = WIDTH / 2
const HUB_Y = HEIGHT / 2

/** One S-curve from an edge port to the hub, flat at both ends. */
function curve(fromX: number, fromY: number): string {
  const grip = fromX < HUB_X ? fromX + 80.6 : fromX - 80.6
  const release = fromX < HUB_X ? HUB_X - 65 : HUB_X + 65
  return `M${fromX} ${fromY} C ${grip} ${fromY} ${release} ${HUB_Y} ${HUB_X} ${HUB_Y}`
}

export function ConnectorFan({ label }: { label: string }) {
  const paths = ROW_CENTRES.flatMap((y) => [curve(0, y), curve(WIDTH, y)]).join(' ')

  return (
    <div
      aria-hidden="true"
      className="relative shrink-0"
      style={{ width: WIDTH, height: HEIGHT }}
    >
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full overflow-visible"
      >
        {/* One path for all eight curves: they are the same stroke and never
            animate independently, so eight elements would buy nothing.
            `vector-effect` keeps the stroke 1.5px under the non-uniform
            scaling `preserveAspectRatio="none"` allows. */}
        <path
          d={paths}
          fill="none"
          stroke="#C9C1B4"
          strokeWidth={1.5}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      {ROW_CENTRES.map((y) => (
        <React.Fragment key={y}>
          <span
            className="absolute w-2 h-2 rounded-full bg-[#C9C1B4]"
            style={{ left: -4, top: y - 4 }}
          />
          <span
            className="absolute w-2 h-2 rounded-full bg-[#C9C1B4]"
            style={{ left: WIDTH - 4, top: y - 4 }}
          />
        </React.Fragment>
      ))}

      {/* A disc of page ground under the hub, so the eight strokes stop at its
          edge instead of running visibly beneath a translucent-looking mark. */}
      <span
        className="absolute rounded-full bg-[#FAF8F4]"
        style={{ width: 112, height: 112, left: HUB_X - 56, top: HUB_Y - 56 }}
      />
      <span
        className="absolute flex items-center justify-center rounded-full bg-flame shadow-[0_4px_0_0_#11111126]"
        style={{ width: 84, height: 84, left: HUB_X - 42, top: HUB_Y - 42 }}
      >
        <Image src="/logo.svg" alt="" width={38} height={38} className="w-[38px] h-[38px] brightness-0 invert" />
      </span>
      <span
        className="absolute text-center font-sans text-[12px] font-bold tracking-[0.2em] text-[#6E6862]"
        style={{ width: 140, left: HUB_X - 70, top: HUB_Y + 52 }}
      >
        {label}
      </span>
    </div>
  )
}
