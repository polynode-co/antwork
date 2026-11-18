'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import {
  ArrowDown,
  ArrowUp,
  Battery,
  Clapperboard,
  Download,
  GripVertical,
  Grid3x3,
  ImagePlus,
  Menu,
  Scissors,
  SquareUser,
  X,
} from 'lucide-react';
import { trackToolUsage, trackToolView } from '@/lib/tool-analytics';
import { ResultCta } from '@/components/tools/result-cta';
import { cn } from '@/lib/utils';
import {
  ASPECTS,
  DEFAULT_ASPECT,
  moveItem,
  planSplit,
  postNumber,
  postingOrder,
  removeAt,
  tileFileName,
  type Aspect,
} from './grid';

type View = 'phone' | 'grid';
type SplitRows = 1 | 3;

interface Item {
  id: string;
  url: string;
  name: string;
}

interface Tile {
  url: string;
  blob: Blob;
  name: string;
  post: number;
}

/** Empty tiles drawn before anything is added, so the grid's shape shows. */
const PLACEHOLDER_TILES = 9;

const ASPECT_CLASS: Record<Aspect, string> = {
  '3:4': 'aspect-[3/4]',
  '4:5': 'aspect-[4/5]',
  '1:1': 'aspect-square',
};

/** Hold time before a touch on a tile picks it up, so a swipe still scrolls. */
const TOUCH_HOLD_MS = 250;

let nextId = 0;
const newId = () => `p${++nextId}`;

const isImage = (f: File) => f.type.startsWith('image/');

/**
 * Pointer-driven reorder for mouse, pen and touch.
 *
 * HTML drag and drop never fires on touch screens, so this follows the pointer
 * itself and reads the drop target with `elementFromPoint`. Mouse drags start
 * after a few pixels of movement. Touch on a tile waits for a short hold, so a
 * swipe across the grid still scrolls the page; a grip handle (`immediate`)
 * starts at once, and has `touch-action: none` so the browser never pans.
 */
function useReorder(group: string, onDrop: (from: number, to: number) => void) {
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const state = useRef<{
    from: number;
    x: number;
    y: number;
    touch: boolean;
    active: boolean;
    timer?: ReturnType<typeof setTimeout>;
  } | null>(null);

  const stop = useCallback(() => {
    if (state.current?.timer) clearTimeout(state.current.timer);
    state.current = null;
    setDrag(null);
  }, []);

  const overIndex = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest(`[data-reorder="${group}"]`);
    const i = el?.getAttribute('data-index');
    return i == null ? null : Number(i);
  };

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const s = state.current;
      if (!s) return;
      const dist = Math.hypot(e.clientX - s.x, e.clientY - s.y);
      if (!s.active) {
        if (s.touch) {
          if (dist > 8) stop();
          return;
        }
        if (dist < 4) return;
        s.active = true;
      }
      const over = overIndex(e.clientX, e.clientY);
      setDrag({ from: s.from, over: over ?? s.from });
    };
    const up = (e: PointerEvent) => {
      const s = state.current;
      if (s?.active) {
        const over = overIndex(e.clientX, e.clientY);
        if (over != null && over !== s.from) onDrop(s.from, over);
      }
      stop();
    };
    // Once a touch drag is live the page must not scroll under the finger.
    const touchMove = (e: TouchEvent) => {
      if (state.current?.active) e.preventDefault();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('touchmove', touchMove, { passive: false });
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('touchmove', touchMove);
    };
  });

  const start = (index: number, immediate = false) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const touch = e.pointerType === 'touch';
    const s = { from: index, x: e.clientX, y: e.clientY, touch, active: immediate } as NonNullable<typeof state.current>;
    if (touch && !immediate) {
      s.timer = setTimeout(() => {
        if (state.current === s) {
          s.active = true;
          setDrag({ from: index, over: index });
        }
      }, TOUCH_HOLD_MS);
    }
    state.current = s;
    if (immediate) setDrag({ from: index, over: index });
  };

  return { drag, start };
}

/**
 * Plan a profile grid: add posts, order them, preview them, split an image.
 *
 * Everything stays in the tab. Images become object URLs, the splitter draws on
 * a canvas, and nothing is written to storage or sent over the network; the
 * list lives in React state and is gone when the tab closes. That is the claim
 * the page makes, so do not add an upload, a cache or a "save my grid" here.
 */
