import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import {
  ANTWORK_MCP_URL,
  CLAUDE_AI_ADD_CONNECTOR_URL,
  CLAUDE_CONNECTOR_NAME,
  claudeAddConnectorUrl,
  claudeConnectorName,
  matchMcpClient,
  MCP_CLIENTS,
  resolveMcpClient,
} from '@/lib/mcp-install';

describe('matchMcpClient', () => {
  it('matches an exact client name (case-insensitively)', () => {
    expect(matchMcpClient('Claude Code')?.id).toBe('claude-code');
    expect(matchMcpClient('claude code')?.id).toBe('claude-code');
    expect(matchMcpClient('CLAUDE CODE')?.id).toBe('claude-code');
  });

  it('maps the bare name "Claude" to Claude Desktop, not Claude Code', () => {
    expect(matchMcpClient('Claude')?.id).toBe('claude-desktop');
  });

  it('prefers the longest substring match so "Claude Code" beats "Claude"', () => {
    // Both "Claude" (Claude Desktop) and "Claude Code" are substrings here;
    // the longer name must win.
    expect(matchMcpClient('I use Claude Code every day')?.id).toBe('claude-code');
    expect(matchMcpClient('running claude code cli')?.id).toBe('claude-code');
  });

  it('falls back to a substring match when there is no exact name', () => {
    expect(matchMcpClient('Cursor IDE')?.id).toBe('cursor');
    expect(matchMcpClient('my chatgpt session')?.id).toBe('chatgpt');
  });

  it('returns undefined for empty or unknown client names', () => {
    expect(matchMcpClient('')).toBeUndefined();
    expect(matchMcpClient('Notepad')).toBeUndefined();
    expect(matchMcpClient('some-random-tool')).toBeUndefined();
  });

  it('resolves every registered client by its own exact name', () => {
    for (const client of MCP_CLIENTS) {
      expect(matchMcpClient(client.name)?.id).toBe(client.id);
    }
  });
});

describe('Make', () => {
  // Make registers over OAuth only when its key field is left blank, and a
  // loose "make" substring would mislabel other apps' registrations.
  it('is matched from its own names', () => {
    expect(matchMcpClient('Make')?.id).toBe('make');
    expect(matchMcpClient('make')?.id).toBe('make');
    expect(matchMcpClient('Make MCP')?.id).toBe('make');
    expect(matchMcpClient('make-app-mcp-client')?.id).toBe('make');
  });

  it('is not matched from names that merely contain "make"', () => {
    expect(matchMcpClient('Makerkit')).toBeUndefined();
    expect(matchMcpClient('Homemaker')).toBeUndefined();
    expect(matchMcpClient('Make Me Rich')).toBeUndefined();
  });

  it('still resolves from the make surface whatever the client name', () => {
    expect(resolveMcpClient({ clientName: 'Antwork', surface: 'make' })?.id).toBe('make');
    expect(resolveMcpClient({ clientName: 'Makerkit', surface: null })).toBeUndefined();
  });
});

describe('Antigravity CLI', () => {
  // Its DCR registration name, seen on the consent screen on 2026-10-24.
  it('is matched from the name it registers with', () => {
    expect(matchMcpClient('Google Antigravity')?.id).toBe('antigravity');
  });

  it('adds the server with agy mcp add, name before URL', () => {
    const agy = MCP_CLIENTS.find((c) => c.id === 'antigravity');
    const command = agy?.install.kind === 'command' ? agy.install.command : '';
    expect(command).toMatch(/^agy mcp add antwork https:\/\/\S+$/);
  });
});

describe('Gemini CLI install command', () => {
  // Without `--scope user`, `gemini mcp add` run from the home directory
  // reports success and persists nothing, so the server never loads and never
  // calls us. That is how a 2026-09-25 signup stalled with zero requests.
  it('adds the server at user scope', () => {
    const gemini = MCP_CLIENTS.find((c) => c.id === 'gemini-cli');
    expect(gemini?.install.kind).toBe('command');
    const command = gemini?.install.kind === 'command' ? gemini.install.command : '';
    expect(command).toMatch(/^gemini mcp add /);
    expect(command).toMatch(/(--scope|-s) user\b/);
    expect(command).toContain('--transport http');
  });

  // In an untrusted folder 0.61.0 refuses `mcp add` outright, and a
  // `--skip-trust` placed before the positionals saves the server with an
  // empty name. Last position is the only one that works.
  it('skips the folder-trust gate, as the final argument', () => {
    const gemini = MCP_CLIENTS.find((c) => c.id === 'gemini-cli');
    const command = gemini?.install.kind === 'command' ? gemini.install.command : '';
    expect(command).toMatch(/ https:\/\/\S+ --skip-trust$/);
  });
});

