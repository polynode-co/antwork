/**
 * Splitting long text into an X thread.
 *
 * Shared by the character counter (which offers a thread once a draft runs
 * past X's limit) and the thread maker (which exists to do exactly that), so
 * the two can never disagree about where a post ends. Pure and server-safe:
 * no `'use client'`, no DOM.
 *
 * Every count goes through `weightedLength`, the publisher's own rule, so a
 * part that fits here fits when Antwork publishes it: links cost 23 and most
 * non-Latin characters cost 2.
 */
import { weightedLength } from '@/lib/platforms/common/weighted-count';
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations';

export const X_LIMIT = PLATFORM_TEXT_LIMITS.x;

/**
 * Room left in every part for the " 12/34" counter. A fixed allowance rather
 * than the exact width so that adding a part, which can widen every counter,
 * never pushes an earlier part over the limit.
 */
export const COUNTER_RESERVE = 8;

export interface SplitOptions {
  /** Defaults to X's limit. */
  limit?: number;
  /** Reserve room for, and append, a " 1/5" counter on each part. Default true. */
  numbered?: boolean;
  /**
   * A blank line in the draft always starts a new part, and single line breaks
   * survive inside a part. Off by default, which is the counter's behaviour:
   * every run of whitespace becomes one space.
   */
  paragraphs?: boolean;
}

export const xLength = (text: string) => weightedLength('x', text);

/** Cut one token that is longer than a whole part, by code point. */
function hardSplit(token: string, budget: number): string[] {
  const out: string[] = [];
  let current = '';
  for (const ch of token) {
    if (current && xLength(current + ch) > budget) {
      out.push(current);
      current = ch;
    } else {
      current += ch;
    }
  }
  if (current) out.push(current);
  return out;
}

/** Greedy word packing: a part ends at the last whole word that fits. */
function pack(chunk: string, budget: number, keepLineBreaks: boolean): string[] {
  // Odd indexes are the whitespace between words, kept so a line break inside
  // a paragraph can survive when the two words land in the same part.
  const pieces = chunk.split(/(\s+)/);
  const parts: string[] = [];
  let current = '';
  for (let i = 0; i < pieces.length; i += 2) {
    const word = pieces[i];
    if (!word) continue;
    const gap = keepLineBreaks && /\n/.test(pieces[i - 1] ?? '') ? '\n' : ' ';
    const candidate = current ? `${current}${gap}${word}` : word;
    if (xLength(candidate) <= budget) {
      current = candidate;
      continue;
    }
    if (current) parts.push(current);
    if (xLength(word) <= budget) {
      current = word;
    } else {
      const cut = hardSplit(word, budget);
      parts.push(...cut.slice(0, -1));
      current = cut[cut.length - 1];
    }
  }
  if (current) parts.push(current);
  return parts;
}

/** The thread's parts, in order. Empty for blank input. */
export function splitThread(text: string, options: SplitOptions = {}): string[] {
  const { limit = X_LIMIT, numbered = true, paragraphs = false } = options;
  const budget = numbered ? limit - COUNTER_RESERVE : limit;
  const chunks = paragraphs ? text.split(/\n[ \t]*\n/) : [text];
  const parts = chunks.flatMap((chunk) => pack(chunk.trim(), budget, paragraphs));
  return numbered ? parts.map((part, i) => `${part} ${i + 1}/${parts.length}`) : parts;
}
