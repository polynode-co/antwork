#!/usr/bin/env node
import { parseArgs } from 'node:util'

import { UsageError, parseToolArgs } from './args.js'
import { CLIENT_VERSION, mcpUrl } from './config.js'
import { formatToolHelp, formatWhoami, whoamiPayload } from './format.js'
import { ToolError, callTool, initialize, listTools } from './mcp.js'
import * as oauth from './oauth.js'
import * as store from './store.js'
import { UPLOAD_CONCURRENCY, addMedia, batchSucceeded, formatBatch, parseAttach, planFiles, progressLine } from './media.js'
import { upload } from './upload.js'

const USAGE = `antwork — drive Antwork from your terminal

Usage
  antwork login                     Sign in through your browser
  antwork logout                    Forget the stored credentials
  antwork whoami                    Show your plan, workspace and quota
  antwork tools                     List every available tool
  antwork tool <name> [key=value]   Call any tool directly
  antwork tool <name> --help        Show a tool's arguments
  antwork upload <file> [post_id ...] [--workspace <id>]
                                    Upload a local image, video or PDF to the
                                    media library and attach it to the posts
  antwork media add <files...> [--attach <post_id,...>] [--workspace <id|name>]
                                    Upload many files, 3 at a time. --attach
                                    takes one post id per file (in order) or
                                    one post id for all of them (a carousel)

Options
  --json         Machine-readable output
  --version      Print the version
  --help         Print this

Environment
  ANTWORK_MCP_URL         Override the MCP endpoint (default ${mcpUrl()})
  ANTWORK_CREDENTIALS     Override the credentials path (default ~/.antwork/credentials.json)
  ANTWORK_CALLBACK_PORT   Pin the sign-in callback port, for SSH forwarding
  ANTWORK_DEBUG           Print a stack trace when something fails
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
  // The profile, plan and quota ride on `list_workspaces` (`account`).
  const me = whoamiPayload((await callTool('list_workspaces', {})) as Record<string, unknown>)
  if (json) {
    emit(me, true)
    return
  }
  emit(formatWhoami(me), false)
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
  // `strict: true` so an unknown flag is refused instead of ignored. It was
  // `false`, which meant `antwork whoami --wat` ran normally and exited 0 —
  // the docs promised exit 2 for exactly that, and a mistyped flag silently
  // doing something other than what was asked is the worst of both.
  let values: Record<string, unknown>
  let positionals: string[]
  try {
    ;({ values, positionals } = parseArgs({
      args: rest,
      options: {
        json: { type: 'boolean', default: false },
        // Only `tool` reads `--help`. Elsewhere it stays an unknown flag, which
        // `strict` refuses, rather than being accepted and then ignored.
        ...(command === 'tool' ? { help: { type: 'boolean' as const, default: false } } : {}),
        workspace: { type: 'string' },
        attach: { type: 'string' },
      },
      allowPositionals: true,
      strict: true,
    }))
  } catch (error) {
    throw new UsageError((error as Error).message)
  }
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
      // Revoke first, delete second, and delete either way.
      //
      // This used to only delete the file, which left the refresh token live
      // on the server for the rest of its 30-day TTL. "Signed out" has to mean
      // the credential stops working, not that this machine forgot it.
      const credentials = store.load()
      // RFC 7009 §2.2 has the endpoint answer 200 for an unknown or
      // already-revoked token too, so clients cannot probe validity through
      // it. A `true` here therefore means "the server accepted the request",
      // which for a token it issued us moments ago is the same thing — but do
      // not read it as a verified revocation.
      const accepted = credentials ? await oauth.revoke(credentials) : false
      store.clear()
      process.stderr.write(
        accepted
          ? 'Signed out. The token was revoked.\n'
          : credentials
            ? 'Signed out locally. The token could not be revoked — remove the CLI from your connected-AI settings to be sure.\n'
            : 'Signed out.\n'
      )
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
        process.stderr.write('Usage: antwork tool <name> [key=value ...] [--help] [--json]\n')
        return 2
      }
      if (values.help === true) {
        const tool = (await listTools()).find((candidate) => candidate.name === name)
        if (!tool) {
          process.stderr.write(`Unknown tool: ${name}\nRun \`antwork tools\` to list them.\n`)
          return 2
        }
        // `--json` is the raw schema, for piping into a validator or a client
        // generator; the human output is the formatted summary.
        emit(json ? (tool.inputSchema ?? {}) : formatToolHelp(tool), json)
        return 0
      }
      const result = await callTool(name, parseToolArgs(positionals.slice(1)))
      emit(result, true)
      return 0
    }

    case 'upload': {
      const [path, ...postIds] = positionals
      if (!path) {
        process.stderr.write('Usage: antwork upload <file> [post_id ...] [--workspace <id>]\n')
        return 2
      }
      const workspace = typeof values.workspace === 'string' ? values.workspace : undefined
      emit(await upload(path, postIds, workspace), true)
      return 0
    }

    case 'media': {
      const [sub, ...paths] = positionals
      if (sub !== 'add' || paths.length === 0) {
        process.stderr.write(
          'Usage: antwork media add <files...> [--attach <post_id,...>] [--workspace <id|name>] [--json]\n'
        )
        return 2
      }
      // Both checks before anything uploads: a bad file or a miscounted
      // --attach found after the first ten videos is ten videos to sort out.
      const files = planFiles(paths)
      const attach = parseAttach(typeof values.attach === 'string' ? values.attach : undefined, files.length)
      if (!json) process.stderr.write(`Uploading ${files.length} file${files.length === 1 ? '' : 's'}, ${UPLOAD_CONCURRENCY} at a time\n`)
      const batch = await addMedia(files, {
        attach,
        workspaceId: typeof values.workspace === 'string' ? values.workspace : undefined,
        onSettled: json ? undefined : (result, done, total) => process.stderr.write(progressLine(result, done, total) + '\n'),
      })
      emit(json ? batch : formatBatch(batch), json)
      return batchSucceeded(batch) ? 0 : 1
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
    // A UsageError is the command line being wrong, which the documented exit
    // codes separate from the request being refused: 2 for "you used it wrong",
    // 1 for "the operation failed". Both used to land here and exit 1, so a
    // script could not tell a typo from a quota.
    if (error instanceof UsageError) {
      process.stderr.write(`${error.message}\n`)
      process.exitCode = 2
      return
    }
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
