/**
 * Video duration, read from the container itself.
 *
 * Every platform caps how long a video may be — X at 140s, YouTube Shorts at
 * 180s, Threads at 300s, TikTok at whatever `creator_info` says for that
 * creator — and until now nothing in the publish path measured it. The numbers
 * sat in `platform-rules.json` as documentation while we uploaded the file and
 * let the platform decide, which costs a full upload before the rejection.
 *
 * No ffprobe: the Next.js image has no ffmpeg binary (the agent service does,
 * but that is a different container), and adding one to shave a rejection is
 * a poor trade. MP4 and MOV are both ISO base media format, and their duration
 * is in the `mvhd` box near the front of the file — a few hundred bytes of
 * parsing, no dependency.
 *
 * THE IMPORTANT PART IS WHAT THIS RETURNS WHEN IT IS UNSURE. Anything it
 * cannot confidently parse — WebM, a truncated buffer, a fragmented MP4 with a
 * zero duration — comes back as `null`, and callers must treat null as "do not
 * block". Refusing a valid video because our parser did not recognise its
 * container would be worse than the late rejection this replaces.
 */

/** Boxes that contain other boxes, so the walk knows where to descend. */
const CONTAINER_BOXES = new Set(['moov', 'trak', 'mdia']);

interface BoxHeader {
  type: string;
  /** Offset of the box's payload, after the header. */
  contentStart: number;
  /** Offset one past the end of the box. */
  end: number;
}

