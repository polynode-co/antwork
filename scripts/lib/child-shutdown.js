/**
 * Make a `dev:*` launcher take its child with it.
 *
 * THE BUG THIS FIXES: Ctrl+C on `npm run dev:full` never returned the prompt.
 *
 * The cause is not the one it looks like. Every launcher DID exit — node has no
 * SIGINT handler, so it dies the moment the terminal signals the foreground
 * process group. What did not exit was the grandchild. `start-agent.js` spawned
 * `uv run uvicorn --reload` with `stdio: 'inherit'`, so uvicorn wrote into the
 * pipe `concurrently` had opened for that command. When the wrapper died and
 * uvicorn did not, the orphan went on holding the write end of that pipe — and
 * `concurrently` waits for its commands' output streams to END, not merely for
 * the processes it spawned to exit. One orphan holding one pipe keeps the whole
 * run alive with nothing left to print.
 *
 * The tell is in the log. After the wrapper is gone the orphan's own output is
 * still prefixed by concurrently:
 *
 *     ^C[AGENT] {"message": "Finished server process [89997]"}
 *
 * That prefix is added by the reader on a pipe whose writer supposedly exited.
 *
 * Reproduced both ways: a wrapper that orphans a stdout-holding child hangs
 * `concurrently` indefinitely; the same wrapper using this helper exits in
 * under a second with no strays.
 *
 * So a launcher may not let its child outlive it. This does three things:
 *
 *   1. Forwards the signal explicitly — to the child's whole process group when
 *      the child was spawned `detached`, which is the only handle that reaches
 *      a grandchild like uvicorn's server process.
 *   2. Escalates to SIGKILL after `graceMs` if the child is still there.
 *   3. Kills immediately on a second Ctrl+C, because by then you have said it
 *      twice and waiting out a timer is not what you meant. A repeat within
 *      `SAME_STOP_MS` is the first Ctrl+C delivered twice (terminal, then
 *      concurrently's tree-kill), not a second one.
 *
 * NOT solved with `concurrently --kill-others`, which was the first idea.
 * `dev:full`'s OPEN command opens a browser tab and exits 0 by design, seconds
 * in — `--kill-others` would read that as "one finished, tear down the rest"
 * and kill the dev server you just started.
 */

/** A repeat signal sooner than this after the first is the same stop, not a second Ctrl+C. */
const SAME_STOP_MS = 1500;

/**
 * @param {import('child_process').ChildProcess} child
 * @param {{ name: string, detached?: boolean, graceMs?: number }} options
 *   `detached` MUST match how the child was spawned: signalling a process group
 *   that does not exist throws ESRCH, and signalling only the child leaves a
 *   detached grandchild running.
 */
function superviseChild(child, { name, detached = false, graceMs = 4000 }) {
  let stopping = false;
  let stoppingSince = 0;
  let killTimer = null;

  const signalTarget = (signal) => {
    try {
      // A negative pid is the process GROUP. Only meaningful when we detached
      // the child into one of its own; otherwise it is our own group, and
      // signalling that would take this process down with it.
      if (detached && child.pid) process.kill(-child.pid, signal);
      else child.kill(signal);
    } catch {
      // ESRCH: already gone, which is the outcome we wanted.
    }
  };

  const hardKill = () => {
    console.log(`\n  ${name} did not stop, killing it.`);
    signalTarget('SIGKILL');
  };

  const stop = (signal) => {
    if (stopping) {
      // One Ctrl+C under `concurrently` arrives twice: from the terminal, to
      // the whole foreground group, and again from concurrently's tree-kill a
      // moment later. Only a signal well after the first is you asking again.
      if (Date.now() - stoppingSince < SAME_STOP_MS) return;
      // You have now asked twice.
      if (killTimer) clearTimeout(killTimer);
      hardKill();
      return;
    }
    stopping = true;
    stoppingSince = Date.now();
    signalTarget(signal);
    killTimer = setTimeout(hardKill, graceMs);
    // Do not hold the event loop open on the timer alone — if the child exits
    // first we want to go straight away.
    killTimer.unref();
  };

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => stop(signal));
  }

  child.on('exit', (code, signal) => {
    if (killTimer) clearTimeout(killTimer);
    // A child killed by a signal has no exit code. Report 0 rather than
    // node's `null`, which `process.exit` would turn into 0 anyway but which
    // `concurrently` prints as a bare "exited with code null".
    process.exit(code ?? 0);
  });

  return child;
}

/**
 * Start a command that no signal reaches except the one we send it, for a
 * program that must shut itself down in order: the Firebase emulators, which
 * export their data on SIGINT and only then stop their Java child.
 *
 * Two things signal a `dev:*` process tree on Ctrl+C, and both reach every
 * descendant: the terminal (the whole foreground process group) and
 * concurrently's tree-kill (every process whose parent chain leads back to the
 * command, found by `pgrep -P`). The Java Firestore emulator is a descendant,
 * so it was killed during the export, which then failed and left
 * `.emulator-data/` as it was before the run.
 *
 * So the command runs in a background job of a detached `sh`, which exits at
 * once: the job is in a process group of its own (the terminal misses it) and
 * its parent becomes launchd/init (tree-kill misses it).
 *
 * The returned handle stands in for a ChildProcess in `superviseChild`:
 *   - `kill(signal)` sends a polite signal to the command alone, once, and
 *     SIGKILL to its whole group. Not the group for SIGINT: npm forwards the
 *     signal to its child, and the Firebase CLI treats a second SIGINT more
 *     than 100ms after the first as "stop now, skip the export".
 *   - `'exit'` fires once the group is gone. It is not our child, so this
 *     polls; the exit code is not ours to see and is reported as null.
 *
 * The cost: if this launcher is itself SIGKILLed, the command survives it.
 */
function spawnOutsideTree(command, args, { cwd, env } = {}) {
  const { spawn } = require('child_process');
  const { EventEmitter } = require('events');

  // `$!` comes back on fd 3; the job closes its copy so the pipe ends with sh.
  const launcher = spawn('/bin/sh', ['-c', '"$@" 3>&- & echo $! >&3', 'sh', command, ...args], {
    cwd,
    env,
    detached: true,
    stdio: ['ignore', 'inherit', 'inherit', 'pipe'],
  });
  const group = launcher.pid;
  const handle = new EventEmitter();
  handle.pid = group;
  let jobPid = null;
  let pidOutput = '';
  launcher.stdio[3].on('data', (chunk) => {
    pidOutput += chunk;
    const parsed = Number.parseInt(pidOutput, 10);
    if (parsed > 0) jobPid = parsed;
  });

  handle.kill = (signal) => {
    // Before the pid is in (a stop in the first few ms), the group is all we have.
    const target = signal === 'SIGKILL' || !jobPid ? -group : jobPid;
    process.kill(target, signal);
    return true;
  };

  const poll = setInterval(() => {
    try {
      process.kill(-group, 0);
    } catch {
      clearInterval(poll);
      handle.emit('exit', null, null);
    }
  }, 250);

  return handle;
}

module.exports = { superviseChild, spawnOutsideTree };
