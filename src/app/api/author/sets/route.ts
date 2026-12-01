import type { AuthorSaveResponse, QuestionSet } from '@/lib/types';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json, readJsonObject } from '@/lib/server/http';
import { clientIp } from '@/lib/server/rateLimit';
import { authorPerIp, AUTHOR_MAX_BODY, hashKey, newEditKey, newSealedCode, parseAuthorSet, sealedSetId } from '@/lib/server/author';
import { sealedSetByCode } from '@/lib/server/hostActions';
import { sealedProblems } from '@/lib/engine';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Public: save a new sealed set and get its code and private edit key (TECH_SPEC 17.10). */
export async function POST(req: Request): Promise<Response> {
  return handle(async () => {
    if (!authorPerIp.take(clientIp(req))) throw new ApiFailure('not_allowed', 'Too many saves. Wait a minute and try again.', 429);
    const len = Number(req.headers.get('content-length') ?? '0');
    if (len > AUTHOR_MAX_BODY) throw new ApiFailure('bad_request', 'That is too much text for one set.');
    const body = await readJsonObject(req);
    const { name, questions } = parseAuthorSet(body);
    const store = getStore();
    let code = '';
    for (let i = 0; i < 5; i++) {
      const c = newSealedCode();
      if (!(await sealedSetByCode(store, c))) {
        code = c;
        break;
      }
    }
    if (!code) throw new ApiFailure('server_error', 'Could not make a code. Try again.');
    const editKey = newEditKey();
    const now = Date.now();
    const set: QuestionSet = {
      id: sealedSetId(code),
      name,
      questions,
      updatedAt: now,
      readOnly: false,
      sealed: { code, editKeyHash: hashKey(editKey), createdAt: now },
    };
    await store.saveSealedSet(set).catch((e: Error) => {
      if (e.name === 'StoreConfigError') throw new ApiFailure('config', e.message);
      throw e;
    });
    const res: AuthorSaveResponse = { code, editKey, problems: sealedProblems(questions) };
    return json(res);
  });
}
