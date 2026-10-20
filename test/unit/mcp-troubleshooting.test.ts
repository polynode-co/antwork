import fs from 'fs';
import path from 'path';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import {
  CONSENT_REQUEST_TTL_MINUTES,
  fillTroubleshootCopy,
  troubleshootCommands,
  type TroubleshootSection,
} from '@/lib/mcp-troubleshooting';
import { ANTWORK_MCP_URL, MCP_CLIENTS } from '@/lib/mcp-install';
import { PLANS } from '@/lib/billing/entitlements';

/**
 * /docs/mcp/troubleshooting states values the product owns: the server URL,
 * the free allowance, the switch-account window, the consent lifetime and the
 * install commands. These tests keep the page from drifting from the code.
 */

const sectionsOf = (messages: unknown) =>
  (messages as { docsMcp: { troubleshooting: { sections: TroubleshootSection[] } } }).docsMcp
    .troubleshooting.sections;

const itemsOf = (messages: unknown) => sectionsOf(messages).flatMap((s) => s.items);

describe('MCP troubleshooting docs', () => {
  it('uses the same section and entry ids in both locales, so anchors survive a language switch', () => {
    expect(sectionsOf(es).map((s) => s.id)).toEqual(sectionsOf(en).map((s) => s.id));
    expect(itemsOf(es).map((i) => i.id)).toEqual(itemsOf(en).map((i) => i.id));
    expect(itemsOf(es).map((i) => i.command)).toEqual(itemsOf(en).map((i) => i.command));
  });

  it('has unique, anchor-safe ids', () => {
    const ids = [...sectionsOf(en).map((s) => s.id), ...itemsOf(en).map((i) => i.id)];
    expect(new Set(ids).size).toBe(ids.length);
    // The pre-existing developer slugs were cut at 48 chars after trimming, so
    // two end in a dash; they stay byte-identical for links already sent.
    for (const id of ids) expect(id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
  });

  it('keeps the anchors of the developer entries that existed before the ids', () => {
    const dev = sectionsOf(en).find((s) => s.id === 'for-developers');
    expect(dev?.items.map((i) => i.id)).toEqual(
      expect.arrayContaining(['bearer-token-required-401-on-every-call', 'rate-limits'])
    );
  });

  it('never types out a value the code owns', () => {
    for (const messages of [en, es]) {
      for (const item of itemsOf(messages)) {
        expect(item.body).not.toContain(ANTWORK_MCP_URL);
        // A number next to "minutes"/"minutos" must be a placeholder.
        expect(item.body).not.toMatch(/\b\d+ (minutes|minutos)\b/);
        expect(item.body).not.toMatch(/\b(first|primeras) \d+ (accounts|cuentas)\b/);
      }
    }
  });

  it('fills every placeholder', () => {
    for (const messages of [en, es]) {
      for (const item of itemsOf(messages)) {
        expect(fillTroubleshootCopy(item.body, 'PROMPT')).not.toMatch(/\{[a-zA-Z]+\}/);
      }
    }
    expect(fillTroubleshootCopy('{allowance}', '')).toBe(String(PLANS.free.accounts));
    expect(fillTroubleshootCopy('{builderAccounts}', '')).toBe(String(PLANS.builder.accounts));
    expect(fillTroubleshootCopy('{businessAccounts}', '')).toBe(String(PLANS.business.accounts));
    expect(fillTroubleshootCopy('{url}', '')).toBe(ANTWORK_MCP_URL);
  });

  it('states the consent lifetime the agent actually enforces', () => {
    const storage = fs.readFileSync(
      path.join(process.cwd(), 'agent-service/app/oauth/storage.py'),
      'utf8'
    );
    const match = storage.match(/AUTH_CODE_TTL\s*=\s*timedelta\(minutes=(\d+)\)/);
    expect(match).not.toBeNull();
    expect(Number(match?.[1])).toBe(CONSENT_REQUEST_TTL_MINUTES);
  });

  it('shows the Gemini command the install panel uses', () => {
    const gemini = MCP_CLIENTS.find((c) => c.id === 'gemini-cli');
    const command = gemini?.install.kind === 'command' ? gemini.install.command : '';
    expect(troubleshootCommands('gemini')).toEqual([command]);
    expect(troubleshootCommands('codex')).toEqual([
      'codex mcp login antwork',
      `codex mcp add antwork --url ${ANTWORK_MCP_URL}`,
    ]);
  });
});
