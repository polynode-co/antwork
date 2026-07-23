import { matchMcpClient, MCP_CLIENTS } from '@/lib/mcp-install';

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