export default function InstagramGridPlanner() {
  const t = useTranslations('tools.instagramGridPlanner.component');
  const [items, setItems] = useState<Item[]>([]);
  const [aspect, setAspect] = useState<Aspect>(DEFAULT_ASPECT);
  const [view, setView] = useState<View>('phone');
  const [dragOver, setDragOver] = useState(false);
  const [announce, setAnnounce] = useState('');
  const [splitRows, setSplitRows] = useState<SplitRows>(3);
  const [splitSource, setSplitSource] = useState<{ url: string; name: string } | null>(null);
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [splitting, setSplitting] = useState(false);
  const splitInput = useRef<HTMLInputElement>(null);
  const splitFile = useRef<File | null>(null);
  // The grid items the current split put there, so a re-cut replaces them.
  const splitItems = useRef<Item[]>([]);
  // Every URL this component minted, revoked on unmount.
  const minted = useRef(new Set<string>());

  useEffect(() => {
    trackToolView('instagram-grid-planner');
    const urls = minted.current;
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const mint = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    minted.current.add(url);
    return url;
  };
  const revoke = (url: string) => {
    URL.revokeObjectURL(url);
    minted.current.delete(url);
  };

  const addBlobs = useCallback((entries: { blob: Blob; name: string }[], source: string) => {
    if (!entries.length) return;
    const added = entries.map(({ blob, name }) => ({ id: newId(), url: mint(blob), name }));
    setItems((prev) => [...prev, ...added]);
    setAnnounce(t('announce.added', { count: added.length }));
    trackToolUsage('instagram-grid-planner', { action: 'add_images', source, count: added.length });
  }, [t]);

  const addFiles = useCallback(
    (files: FileList | File[] | null, source: string) => {
      const images = Array.from(files ?? []).filter(isImage);
      addBlobs(images.map((f) => ({ blob: f, name: f.name || 'image' })), source);
    },
    [addBlobs],
  );

  // Paste anywhere on the page adds the pasted images.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []).filter(isImage);
      if (!files.length) return;
      e.preventDefault();
      addFiles(files, 'paste');
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addFiles]);

  const move = (from: number, to: number, via: string) => {
    if (to < 0 || to >= items.length || from === to) return;
    setItems((prev) => moveItem(prev, from, to));
    setAnnounce(t('announce.moved', { name: items[from].name, position: to + 1 }));
    trackToolUsage('instagram-grid-planner', { action: 'reorder', via });
  };

  const remove = (index: number) => {
    const item = items[index];
    revoke(item.url);
    setItems((prev) => removeAt(prev, index));
    setAnnounce(t('announce.removed', { name: item.name }));
    trackToolUsage('instagram-grid-planner', { action: 'remove' });
  };

  const clear = () => {
    items.forEach((i) => revoke(i.url));
    setItems([]);
    setAnnounce(t('announce.cleared'));
  };

  const gridDrag = useReorder('grid', (from, to) => move(from, to, 'drag_grid'));
  const listDrag = useReorder('list', (from, to) => move(from, to, 'drag_list'));

  // ------------------------------------------------------------- splitting

  const clearTiles = () => {
    tiles.forEach((tile) => revoke(tile.url));
    setTiles([]);
  };

  const split = async (file: File, rows: SplitRows, shape: Aspect) => {
    setSplitting(true);
    clearTiles();
    try {
      const bitmap = await createImageBitmap(file);
      const plan = planSplit(bitmap.width, bitmap.height, rows, shape);
      const canvas = document.createElement('canvas');
      canvas.width = plan.outWidth;
      canvas.height = plan.outHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas 2d unavailable');
      const out: Tile[] = [];
      for (const tile of plan.tiles) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, tile.sx, tile.sy, tile.sw, tile.sh, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('toBlob returned null');
        out.push({ url: mint(blob), blob, name: tileFileName(file.name || 'image', tile.post), post: tile.post });
      }
      bitmap.close();
      setTiles(out);
      placeTiles(out);
      trackToolUsage('instagram-grid-planner', { action: 'split', tiles: out.length, aspect: shape });
    } catch {
      // error-reporting: log-only — a file the browser cannot decode (HEIC on
      // Chrome, a corrupt image) is the reader's input, not our bug.
      setAnnounce(t('split.failed'));
    } finally {
      setSplitting(false);
    }
  };

  // The tiles go straight onto the grid, replacing the previous cut's tiles: a
  // reader who split an image expects to see it in the preview (a separate "add
  // to grid" step is easy to miss).
  const placeTiles = (out: Tile[]) => {
    const previous = new Set(splitItems.current.map((i) => i.id));
    splitItems.current.forEach((i) => revoke(i.url));
    const added = out.map((tile) => ({ id: newId(), url: mint(tile.blob), name: tile.name }));
    splitItems.current = added;
    setItems((prev) => [...prev.filter((i) => !previous.has(i.id)), ...added]);
    setAnnounce(t('announce.added', { count: added.length }));
  };

  const chooseSplit = (files: FileList | null) => {
    const file = Array.from(files ?? []).find(isImage);
    if (!file) return;
    if (splitSource) revoke(splitSource.url);
    setSplitSource({ url: mint(file), name: file.name });
    splitFile.current = file;
    void split(file, splitRows, aspect);
  };

  // Re-cut when the reader changes the tile count or the grid shape.
  const resplit = (rows: SplitRows, shape: Aspect) => {
    if (splitFile.current) void split(splitFile.current, rows, shape);
  };

  const downloadTiles = async () => {
    trackToolUsage('instagram-grid-planner', { action: 'download_tiles', tiles: tiles.length });
    // In posting order, one at a time: browsers drop a burst of downloads.
    for (const tile of [...tiles].sort((a, b) => a.post - b.post)) {
      const a = document.createElement('a');
      a.href = tile.url;
      a.download = tile.name;
      a.click();
      await new Promise((r) => setTimeout(r, 250));
    }
  };

  // ------------------------------------------------------------- render

  const count = items.length;
  const queue = postingOrder(items);
  const promptHead = t('resultCta.prompt', { count });
  const copyText = `${promptHead}\n${queue.map((item, i) => `${i + 1}. ${item.name}`).join('\n')}`;

  const segButton = (active: boolean) =>
    cn(
      'px-2.5 py-1 rounded-[3px] text-[12px] font-semibold transition-colors',
      active ? 'bg-[#1A1A1A] text-white' : 'text-[#555555] hover:text-[#1A1A1A]',
    );
  const iconButton =
    'inline-flex items-center justify-center w-8 h-8 sm:w-7 sm:h-7 rounded-[3px] border border-[#D8D3C9] bg-[#FDFCF9] text-[#1A1A1A] hover:border-[#FF6D1F] hover:text-[#FF6D1F] disabled:opacity-40 disabled:hover:border-[#D8D3C9] disabled:hover:text-[#1A1A1A] transition-colors';

  const renderTile = (item: Item | null, index: number, numbered: boolean) => {
    const dragging = gridDrag.drag;
    const isSource = dragging?.from === index;
    const isTarget = dragging && dragging.over === index && !isSource;
    return (
      <div
        key={item?.id ?? `empty-${index}`}
        data-reorder={item ? 'grid' : undefined}
        data-index={item ? index : undefined}
        onPointerDown={item ? gridDrag.start(index) : undefined}
        onContextMenu={item ? (e) => e.preventDefault() : undefined}
        className={cn(
          'relative overflow-hidden select-none',
          ASPECT_CLASS[aspect],
          item ? 'bg-[#EFEFEF] cursor-grab active:cursor-grabbing' : 'bg-[#F2EFEA]',
          isSource && 'opacity-40',
          isTarget && 'outline outline-2 -outline-offset-2 outline-[#FF6D1F]',
        )}
      >
        {item ? (
          /* eslint-disable-next-line @next/next/no-img-element -- object URL from the reader's own file */
          <img src={item.url} alt={item.name} draggable={false} className="absolute inset-0 w-full h-full object-cover pointer-events-none" />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center font-mono text-[10px] text-[#C9C2B6]" aria-hidden>
            {String(index + 1).padStart(2, '0')}
          </span>
        )}
        {item && numbered && (
          <span className="absolute top-1.5 left-1.5 min-w-5 h-5 px-1 rounded-[3px] bg-[#1A1A1A]/80 text-white font-mono text-[10px] font-semibold flex items-center justify-center">
            {index + 1}
          </span>
        )}
      </div>
    );
  };

  const gridCells = (numbered: boolean) => {
    const cells: (Item | null)[] = count ? items : Array.from({ length: PLACEHOLDER_TILES }, () => null);
    return (
      <div className="grid grid-cols-3 gap-[2px]" aria-label={t('preview.gridLabel')}>
        {cells.map((item, i) => renderTile(item, i, numbered))}
      </div>
    );
  };

  return (
    <section className="px-4 pb-14">
      <div className="container mx-auto">
        <p className="sr-only" aria-live="polite">{announce}</p>
        {/* One grid, so the phone layout can put the preview between the drop
            zone and the list while desktop keeps all controls on the left. */}
        <div className="bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] overflow-hidden flex flex-col lg:grid lg:grid-cols-[42%_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
          {/* ------------------------------------------------- add images */}
          <div className="lg:col-start-1 lg:row-start-1 flex flex-col lg:border-r-[1.5px] border-[#1A1A1A]">
            <div className="flex items-center justify-between gap-3 px-4 py-3 bg-[#FAF7F1] border-b border-[#D8D3C9]">
              <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#1A1A1A] uppercase">
                {t('list.title', { count })}
              </span>
              {count > 0 && (
                <button type="button" onClick={clear} className="text-[12px] text-[#8C857D] hover:text-[#1A1A1A] transition-colors">
                  {t('list.clear')}
                </button>
              )}
            </div>

            <div className="px-4 pt-[18px] pb-5 lg:pb-0">
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  addFiles(e.dataTransfer.files, 'drop');
                }}
                className={cn(
                  'flex flex-col items-center gap-2 text-center px-4 py-[22px] rounded border-[1.5px] border-dashed cursor-pointer transition-colors',
                  dragOver ? 'border-[#FF6D1F] bg-[#FFF1E8]' : 'border-[#FF6D1F] bg-[#FFF9F4] hover:bg-[#FFF1E8]',
                )}
              >
                <ImagePlus className="w-[22px] h-[22px] text-[#FF6D1F]" aria-hidden />
                <span className="text-[14px] font-semibold text-[#1A1A1A]">
                  <span className="hidden sm:inline">{t('drop.title')}</span>
                  <span className="sm:hidden">{t('drop.titleTouch')}</span>
                </span>
                <span className="text-[12px] leading-[18px] text-[#555555]">{t('drop.note')}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    addFiles(e.target.files, 'picker');
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>

          {/* ------------------------------------------------------ preview */}
          <div className="lg:col-start-2 lg:row-start-1 lg:row-span-2 min-w-0 bg-[#F4F2EE] border-y-[1.5px] lg:border-y-0 border-[#1A1A1A] px-4 sm:px-[22px] pt-[18px] pb-[22px] flex flex-col items-center gap-4">
            <div className="w-full flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2">
                <Image src="/instagram-logo.png" alt="" width={16} height={16} className="w-4 h-4" unoptimized />
                <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
                  {t('preview.label')}
                </span>
              </span>
              <span className="flex items-center gap-2">
                <span className="inline-flex p-0.5 gap-0.5 bg-[#FDFCF9] border border-[#D8D3C9] rounded" role="group" aria-label={t('preview.aspectLabel')}>
                  {ASPECTS.map((a) => (
                    <button
                      key={a}
                      type="button"
                      aria-pressed={aspect === a}
                      onClick={() => {
                        setAspect(a);
                        resplit(splitRows, a);
                        trackToolUsage('instagram-grid-planner', { action: 'aspect', aspect: a });
                      }}
                      className={segButton(aspect === a)}
                    >
                      {a}
                    </button>
                  ))}
                </span>
                <span className="inline-flex p-0.5 gap-0.5 bg-[#FDFCF9] border border-[#D8D3C9] rounded" role="group" aria-label={t('preview.viewLabel')}>
                  {(['phone', 'grid'] as View[]).map((v) => (
                    <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={segButton(view === v)}>
                      {t(`preview.${v}`)}
                    </button>
                  ))}
                </span>
              </span>
            </div>

            {view === 'phone' ? (
              <div className="w-full max-w-[372px] sm:bg-[#1A1A1A] sm:p-2.5 sm:rounded-[40px]">
                <div className="bg-white overflow-hidden rounded-md sm:rounded-[31px] border border-[#D8D3C9] sm:border-0 pt-3.5 flex flex-col gap-2.5">
                  <div className="hidden sm:flex items-center justify-between px-[22px] text-black" aria-hidden>
                    <span className="text-[13px] font-semibold">9:41</span>
                    <Battery className="w-[18px] h-[18px]" />
                  </div>
                  <div className="flex items-center justify-between px-4 text-black">
                    <span className="text-[17px] font-bold">{t('preview.handle')}</span>
                    <Menu className="w-5 h-5" aria-hidden />
                  </div>
                  <div className="flex items-center gap-[18px] px-4">
                    <span className="w-[76px] h-[76px] rounded-full bg-[#E9E5DE] border border-[#DBDBDB] shrink-0" aria-hidden />
                    <span className="flex flex-col gap-1 min-w-0">
                      <span className="text-[14px] font-semibold text-black">{t('preview.displayName')}</span>
                      <span className="text-[13px] text-black">{t('preview.posts', { count })}</span>
                      <span className="text-[13px] text-[#737373]">{t('preview.bio')}</span>
                    </span>
                  </div>
                  <div className="flex border-t border-[#DBDBDB]" aria-hidden>
                    {[Grid3x3, Clapperboard, SquareUser].map((Icon, i) => (
                      <span key={i} className={cn('flex-1 flex justify-center py-2.5 border-b-[1.5px]', i === 0 ? 'border-black text-black' : 'border-transparent text-[#A8A8A8]')}>
                        <Icon className="w-5 h-5" />
                      </span>
                    ))}
                  </div>
                  {gridCells(false)}
                </div>
              </div>
            ) : (
              <div className="w-full max-w-[560px] bg-white border border-[#D8D3C9] rounded-md overflow-hidden">
                {gridCells(true)}
              </div>
            )}

            <p className="w-full text-[12px] leading-[18px] text-[#555555]">
              {count ? t('preview.noteFilled') : t('preview.noteEmpty')}
            </p>
            <p className="w-full text-[11px] leading-[17px] text-[#8C857D]">
              {t.rich('preview.source', {
                kapwing: (chunks) => (
                  <a href="https://www.kapwing.com/resources/instagrams-new-grid-layout-size-and-dimensions-2025/" target="_blank" rel="noopener noreferrer" className="underline hover:text-[#1A1A1A]">
                    {chunks}
                  </a>
                ),
                buffer: (chunks) => (
                  <a href="https://buffer.com/resources/instagram-grid/" target="_blank" rel="noopener noreferrer" className="underline hover:text-[#1A1A1A]">
                    {chunks}
                  </a>
                ),
              })}
            </p>
          </div>
          {/* ------------------------------------------- order and split */}
          <div className="lg:col-start-1 lg:row-start-2 lg:border-r-[1.5px] border-[#1A1A1A]">
            <div className="flex flex-col gap-[18px] px-4 pt-[18px] pb-5">
              {count > 0 && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
                      {t('list.orderLabel')}
                    </span>
                    <span className="text-[12px] text-[#8C857D]">{t('list.hint')}</span>
                  </div>
                  <ol className="flex flex-col gap-1.5">
                    {items.map((item, i) => {
                      const d = listDrag.drag;
                      return (
                        <li
                          key={item.id}
                          data-reorder="list"
                          data-index={i}
                          className={cn(
                            'flex items-center gap-2.5 px-2 py-1.5 rounded border bg-[#FDFCF9] transition-colors',
                            d?.from === i ? 'opacity-50 border-[#D8D3C9]' : d && d.over === i ? 'border-[#FF6D1F]' : 'border-[#D8D3C9]',
                          )}
                        >
                          <span
                            onPointerDown={listDrag.start(i, true)}
                            className="touch-none cursor-grab active:cursor-grabbing text-[#8C857D] p-1 -m-1"
                            aria-hidden
                          >
                            <GripVertical className="w-3.5 h-3.5" />
                          </span>
                          <span className="font-mono text-[10px] font-semibold text-[#FF6D1F] w-5 shrink-0">
                            {String(i + 1).padStart(2, '0')}
                          </span>
                          {/* eslint-disable-next-line @next/next/no-img-element -- object URL from the reader's own file */}
                          <img src={item.url} alt="" className={cn('w-[30px] rounded-[2px] object-cover shrink-0 bg-[#F2EFEA]', ASPECT_CLASS[aspect])} />
                          <span className="flex-1 min-w-0 flex flex-col">
                            <span className="text-[13px] text-[#1A1A1A] truncate">{item.name}</span>
                            <span className="text-[11px] text-[#8C857D]">
                              {i === 0 ? t('list.newest') : t('list.postNumber', { n: postNumber(i, count), total: count })}
                            </span>
                          </span>
                          <button type="button" className={iconButton} disabled={i === 0} onClick={() => move(i, i - 1, 'button')} aria-label={t('list.moveUp', { name: item.name })}>
                            <ArrowUp className="w-3.5 h-3.5" aria-hidden />
                          </button>
                          <button type="button" className={iconButton} disabled={i === count - 1} onClick={() => move(i, i + 1, 'button')} aria-label={t('list.moveDown', { name: item.name })}>
                            <ArrowDown className="w-3.5 h-3.5" aria-hidden />
                          </button>
                          <button type="button" className={iconButton} onClick={() => remove(i)} aria-label={t('list.remove', { name: item.name })}>
                            <X className="w-3.5 h-3.5" aria-hidden />
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}

              {/* ----------------------------------------------- split helper */}
              <div className="flex flex-col gap-3 p-4 bg-[#FAF7F1] border border-[#D8D3C9] rounded">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#1A1A1A] uppercase">
                    {t('split.title')}
                  </span>
                  <span className="inline-flex p-0.5 gap-0.5 bg-[#FDFCF9] border border-[#D8D3C9] rounded" role="group" aria-label={t('split.countLabel')}>
                    {([1, 3] as SplitRows[]).map((rows) => (
                      <button
                        key={rows}
                        type="button"
                        aria-pressed={splitRows === rows}
                        onClick={() => {
                          setSplitRows(rows);
                          resplit(rows, aspect);
                        }}
                        className={cn(segButton(splitRows === rows), 'flex-1 sm:flex-none')}
                      >
                        {t(rows === 1 ? 'split.row' : 'split.grid')}
                      </button>
                    ))}
                  </span>
                </div>
                <p className="text-[12px] leading-[18px] text-[#555555]">{t('split.note', { aspect })}</p>

                {tiles.length > 0 && splitSource && (
                  <div className="grid grid-cols-3 gap-[2px] max-w-[260px]" aria-label={t('split.previewLabel')}>
                    {[...tiles].sort((a, b) => b.post - a.post).map((tile) => (
                      <a
                        key={tile.url}
                        href={tile.url}
                        download={tile.name}
                        className={cn('relative block overflow-hidden bg-[#F2EFEA]', ASPECT_CLASS[aspect])}
                        title={tile.name}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- object URL drawn on a local canvas */}
                        <img src={tile.url} alt={t('split.tileAlt', { n: tile.post })} className="absolute inset-0 w-full h-full object-cover" />
                        <span className="absolute top-1 left-1 min-w-4 h-4 px-1 rounded-[2px] bg-[#1A1A1A]/80 text-white font-mono text-[9px] font-semibold flex items-center justify-center">
                          {tile.post}
                        </span>
                      </a>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => splitInput.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded border-[1.5px] border-[#1A1A1A] bg-[#FDFCF9] text-[13px] font-semibold text-[#1A1A1A] hover:bg-[#FFF9F4] transition-colors"
                  >
                    <Scissors className="w-3.5 h-3.5" aria-hidden />
                    {splitSource ? t('split.chooseAnother') : t('split.choose')}
                  </button>
                  <input ref={splitInput} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => {
                    chooseSplit(e.target.files);
                    e.target.value = '';
                  }} />
                  {tiles.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={downloadTiles}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded border-[1.5px] border-[#1A1A1A] bg-[#FF6D1F] text-white shadow-[0px_2px_0px_0px_#1A1A1A] text-[13px] font-semibold hover:brightness-105 transition"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden />
                        {t('split.download', { count: tiles.length })}
                      </button>
                    </>
                  )}
                </div>
                {splitting && <p className="text-[12px] text-[#8C857D]">{t('split.working')}</p>}
              </div>
            </div>
          </div>

        </div>

        {count > 0 && (
          <ResultCta
            tool="instagram-grid-planner"
            className="mt-4"
            title={t('resultCta.title')}
            prompt={promptHead}
            copyText={copyText}
            buttonLabel={t('resultCta.button')}
          />
        )}
      </div>
    </section>
  );
}
