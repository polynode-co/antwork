#!/usr/bin/env node

/**
 * Refuse to start `dev:ngrok` when port 3000 is already taken.
 *
 * `next dev` is helpful about a busy port: it warns and quietly moves to 3001.
 * That is the wrong kind of helpful here, because two other things in this
 * command are hardcoded to 3000 and do NOT move with it:
 *
 *   - the ngrok tunnel, so `antwork-app.ngrok.dev` keeps pointing at whatever
 *     stale server owns 3000
 *   - `stripe listen --forward-to localhost:3000/api/stripe/webhook`
 *
 * The result is a browser talking to yesterday's code while today's server sits
 * on 3001 logging nothing, and a webhook that lands somewhere else entirely.
 * On 2026-08-27 that cost a morning of debugging a 500 that could not be
 * reproduced, because the server being debugged was not the server answering.
 *
 * A loud stop with the offending PID is worth more than an automatic kill: this
 * checkout is shared by several sessions, and the process on 3000 may be
 * someone else's.
 */

const { execSync } = require('child_process');

const PORT = 3000;

function holder() {
  try {
    const pid = execSync(`lsof -nP -iTCP:${PORT} -sTCP:LISTEN -t`, {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim()
      .split('\n')[0];
    if (!pid) return null;
    const detail = execSync(`ps -o lstart=,command= -p ${pid}`, {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
    return { pid, detail };
  } catch {
    // lsof exits non-zero when nothing is listening, which is the good case.
    return null;
  }
}

const busy = holder();
if (!busy) {
  process.exit(0);
}

console.error(
  [
    '',
    `  Port ${PORT} is already in use, so dev:ngrok would be lying to you.`,
    '',
    `    pid ${busy.pid}  ${busy.detail}`,
    '',
    `  next dev would quietly move to ${PORT + 1}, but the ngrok tunnel and the`,
    `  Stripe listener are both pinned to ${PORT}. Your browser would reach the`,
    '  process above — not the server you just started — and webhooks would go',
    '  to it too.',
    '',
    '  Free the port, then try again:',
    '',
    `      kill ${busy.pid}`,
    '',
  ].join('\n')
);
process.exit(1);
