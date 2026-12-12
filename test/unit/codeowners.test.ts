import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

/**
 * .github/CODEOWNERS names the maintainer as owner of the sensitive paths. A
 * pattern that matches nothing (a file moved or renamed) silently drops that
 * area out of required review, so every pattern must match a tracked file.
 */

const lines = fs
  .readFileSync(path.join(process.cwd(), '.github/CODEOWNERS'), 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'));

const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);

// The subset of gitignore syntax CODEOWNERS uses here: rooted paths, `*`
// within one segment, and a trailing `/` for a directory.
function toRegExp(pattern: string): RegExp {
  const body = pattern
    .replace(/^\//, '')
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/]*');
  return new RegExp(pattern.endsWith('/') ? `^${body}` : `^${body}$`);
}

describe('CODEOWNERS', () => {
  it('has entries', () => {
    expect(lines.length).toBeGreaterThan(0);
  });

  it('roots every pattern and gives it an owner', () => {
    const bad = lines.filter((line) => !/^\/\S+\s+@\S+/.test(line));
    expect(bad).toEqual([]);
  });

  it('matches at least one tracked file with every pattern', () => {
    const unmatched = lines
      .map((line) => line.split(/\s+/)[0])
      .filter((pattern) => !files.some((file) => toRegExp(pattern).test(file)));
    expect(unmatched).toEqual([]);
  });
});
