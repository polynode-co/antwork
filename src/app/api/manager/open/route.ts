import { NextRequest, NextResponse } from 'next/server';
import { aiChatUrl } from '@/lib/ai-chat-url';
import { managerRunPrompt } from '@/lib/manager/manager-prompt';
import { parseOpenParams } from '@/lib/manager/nudge';

export const dynamic = 'force-dynamic';

/**
 * GET /api/manager/open — where a manager reminder email's button lands.
 *
 * Redirects to the user's AI with the run prompt already in the chat
 * (`aiChatUrl`). Clients with no such link (VS Code, Codex…) land on Home,
 * whose Needs-you row copies the same prompt. The query holds only the
 * schedule and the client, never anything private, so there is no sign-in;
 * and the redirect can only reach the fixed hosts `aiChatUrl` knows, so it is
 * not an open redirect.
 */
export function GET(request: NextRequest) {
  const params = parseOpenParams(request.nextUrl.searchParams);
  const home = new URL(params?.locale === 'es' ? '/es/home' : '/home', 'https://antwork.io');
  if (!params) return NextResponse.redirect(home, 302);
  const url = aiChatUrl(params.clientId, managerRunPrompt(params, params.locale));
  return NextResponse.redirect(url ?? home, 302);
}
