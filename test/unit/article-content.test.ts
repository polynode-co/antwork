import {
  countTableRows,
  hasNotStatedCell,
  shortTitleOf,
  slugifyHeading,
  splitSection,
  splitTakeaway,
  vendorBlockNames,
} from '@/lib/article-content';
import { rehypeCompareTables } from '@/lib/rehype-compare-tables';

const body = [
  'Intro.',
  '',
  '## Pick by job',
  '- a',
  '',
  '## The 8 servers compared',
  '',
  '| Server | Price |',
  '| :--- | :--- |',
  '| [Antwork](/docs/mcp) | Free |',
  '| [Buffer](https://buffer.com) | Not stated |',
  '',
  'Note.',
  '',
  '## Server by server',
  '<Vendor name="Buffer" docs="https://buffer.com">',
].join('\n');

describe('article-content helpers', () => {
  it('lifts one section and keeps the rest in order', () => {
    const split = splitSection(body, 'The 8 servers compared')!;
    expect(split.before).toContain('## Pick by job');
    expect(split.section).not.toContain('## The 8 servers compared');
    expect(split.section).toContain('| Server | Price |');
    expect(split.after.startsWith('## Server by server')).toBe(true);
    expect(splitSection(body, 'Missing')).toBeNull();
  });

  it('counts rows and finds exact Not stated cells only', () => {
    const { section } = splitSection(body, 'The 8 servers compared')!;
    expect(countTableRows(section)).toBe(2);
    expect(hasNotStatedCell(section)).toBe(true);
    expect(hasNotStatedCell('| a | Not stated. Plans from $19 |')).toBe(false);
  });

  it('slugs headings the way rehype-slug does', () => {
    expect(slugifyHeading('The 8 servers compared')).toBe('the-8-servers-compared');
    expect(slugifyHeading('Cómo conectar: uno, dos')).toBe('cómo-conectar-uno-dos');
  });

  it('short titles, takeaways and vendor names', () => {
    expect(shortTitleOf({ title: 'Buffer MCP vs Antwork (2026): Posting' })).toBe('Buffer MCP vs Antwork');
    expect(shortTitleOf({ title: 'x', shortTitle: 'Short' })).toBe('Short');
    expect(splitTakeaway('Free tiers are real. Buffer and Metricool work free.')).toEqual({
      head: 'Free tiers are real.',
      body: 'Buffer and Metricool work free.',
    });
    expect(splitTakeaway('One long sentence without a break')).toEqual({ body: 'One long sentence without a break' });
    expect([...vendorBlockNames(body)]).toEqual(['Buffer']);
  });
});

describe('rehypeCompareTables', () => {
  const text = (value: string) => ({ type: 'text', value });
  const cell = (tagName: string, children: unknown[]) => ({ type: 'element', tagName, properties: {}, children });
  const tree = {
    type: 'root',
    children: [
      cell('table', [
        cell('thead', [cell('tr', [cell('th', [text('Server')]), cell('th', [text('Price')])])]),
        cell('tbody', [
          cell('tr', [cell('td', [cell('a', [text('Antwork')])]), cell('td', [text('Free')])]),
          cell('tr', [cell('td', [cell('a', [text('Buffer')])]), cell('td', [text('Not stated')])]),
        ]),
      ]),
    ],
  };

  it('labels cells, marks our row and chips Not stated', () => {
    rehypeCompareTables({ ours: 'Ours', source: 'Source', docs: 'Docs' })()(tree as never);
    const html = JSON.stringify(tree);
    expect(html).toContain('"cmp-table"');
    expect(html).toContain('"dataLabel":"Price"');
    expect(html).toContain('"cmp-ours"');
    expect(html).toContain('"value":"Ours"');
    expect(html).toContain('"cmp-na"');
    expect(html).toContain('"value":"Source ↗"');
  });
});

describe('rehypeCompareTables, the Open source column', () => {
  const text = (value: string) => ({ type: 'text', value });
  const cell = (tagName: string, children: unknown[]) => ({ type: 'element', tagName, properties: {}, children });
  const table = (head: string, yes: string) => ({
    type: 'root',
    children: [
      cell('table', [
        cell('thead', [cell('tr', [cell('th', [text('Tool')]), cell('th', [text(head)])])]),
        cell('tbody', [
          cell('tr', [cell('td', [text('Antwork')]), cell('td', [text(yes)])]),
          cell('tr', [cell('td', [text('Buffer')]), cell('td', [text('No')])]),
        ]),
      ]),
    ],
  });

  // "Sí" ends in a non-ASCII letter, which a `\b` after it would not match.
  it.each([
    ['Open source', 'Yes, AGPL-3.0'],
    ['Código abierto', 'Sí, AGPL-3.0'],
  ])('checks the yes and mutes the no (%s)', (head, yes) => {
    const tree = table(head, yes);
    rehypeCompareTables({ ours: 'Ours', source: 'Source', docs: 'Docs' })()(tree as never);
    const html = JSON.stringify(tree);
    expect(html).toContain('"cmp-val cmp-yes"');
    expect(html).toContain('"cmp-val cmp-no"');
  });
});