describe('the Gemini app', () => {
  it('is matched from the names it may register with', () => {
    expect(matchMcpClient('Gemini')?.id).toBe('gemini-app')
    expect(matchMcpClient('Google Gemini')?.id).toBe('gemini-app')
    // Seen in prd: registration "Google", handshake "Gemini" (2026-10-24).
    expect(matchMcpClient('Google')?.id).toBe('gemini-app')
  })

  it('does not take Gemini CLI or Antigravity, whose names are longer', () => {
    expect(matchMcpClient('Gemini CLI')?.id).toBe('gemini-cli')
    expect(matchMcpClient('Gemini CLI MCP Client')?.id).toBe('gemini-cli')
    expect(matchMcpClient('gemini-cli-mcp-client')?.id).toBe('gemini-cli')
    expect(matchMcpClient('Gemini Code Assist')?.id).toBe('gemini-cli')
    expect(matchMcpClient('Google Antigravity')?.id).toBe('antigravity')
  })

  it('matches "Google" only exactly', () => {
    expect(matchMcpClient('Google Workspace MCP')).toBeUndefined()
  })

  it('resolves from the gemini_app surface, and gemini_cli still from its own', () => {
    expect(resolveMcpClient({ clientName: 'Google', surface: 'gemini_app' })?.id).toBe('gemini-app')
    expect(resolveMcpClient({ clientName: 'Gemini CLI MCP Client', surface: 'gemini_cli' })?.id).toBe('gemini-cli')
  })
})

/**
 * Every "Add to Claude" link opens claude.ai's add-connector dialog with the
 * name and the MCP URL filled in (#3185), and is built in one place.
 */
describe('the Claude add-connector link', () => {
  it('carries the name and the URL-encoded MCP URL', () => {
    expect(claudeAddConnectorUrl('Antwork', 'https://api.antwork.io/mcp')).toBe(
      'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Antwork&connectorUrl=https%3A%2F%2Fapi.antwork.io%2Fmcp',
    )
    const dev = new URL(claudeAddConnectorUrl('Antwork dev', 'https://api.dev.example/mcp?x=1&y=2'))
    expect(dev.searchParams.get('connectorName')).toBe('Antwork dev')
    expect(dev.searchParams.get('connectorUrl')).toBe('https://api.dev.example/mcp?x=1&y=2')
  })

  it('is built from the MCP URL and name the setup steps show', () => {
    expect(CLAUDE_AI_ADD_CONNECTOR_URL).toBe(claudeAddConnectorUrl(CLAUDE_CONNECTOR_NAME, ANTWORK_MCP_URL))
    for (const id of ['claude-desktop', 'claude-duet']) {
      const install = MCP_CLIENTS.find((c) => c.id === id)?.install
      if (install?.kind !== 'deeplink-copy') throw new Error(`${id} is not deeplink-copy`)
      expect(install.deeplinkUrl).toBe(CLAUDE_AI_ADD_CONNECTOR_URL)
      expect(install.clipboardValue).toBe(ANTWORK_MCP_URL)
      expect(install.fields.map((f) => f.value)).toEqual([CLAUDE_CONNECTOR_NAME, ANTWORK_MCP_URL])
    }
  })

  it('names production Antwork and every other server apart from it', () => {
    expect(claudeConnectorName('https://api.antwork.io/mcp')).toBe('Antwork')
    expect(claudeConnectorName('https://api.dev.example/mcp')).toBe('Antwork dev')
    expect(claudeConnectorName('http://localhost:8080/mcp')).toBe('Antwork local')
    expect(claudeConnectorName('http://127.0.0.1:8080/mcp')).toBe('Antwork local')
    expect(claudeConnectorName('not a url')).toBe('Antwork dev')
  })

  it('is written out nowhere else: no source file links to the connectors page without the prefill', () => {
    const root = join(__dirname, '../..')
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) walk(full)
        else if (/\.(ts|tsx|json|mdx|py|html)$/.test(entry.name)) {
          const rel = relative(root, full)
          if (rel === 'src/lib/mcp-install.ts') continue
          if (/claude\.ai\/(customize|settings)\/connectors/.test(readFileSync(full, 'utf8'))) offenders.push(rel)
        }
      }
    }
    for (const dir of ['src', 'content', 'agent-service/app']) walk(join(root, dir))
    expect(offenders).toEqual([])
  })
})
