'use client'

import React from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'

/** Ring radii and mark sizes as fractions of the orbit square, after the 640px canvas frame. */
const R1 = 150 / 640
const R2 = 270 / 640
const AGENT_SIZE = 54 / 640
const NETWORK_SIZE = 64 / 640
const HUB_SIZE = 144 / 640

/** One node on a ring: a real link to the page that mark stands for. */
export type OrbitMarkData = { key: string; name: string; logo: string; href: string; detail?: string }
export type OrbitRing = { marks: OrbitMarkData[]; label: string }

/**
 * The networks section, as designed in antwork.pen ("NETWORKS — alt E: constellation"):
 * Antwork in the middle, the agents people already use on the inner ring, the networks
 * on the outer one, so it reads agent → Antwork → network.
 *
 * The same drawing serves the cluster pages centred on one member: an agent hub puts
 * that agent in the middle with the networks around it, a network page the reverse.
 * Those pass a `centre` and only an `outer` ring, and `captions` to print each name
 * under its mark (so the link carries visible text, not just an aria-label).
 *
 * Behind it a WebGL shader (the canvas's orbit-paper.glsl) turns the dashed rings,
 * sends a ripple out from the middle and warms the arc nearest the cursor. It only
 * animates while on screen, draws one still frame under reduced motion, and without
 * WebGL the static SVG rings beneath it are all there is.
 */
export function NetworkConstellation({
  centre,
  inner,
  outer,
  captions = false,
  compact = false,
  labelGround = 'bg-[#FFFEF9]',
}: {
  /** The mark in the middle. Antwork's own when left out. Not a link: it is the page you are on. */
  centre?: { name: string; logo: string }
  inner?: OrbitRing
  outer: OrbitRing
  captions?: boolean
  /** A smaller orbit, for a band that carries other content beside it. */
  compact?: boolean
  /** The ring labels sit on a patch of the section's ground so the dashes stop behind them. */
  labelGround?: string
}) {
  const stageRef = React.useRef<HTMLDivElement>(null)
  const orbitRef = React.useRef<HTMLDivElement>(null)
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const r1 = inner ? R1 : 0

  React.useEffect(() => {
    const stage = stageRef.current
    const orbit = orbitRef.current
    const canvas = canvasRef.current
    if (!stage || !orbit || !canvas) return
    return startOrbitShader(stage, orbit, canvas, r1)
  }, [r1])

  return (
    <div ref={stageRef} className="relative w-full py-4 md:py-6">
      <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />
      <div ref={orbitRef} className={cn('relative mx-auto aspect-square w-full', compact ? 'max-w-[500px]' : 'max-w-[640px]')}>
        {/* The rings as plain SVG: what shows before the shader draws, and without WebGL. */}
        <svg aria-hidden viewBox="0 0 640 640" className="absolute inset-0 h-full w-full text-rule">
          {inner ? <circle cx="320" cy="320" r="150" fill="none" stroke="currentColor" strokeDasharray="3 4" /> : null}
          <circle cx="320" cy="320" r="270" fill="none" stroke="currentColor" strokeDasharray="4 5" />
        </svg>

        <span
          className="absolute left-1/2 top-1/2 flex aspect-square -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-flame bg-white shadow-[0_10px_40px_rgba(255,109,31,0.2)]"
          style={{ width: `${HUB_SIZE * 100}%` }}
        >
          {centre ? (
            <Image src={centre.logo} alt={centre.name} width={64} height={64} unoptimized className="h-[48%] w-[48%] object-contain" />
          ) : (
            <Image src="/logo.svg" alt="Antwork" width={92} height={92} className="h-[64%] w-[64%] object-contain" />
          )}
        </span>

        {inner?.marks.map((m, i) => (
          <OrbitMark
            key={m.key}
            mark={m}
            angle={-90 + i * (360 / inner.marks.length)}
            radius={R1}
            size={AGENT_SIZE}
            caption={captions}
          />
        ))}
        {outer.marks.map((m, i) => (
          <OrbitMark
            key={m.key}
            mark={m}
            angle={-90 + 180 / outer.marks.length + i * (360 / outer.marks.length)}
            radius={R2}
            size={NETWORK_SIZE}
            caption={captions}
          />
        ))}

        {inner ? <RingLabel text={inner.label} angle={-22} radius={R1} className={cn('text-ink-soft', labelGround)} /> : null}
        <RingLabel text={outer.label} angle={-40} radius={R2 + 0.05} className={cn('text-[#C2410C]', labelGround)} />
      </div>
    </div>
  )
}

