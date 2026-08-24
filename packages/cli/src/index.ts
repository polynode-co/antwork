#!/usr/bin/env node
import { parseArgs } from 'node:util'

import { parseToolArgs } from './args.js'
import { CLIENT_VERSION, mcpUrl } from './config.js'
import { ToolError, callTool, initialize, listTools } from './mcp.js'
import * as oauth from './oauth.js'
import * as store from './store.js'

const USAGE = `antwork — drive Antwork from your terminal

Usage
  antwork login                     Sign in through your browser
  antwork logout                    Forget the stored credentials
  antwork whoami                    Show your plan, workspace and quota
  antwork tools                     List every available tool
  antwork tool <name> [key=value]   Call any tool directly

Options
  --json         Machine-readable output
  --version      Print the version
  --help         Print this

Environment
  ANTWORK_MCP_URL       Override the MCP endpoint (default ${mcpUrl()})
  ANTWORK_CREDENTIALS   Override the credentials path (default ~/.antwork/credentials.json)
`

/** Structured data goes to stdout so it can be piped; everything else to stderr. */
function emit(value: unknown, json: boolean): void {
  if (json) {
    process.stdout.write(JSON.stringify(value, null, 2) + '\n')
    return
  }
  if (typeof value === 'string') {
    process.stdout.write(value + '\n')
    return
  }
  process.stdout.write(JSON.stringify(value, null, 2) + '\n')
}

async function whoami(json: boolean): Promise<void> {
  const me = (await callTool('whoami', {})) as Record<string, unknown>
  if (json) {
    emit(me, true)
    return
  }
  const lines = [
    `Signed in as   ${me.email ?? me.userId ?? 'unknown'}`,
    `Plan           ${me.plan ?? 'unknown'}`,
  ]
  const workspace = me.defaultWorkspace as Record<string, unknown> | undefined
  if (workspace?.name) lines.push(`Workspace      ${workspace.name}`)
  const quota = (me.postQuota ?? me.quota) as Record<string, unknown> | undefined
  if (quota) {
    const used = quota.used ?? 0
    const limit = quota.limit ?? 'unlimited'
    lines.push(`Posts          ${used} / ${limit} this cycle`)
  }
  emit(lines.join('\n'), false)
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2)
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    process.stdout.write(USAGE)
    return argv.length === 0 ? 2 : 0
  }
  if (argv[0] === '--version' || argv[0] === '-v') {
    process.stdout.write(`${CLIENT_VERSION}\n`)
    return 0
  }

  const command = argv[0]
  const rest = argv.slice(1)
  const { values, positionals } = parseArgs({
    args: rest,
    options: { json: { type: 'boolean', default: false } },
    allowPositionals: true,
    strict: false,
  })
  const json = values.json === true

  switch (command) {
    case 'login': {
      const { scope } = await oauth.login()
      // `initialize` is optional against a stateless server, but it is what
      // registers this client's name so it shows up in the connected-AI list.
      await initialize()
      process.stderr.write(`Signed in. Scopes: ${scope}\nCredentials: ${store.location()}\n`)
      return 0
    }

    case 'logout': {
      store.clear()
      process.stderr.write('Signed out.\n')
      return 0
    }

    case 'whoami':
      await whoami(json)
      return 0

    case 'tools': {
      const tools = await listTools()
      if (json) {
        emit(tools, true)
        return 0
      }
      emit(tools.map((t) => `${t.name.padEnd(28)}${(t.description ?? '').split('\n')[0] ?? ''}`).join('\n'), false)
      return 0
    }

    case 'tool': {
      const name = positionals[0]
      if (!name) {
        process.stderr.write('Usage: antwork tool <name> [key=value ...]\n')
        return 2
      }
      const result = await callTool(name, parseToolArgs(positionals.slice(1)))
      emit(result, true)
      return 0
    }

    default:
      process.stderr.write(`Unknown command: ${command}\n\n${USAGE}`)
      return 2
  }
}

/**
 * Set `exitCode` and let the process end on its own — never `process.exit()`.
 *
 * When stdout is a pipe rather than a TTY, Node's writes are asynchronous, and
 * `process.exit()` tears the process down without flushing them. `antwork tools
 * --json | jq` truncated at exactly 64 KB — one pipe buffer — producing invalid
 * JSON, while the same command to a terminal looked perfect. Any command whose
 * output exceeds the buffer is affected, so this is a property of the exit, not
 * of `tools`.
 */
main()
  .then((code) => {
    process.exitCode = code
  })
  .catch((error: unknown) => {
    // A ToolError is the product saying no — a quota, a missing scope, a bad id.
    // Those are the user's problem to fix and a stack trace only buries the
    // message, so print it plainly. Anything else is ours and gets the stack.
    if (error instanceof ToolError) {
      process.stderr.write(`${error.message}\n`)
    } else {
      process.stderr.write(`${(error as Error).message ?? String(error)}\n`)
      if (process.env.ANTWORK_DEBUG) process.stderr.write(`${(error as Error).stack}\n`)
    }
    process.exitCode = 1
  })
