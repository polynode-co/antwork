import fs from 'fs';
import path from 'path';

/**
 * `pull_request_target` runs with a write token and the repository's secrets
 * on pull requests from forks. It is safe only while the workflow never
 * checks out, builds or runs the pull request's code. cla.yml is the one
 * workflow allowed to use it, and only to run the pinned CLA action.
 */

const WORKFLOWS = path.join(process.cwd(), '.github/workflows');
const read = (file: string) => fs.readFileSync(path.join(WORKFLOWS, file), 'utf8');
// Code only: the safety notes in each file's header name the trigger too.
const code = (file: string) =>
  read(file)
    .split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .join('\n');

describe('CLA workflow', () => {
  it('is the only workflow triggered by pull_request_target', () => {
    const users = fs
      .readdirSync(WORKFLOWS)
      .filter((f) => /\.ya?ml$/.test(f))
      .filter((f) => /\bpull_request_target\b/.test(code(f)));
    expect(users).toEqual(['cla.yml']);
  });

  it('never checks out or runs anything', () => {
    const cla = code('cla.yml');
    expect(cla).not.toMatch(/actions\/checkout/);
    expect(cla).not.toMatch(/^\s*(?:-\s*)?run:/m);
    const uses = cla.match(/^\s*(?:-\s*)?uses:.*$/gm) ?? [];
    expect(uses).toHaveLength(1);
    expect(uses[0]).toMatch(/contributor-assistant\/github-action@[0-9a-f]{40}/);
  });

  it('keeps contents read-only and the signatures in the private repository', () => {
    const cla = code('cla.yml');
    expect(cla).toMatch(/^\s*contents:\s*read\s*$/m);
    expect(cla).not.toMatch(/contents:\s*write/);
    expect(cla).toMatch(/remote-repository-name:\s*cla-signatures/);
  });

  it('asks for the sentence the job condition listens for', () => {
    const cla = code('cla.yml');
    const sentence = /custom-pr-sign-comment:\s*(.+)$/m.exec(cla)?.[1].trim();
    expect(sentence).toBeTruthy();
    expect(cla).toContain(`github.event.comment.body == '${sentence}'`);
  });

  it('lets the allowlisted accounts skip signing and no one else', () => {
    const allowlist = /allowlist:\s*(.+)$/m.exec(code('cla.yml'))?.[1].trim().split(',');
    expect(allowlist).toEqual(['iker-gonzalez', 'dependabot[bot]', 'github-actions[bot]']);
  });
});