function readBoxHeader(buffer: Buffer, offset: number): BoxHeader | null {
  // 4-byte size + 4-byte type is the minimum.
  if (offset + 8 > buffer.length) return null;

  let size = buffer.readUInt32BE(offset);
  const type = buffer.toString('latin1', offset + 4, offset + 8);
  let contentStart = offset + 8;

  if (size === 1) {
    // 64-bit size follows the type.
    if (offset + 16 > buffer.length) return null;
    const large = buffer.readBigUInt64BE(offset + 8);
    // A box bigger than we can index is a box we are not going to walk.
    if (large > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    size = Number(large);
    contentStart = offset + 16;
  } else if (size === 0) {
    // "To the end of the file" — valid, and only ever the last box.
    size = buffer.length - offset;
  }

  if (size < contentStart - offset) return null;

  return { type, contentStart, end: Math.min(offset + size, buffer.length) };
}

/**
 * Duration in seconds from an `mvhd` payload, or null if it is unusable.
 *
 * `mvhd` carries a timescale (units per second) and a duration in those units.
 * A duration of 0, or the 32-bit sentinel 0xFFFFFFFF, means the container does
 * not know — fragmented MP4s do this — and is reported as unknown rather than
 * as a zero-length video.
 */
function readMvhdDuration(buffer: Buffer, start: number, end: number): number | null {
  if (start + 4 > end) return null;
  const version = buffer.readUInt8(start);

  let timescale: number;
  let duration: number;

  if (version === 1) {
    // version(1) flags(3) created(8) modified(8) timescale(4) duration(8)
    if (start + 32 > end) return null;
    timescale = buffer.readUInt32BE(start + 20);
    const raw = buffer.readBigUInt64BE(start + 24);
    if (raw > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    duration = Number(raw);
  } else if (version === 0) {
    // version(1) flags(3) created(4) modified(4) timescale(4) duration(4)
    if (start + 20 > end) return null;
    timescale = buffer.readUInt32BE(start + 12);
    duration = buffer.readUInt32BE(start + 16);
    if (duration === 0xffffffff) return null;
  } else {
    return null;
  }

  if (!timescale || !duration) return null;

  const seconds = duration / timescale;
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

/**
 * Duration of an MP4/MOV video in seconds, or null when it cannot be read.
 *
 * Null means "unknown", never "zero" — see the note at the top of this file
 * about why that distinction is load-bearing.
 */
export function readVideoDurationSeconds(buffer: Buffer): number | null {
  // Walk top-level boxes for `moov`, then its `mvhd`. `moov` sits at the front
  // in a streamable file and at the back otherwise; either way this is a walk
  // over box headers, not over the media data.
  const stack: Array<{ offset: number; end: number }> = [
    { offset: 0, end: buffer.length },
  ];

  let guard = 0;
  while (stack.length > 0) {
    const frame = stack.pop()!;
    let offset = frame.offset;

    while (offset < frame.end) {
      // A malformed file must not spin here.
      if (++guard > 10_000) return null;

      const box = readBoxHeader(buffer, offset);
      if (!box || box.end <= offset) return null;

      if (box.type === 'mvhd') {
        return readMvhdDuration(buffer, box.contentStart, box.end);
      }
      if (box.type === 'moov' || CONTAINER_BOXES.has(box.type)) {
        stack.push({ offset: box.contentStart, end: box.end });
      }

      offset = box.end;
    }
  }

  return null;
}

/** Human-friendly duration for an error message: "2:20", "45s". */
export function formatDuration(seconds: number): string {
  const whole = Math.round(seconds);
  if (whole < 60) return `${whole}s`;
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

/** What a platform checks about a video's picture: its size and its frame rate. */
export interface VideoTrackInfo {
  /** Pixels, as the track header stores them (before any rotation). */
  width: number | null;
  height: number | null;
  /** Average frames per second over the whole track. */
  fps: number | null;
  /** Seconds, from `mvhd` or else the video track; for the average bitrate. */
  durationSeconds?: number | null;
  /**
   * The track's matrix turns it a quarter turn (90° or 270°), so it displays
   * with `width` and `height` swapped. Phones store portrait video this way:
   * 1920×1080 pixels that play as 1080×1920.
   */
  quarterTurn?: boolean;
  /**
   * The sample entry's four-character code from `stsd`: `avc1`/`avc3` (H.264),
   * `hvc1`/`hev1` (HEVC), `apcn` and friends (ProRes)... Null when unread.
   */
  videoCodec?: string | null;
  /** The first audio track's code (`mp4a` is AAC, `lpcm`/`sowt` PCM); null with no audio track. */
  audioCodec?: string | null;
}

/**
 * The picture as it plays: `vertical` (taller than wide, a Short's shape),
 * `square`, `landscape`, or null when the size is unknown.
 */
export function videoOrientation(info: VideoTrackInfo | null): 'vertical' | 'square' | 'landscape' | null {
  if (!info?.width || !info.height) return null;
  const [w, h] = info.quarterTurn ? [info.height, info.width] : [info.width, info.height];
  if (Math.abs(w - h) / Math.max(w, h) < 0.02) return 'square';
  return h > w ? 'vertical' : 'landscape';
}

/** Boxes walked to reach a video track's headers and its sample table. */
const TRACK_PATH_BOXES = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);

interface TrackScan {
  width: number | null;
  height: number | null;
  quarterTurn?: boolean;
  handler: string | null;
  codec: string | null;
  timescale: number | null;
  samples: number;
  ticks: number;
}

function readTkhdSize(
  buffer: Buffer,
  start: number,
  end: number
): { width: number; height: number; quarterTurn: boolean } | null {
  if (start + 4 > end) return null;
  const version = buffer.readUInt8(start);
  // version(1) flags(3), then the times and ids (20 bytes in v0, 32 in v1),
  // reserved(8) layer(2) group(2) volume(2) reserved(2) matrix(36), then
  // width and height as 16.16 fixed point.
  const at = start + (version === 1 ? 88 : 76);
  if (at + 8 > end) return null;
  // The matrix is [a b u; c d v; x y w]. A quarter turn zeroes the diagonal
  // (a = d = 0) and puts ±1 in b and c.
  const matrix = at - 36;
  const a = buffer.readInt32BE(matrix);
  const b = buffer.readInt32BE(matrix + 4);
  const d = buffer.readInt32BE(matrix + 16);
  return {
    width: buffer.readUInt32BE(at) / 65536,
    height: buffer.readUInt32BE(at + 4) / 65536,
    quarterTurn: a === 0 && d === 0 && b !== 0,
  };
}

function readMdhdTimescale(buffer: Buffer, start: number, end: number): number | null {
  if (start + 4 > end) return null;
  const at = start + (buffer.readUInt8(start) === 1 ? 20 : 12);
  if (at + 4 > end) return null;
  return buffer.readUInt32BE(at) || null;
}

/** Total samples and total ticks from `stts` (sample count × duration per run). */
function readStts(buffer: Buffer, start: number, end: number): { samples: number; ticks: number } | null {
  if (start + 8 > end) return null;
  const entries = buffer.readUInt32BE(start + 4);
  if (start + 8 + entries * 8 > end) return null;
  let samples = 0;
  let ticks = 0;
  for (let i = 0; i < entries; i += 1) {
    const count = buffer.readUInt32BE(start + 8 + i * 8);
    const delta = buffer.readUInt32BE(start + 12 + i * 8);
    samples += count;
    ticks += count * delta;
  }
  return { samples, ticks };
}

/**
 * Size and frame rate of the first video track in an MP4/MOV `moov` (or a
 * whole file), or null when there is no video track it can read.
 *
 * Same rule as the duration: any value it is unsure of is null, and null
 * never blocks a publish. A fragmented MP4 keeps its samples outside `moov`,
 * so its `stts` is empty and its frame rate comes back null.
 */
export function readVideoTrackInfo(buffer: Buffer): VideoTrackInfo | null {
  const tracks: TrackScan[] = [];
  let guard = 0;

  const walk = (offset: number, end: number, track: TrackScan | null): boolean => {
    while (offset < end) {
      if (++guard > 20_000) return false;
      const box = readBoxHeader(buffer, offset);
      if (!box || box.end <= offset) return false;
      if (box.type === 'trak') {
        const scan: TrackScan = { width: null, height: null, handler: null, codec: null, timescale: null, samples: 0, ticks: 0 };
        tracks.push(scan);
        if (!walk(box.contentStart, box.end, scan)) return false;
      } else if (TRACK_PATH_BOXES.has(box.type)) {
        if (!walk(box.contentStart, box.end, track)) return false;
      } else if (track && box.type === 'tkhd') {
        const size = readTkhdSize(buffer, box.contentStart, box.end);
        if (size) Object.assign(track, size);
      } else if (track && box.type === 'mdhd') {
        track.timescale = readMdhdTimescale(buffer, box.contentStart, box.end);
      } else if (track && box.type === 'hdlr' && box.contentStart + 12 <= box.end) {
        track.handler = buffer.toString('latin1', box.contentStart + 8, box.contentStart + 12);
      } else if (track && box.type === 'stsd' && box.contentStart + 16 <= box.end) {
        // version/flags(4) entry_count(4), then the first entry: size(4) format(4).
        const code = buffer.toString('latin1', box.contentStart + 12, box.contentStart + 16);
        track.codec = /^[\x20-\x7e]{4}$/.test(code) ? code : null;
      } else if (track && box.type === 'stts') {
        const stts = readStts(buffer, box.contentStart, box.end);
        if (stts) {
          track.samples = stts.samples;
          track.ticks = stts.ticks;
        }
      }
      offset = box.end;
    }
    return true;
  };

  walk(0, buffer.length, null);
  const video = tracks.find((t) => t.handler === 'vide');
  if (!video) return null;

  const positive = (n: number | null) => (n !== null && Number.isFinite(n) && n > 0 ? n : null);
  const fps =
    video.timescale && video.samples > 1 && video.ticks > 0 ? (video.samples * video.timescale) / video.ticks : null;
  const trackSeconds = video.timescale && video.ticks > 0 ? video.ticks / video.timescale : null;
  return {
    width: positive(video.width),
    height: positive(video.height),
    fps: positive(fps),
    durationSeconds: readVideoDurationSeconds(buffer) ?? positive(trackSeconds),
    quarterTurn: video.quarterTurn ?? false,
    videoCodec: video.codec,
    audioCodec: tracks.find((t) => t.handler === 'soun')?.codec ?? null,
  };
}
