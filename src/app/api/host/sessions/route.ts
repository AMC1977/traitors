import type { CreateSessionResponse, GameState, Question, SessionsListResponse } from '@/lib/types';
import { createRehearsal, createSession } from '@/lib/engine';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json, readJsonObject, requireString } from '@/lib/server/http';
import { requireHost } from '@/lib/server/auth';
import { insertNewSession, makeCtx } from '@/lib/server/session';
import { findQuestionSet } from '@/lib/server/questions';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request): Promise<Response> {
  return handle(async () => {
    requireHost(req);
    const sessions = await getStore().listSessions();
    sessions.sort((a, b) => b.updatedAt - a.updatedAt);
    const body: SessionsListResponse = { sessions };
    return json(body);
  });
}

export async function POST(req: Request): Promise<Response> {
  return handle(async () => {
    requireHost(req);
    const store = getStore();
    const body = await readJsonObject(req);
    const ctx = makeCtx(Date.now(), 'host');
    let state: GameState;

    const rehearsal = body.rehearsal;
    if (rehearsal && typeof rehearsal === 'object') {
      const players = (rehearsal as Record<string, unknown>).players;
      let n: number | undefined;
      if (players !== undefined && players !== null) {
        if (typeof players !== 'number' || !Number.isInteger(players) || players < 8 || players > 24) {
          throw new ApiFailure('validation', 'A rehearsal needs 8 to 24 players.');
        }
        n = players;
      }
      state = createRehearsal(n === undefined ? {} : { players: n }, ctx);
    } else {
      const name = requireString(body, 'name', { max: 60 });
      let questions: Question[] | undefined;
      const setId = body.questionSetId;
      if (typeof setId === 'string' && setId) {
        const set = await findQuestionSet(store, setId);
        if (!set) throw new ApiFailure('not_found', 'Question set not found.');
        questions = set.questions;
      }
      state = createSession(questions ? { name, questions } : { name }, ctx);
    }

    const saved = await insertNewSession(state, store);
    const res: CreateSessionResponse = { sessionId: saved.id };
    return json(res);
  });
}
