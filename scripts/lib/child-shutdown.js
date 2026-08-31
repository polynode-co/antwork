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
 *      twice and waiting out a timer is not what you meant.
 *
 * NOT solved with `concurrently --kill-others`, which was the first idea.
 * `dev:full`'s OPEN command opens a browser tab and exits 0 by design, seconds
 * in — `--kill-others` would read that as "one finished, tear down the rest"
 * and kill the dev server you just started.
 */

/**
 * @param {import('child_process').ChildProcess} child
 * @param {{ name: string, detached?: boolean, graceMs?: number }} options
 *   `detached` MUST match how the child was spawned: signalling a process group
 *   that does not exist throws ESRCH, and signalling only the child leaves a
 *   detached grandchild running.
 */
function superviseChild(child, { name, detached = false, graceMs = 4000 }) {
  let stopping = false;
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
      // You have now asked twice.
      if (killTimer) clearTimeout(killTimer);
      hardKill();
      return;
    }
    stopping = true;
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

module.exports = { superviseChild };