function at(angle: number, radius: number) {
  const a = (angle * Math.PI) / 180
  return { left: `${50 + radius * 100 * Math.cos(a)}%`, top: `${50 + radius * 100 * Math.sin(a)}%` }
}

function OrbitMark({
  mark,
  angle,
  radius,
  size,
  caption,
}: {
  mark: OrbitMarkData
  angle: number
  radius: number
  size: number
  caption: boolean
}) {
  return (
    <Link
      href={mark.href as never}
      aria-label={mark.detail ? `${mark.name}: ${mark.detail}` : mark.name}
      className="absolute z-10 flex aspect-square -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-rule bg-white shadow-[0_6px_18px_rgba(26,26,26,0.08)] transition-[transform,border-color] duration-200 hover:z-20 hover:-translate-y-[calc(50%+3px)] hover:border-flame focus-visible:z-20 focus-visible:border-flame focus-visible:outline-none"
      style={{ ...at(angle, radius), width: `${size * 100}%` }}
    >
      {/* With no caption the image's alt is the link's text for a crawler; with one, the caption is. */}
      <Image src={mark.logo} alt={caption ? '' : mark.name} width={32} height={32} unoptimized className="h-[48%] w-[48%] object-contain" />
      {caption ? (
        <span className="absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap font-mono text-[9.5px] font-medium uppercase tracking-[0.08em] text-ink-soft md:mt-1.5 md:text-[10.5px]">
          {mark.name}
        </span>
      ) : null}
    </Link>
  )
}

function RingLabel({ text, angle, radius, className }: { text: string; angle: number; radius: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'absolute hidden -translate-y-1/2 whitespace-nowrap px-2 py-0.5 font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] md:block',
        className
      )}
      style={at(angle, radius)}
    >
      [{text}]
    </span>
  )
}

const VERTEX = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }'

// orbit-paper.glsl from the canvas, with a transparent ground and the orbit's centre and radii
// passed in (device pixels, y up) instead of assumed from the frame.
const FRAGMENT = `
precision mediump float;
uniform vec2 u_mouse;
uniform vec2 u_center;
uniform float u_time;
uniform float u_r1;
uniform float u_r2;
uniform float u_dpr;

const vec3 RULE = vec3(0.86, 0.84, 0.79);
const vec3 FLAME = vec3(1.0, 0.427, 0.122);

float ring(float r, float R, float a, float dash) {
  float line = 1.0 - smoothstep(0.0, 1.2 * u_dpr, abs(r - R));
  return line * step(0.45, fract(a * R / dash));
}

vec4 over(vec4 under, vec3 c, float a) {
  return vec4(c * a + under.rgb * (1.0 - a), a + under.a * (1.0 - a));
}

void main() {
  vec2 f = gl_FragCoord.xy;
  vec2 p = f - u_center;
  vec2 m = u_mouse - u_center;
  float s = u_r2 / 270.0;
  float r = length(p);
  float a = atan(p.y, p.x);

  float cell = 9.0 * u_dpr;
  vec2 g = floor(f / cell) * cell + 0.5 * cell;
  float size = 0.38 * exp(-length(g - u_center) / (120.0 * s)) + 0.3 * exp(-length(g - u_mouse) / (70.0 * u_dpr));
  float dotMask = 1.0 - smoothstep(size * cell - 0.7 * u_dpr, size * cell + 0.5 * u_dpr, length(f - g));

  float rings = max(ring(r, u_r1, a + u_time * 0.075, 7.0 * u_dpr), ring(r, u_r2, a - u_time * 0.05, 9.0 * u_dpr));

  float reach = u_r2 + 80.0 * s;
  float w = fract(u_time * 0.15) * reach;
  float ripple = (1.0 - smoothstep(0.0, 2.5 * u_dpr, abs(r - w))) * (1.0 - w / reach);

  float ma = atan(m.y, m.x);
  float da = abs(mod(a - ma + 3.14159, 6.28318) - 3.14159);
  float arc = (1.0 - smoothstep(0.0, 0.45, da)) * (1.0 - smoothstep(0.0, 1.6 * u_dpr, min(abs(r - u_r1), abs(r - u_r2))));
  arc *= 1.0 - smoothstep(0.0, 140.0 * s, min(abs(length(m) - u_r1), abs(length(m) - u_r2)));

  vec4 col = vec4(0.0);
  col = over(col, FLAME, dotMask * 0.35);
  col = over(col, RULE, rings);
  col = over(col, FLAME, clamp(ripple * 0.5 + arc, 0.0, 1.0));
  gl_FragColor = col;
}
`

