import fs from 'fs';
import path from 'path';

/**
 * Every action a workflow runs is pinned to a full commit SHA, and comes from
 * GitHub itself or from a third-party action the repository's Actions settings
 * allow (the list below must match that setting: an action missing from it
 * fails before its first step). A tag can be moved to other code after
 * review; a SHA cannot.
 * Dependabot (`github-actions` in dependabot.yml) keeps the pins and their
 * `# vX.Y.Z` comments current.
 */

const WORKFLOWS = path.join(process.cwd(), '.github/workflows');
const ALLOWED_OWNERS = ['actions/', 'github/'];
// contributor-assistant/github-action: the CLA check (cla.yml).
const ALLOWED_THIRD_PARTY = ['astral-sh/setup-uv', 'contributor-assistant/github-action'];

function usesLines(): Array<{ file: string; line: number; ref: string }> {
  const found: Array<{ file: string; line: number; ref: string }> = [];
  for (const file of fs.readdirSync(WORKFLOWS).filter((f) => /\.ya?ml$/.test(f))) {
    fs.readFileSync(path.join(WORKFLOWS, file), 'utf8')
      .split('\n')
      .forEach((text, i) => {
        const match = /^\s*(?:-\s*)?uses:\s*['"]?([^'"\s#]+)/.exec(text);
        if (match) found.push({ file, line: i + 1, ref: match[1] });
      });
  }
  return found;
}

describe('workflow actions', () => {
  const uses = usesLines();

  it('finds the actions the workflows use', () => {
    expect(uses.length).toBeGreaterThan(0);
  });

  it('pins every action to a full commit SHA', () => {
    const unpinned = uses
      .filter(({ ref }) => !ref.startsWith('./') && !/@[0-9a-f]{40}$/.test(ref))
      .map(({ file, line, ref }) => `${file}:${line} ${ref}`);
    expect(unpinned).toEqual([]);
  });

  it('uses only GitHub-owned actions and the allowed third party', () => {
    const outside = uses
      .filter(({ ref }) => !ref.startsWith('./'))
      .filter(({ ref }) => {
        const name = ref.split('@')[0];
        return !ALLOWED_OWNERS.some((owner) => name.startsWith(owner)) && !ALLOWED_THIRD_PARTY.includes(name);
      })
      .map(({ file, line, ref }) => `${file}:${line} ${ref}`);
    expect(outside).toEqual([]);
  });

  it('never runs a Docker image straight from a registry', () => {
    expect(uses.filter(({ ref }) => ref.startsWith('docker://'))).toEqual([]);
  });
});
