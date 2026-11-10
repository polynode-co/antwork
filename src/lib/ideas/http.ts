import { NextResponse } from 'next/server';
import { ideaRefusalStatus, type IdeaRefusal } from './ideas';

/** A refusal in the first-party routes' shape (`{ error, code }`) for the Posts page. */
export function ideaAppRefusal(r: IdeaRefusal): NextResponse {
  return NextResponse.json({ error: r.message, code: r.code, param: r.param ?? null }, { status: ideaRefusalStatus(r.code) });
}

/** The same refusal for the agent service: the machine code in `error`, raised as `InternalRefusal`. */
export function ideaAgentRefusal(r: IdeaRefusal): NextResponse {
  return NextResponse.json({ error: r.code, message: r.message }, { status: ideaRefusalStatus(r.code) });
}
