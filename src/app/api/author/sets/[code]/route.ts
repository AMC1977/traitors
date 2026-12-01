import type { AuthorSaveResponse, QuestionSet } from '@/lib/types';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json, readJsonObject } from '@/lib/server/http';
import { clientIp } from '@/lib/server/rateLimit';
import { authorPerIp, AUTHOR_MAX_BODY, authorView, keyMatches, parseAuthorSet, requireCode } from '@/lib/server/author';
import { sealedSetByCode } from '@/lib/server/hostActions';
import { sealedProblems } from '@/lib/engine';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ code: string }> };

/** The set, for its author only (code + edit key). The host never reads a sealed set's questions. */
async function loadOwned(req: Request, raw: string): Promise<QuestionSet> {
  const code = requireCode(raw);
  const key = new URL(req.url).searchParams.get('key');
  const set = await sealedSetByCode(getStore(), code);
  // The same answer for a wrong code and a wrong key, so neither can be probed.
  if (!set || !set.sealed || !keyMatches(key, set.sealed.editKeyHash)) throw new ApiFailure('not_found', 'No sealed set matches that link.');
  return set;
}

export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    const { code } = await ctx.params;
    return json(authorView(await loadOwned(req, code)));
  });
}

export async function PUT(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    if (!authorPerIp.take(clientIp(req))) throw new ApiFailure('not_allowed', 'Too many saves. Wait a minute and try again.', 429);
    const len = Number(req.headers.get('content-length') ?? '0');
    if (len > AUTHOR_MAX_BODY) throw new ApiFailure('bad_request', 'That is too much text for one set.');
    const { code } = await ctx.params;
    const set = await loadOwned(req, code);
    const { name, questions } = parseAuthorSet(await readJsonObject(req));
    await getStore().saveSealedSet({ ...set, name, questions, updatedAt: Date.now() });
    const res: AuthorSaveResponse = { code: set.sealed!.code, problems: sealedProblems(questions) };
    return json(res);
  });
}