/**
 * Runs the orbit shader on `canvas`; returns the cleanup. Leaves the canvas blank without WebGL.
 * `r1` is the inner ring's radius as a fraction of the orbit, 0 for none (a 0 ring is a dot under the centre mark).
 */
function startOrbitShader(stage: HTMLElement, orbit: HTMLElement, canvas: HTMLCanvasElement, r1: number): () => void {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false })
  if (!gl) return () => {}
  const program = link(gl)
  if (!program) return () => {}

  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(program, 'p')
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  const u = (name: string) => gl.getUniformLocation(program, name)
  const [uMouse, uCenter, uTime, uR1, uR2, uDpr] = ['u_mouse', 'u_center', 'u_time', 'u_r1', 'u_r2', 'u_dpr'].map(u)

  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  const mouse = { x: -1e5, y: -1e5 }
  let dpr = 1
  let frame = 0
  let visible = false
  const start = performance.now()

  const draw = () => {
    const box = canvas.getBoundingClientRect()
    const o = orbit.getBoundingClientRect()
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform2f(uMouse, mouse.x, mouse.y)
    gl.uniform2f(uCenter, (o.left + o.width / 2 - box.left) * dpr, (box.bottom - (o.top + o.height / 2)) * dpr)
    gl.uniform1f(uTime, reduced ? 2 : (performance.now() - start) / 1000)
    gl.uniform1f(uR1, o.width * r1 * dpr)
    gl.uniform1f(uR2, o.width * R2 * dpr)
    gl.uniform1f(uDpr, dpr)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  const loop = () => {
    draw()
    frame = visible && !reduced ? requestAnimationFrame(loop) : 0
  }
  const kick = () => {
    if (!frame) frame = requestAnimationFrame(loop)
  }

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(canvas.clientWidth * dpr)
    canvas.height = Math.round(canvas.clientHeight * dpr)
    kick()
  }
  const onMove = (e: PointerEvent) => {
    const box = canvas.getBoundingClientRect()
    mouse.x = (e.clientX - box.left) * dpr
    mouse.y = (box.bottom - e.clientY) * dpr
    kick()
  }
  const onLeave = () => {
    mouse.x = mouse.y = -1e5
    kick()
  }

  const sizes = new ResizeObserver(resize)
  sizes.observe(stage)
  const seen = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (visible) kick()
  })
  seen.observe(stage)
  stage.addEventListener('pointermove', onMove)
  stage.addEventListener('pointerleave', onLeave)
  resize()

  return () => {
    cancelAnimationFrame(frame)
    sizes.disconnect()
    seen.disconnect()
    stage.removeEventListener('pointermove', onMove)
    stage.removeEventListener('pointerleave', onLeave)
    // Not loseContext(): a remount (React's dev double-run included) gets the same context back.
    gl.deleteBuffer(buffer)
    gl.deleteProgram(program)
  }
}

function link(gl: WebGLRenderingContext): WebGLProgram | null {
  const compile = (type: number, src: string) => {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, src)
    gl.compileShader(shader)
    return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null
  }
  const vs = compile(gl.VERTEX_SHADER, VERTEX)
  const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT)
  const program = gl.createProgram()
  if (!vs || !fs || !program) return null
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  return program
}
