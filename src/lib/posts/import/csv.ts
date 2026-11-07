/**
 * A small RFC 4180 CSV reader for queue import, with no dependency.
 *
 * What the files people export from other schedulers actually contain:
 * - a UTF-8 BOM (Excel's "CSV UTF-8");
 * - CRLF or LF line ends, and newlines inside quoted captions;
 * - `""` for a quote inside a quoted field;
 * - `;` instead of `,` (Excel in most of Europe), or a tab (a paste from Sheets).
 *
 * The delimiter is the one of `,` `;` `\t` that occurs most often, outside
 * quotes, on the first line. Blank lines are dropped: Buffer documents that an
 * empty row stops its own importer, and a trailing newline is not a post.
 */

const DELIMITERS = [',', ';', '\t'] as const

export function sniffDelimiter(text: string): string {
  let inQuotes = false
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') inQuotes = !inQuotes
    else if (!inQuotes && (ch === '\n' || ch === '\r')) break
    else if (!inQuotes && ch in counts) counts[ch]++
  }
  let best: string = ','
  for (const d of DELIMITERS) if (counts[d] > counts[best]) best = d
  return best
}

/** Rows of cells, trimmed of the BOM. Cells keep their inner whitespace; callers trim. */
export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input
  const delimiter = sniffDelimiter(text)
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false

  const endRow = () => {
    row.push(cell)
    cell = ''
    if (row.some((c) => c.trim() !== '')) rows.push(row)
    row = []
  }

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        cell += ch
      }
      continue
    }
    if (ch === '"' && cell.trim() === '') {
      // A quote opens a field only at its start; a stray one mid-field is text.
      cell = ''
      inQuotes = true
    } else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++
      endRow()
    } else if (ch === '\n') {
      endRow()
    } else {
      cell += ch
    }
  }
  if (cell !== '' || row.length > 0) endRow()
  return rows
}
