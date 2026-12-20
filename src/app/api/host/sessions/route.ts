import type { CreateSessionResponse, GameState, Question, SessionsListResponse } from '@/lib/types';
import { createHouseRehearsal, createRehearsal, createSession } from '@/lib/engine';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json, readJsonObject, requireString } from '@/lib/server/http';
import { requireHost } from '@/lib/server/auth';
import { requestOrigin } from '@/lib/server/origin';
import { withCreatorOrigin } from '@/lib/engine';
import { insertNewSession, makeCtx } from '@/lib/server/session';
import { findQuestionSet } from '@/lib/server/questions';
import { schemaMessage, schemaReport } from '@/lib/server/schemaStatus';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request): Promise<Response> {
  return handle(async () => {
    requireHost(req);
    const store = getStore();
    const [sessions, schema] = await Promise.all([store.listSessions(), schemaReport(store)]);
    sessions.sort((a, b) => b.updatedAt - a.updatedAt);
    const body: SessionsListResponse = { sessions, databaseWarning: schemaMessage(schema)?.text ?? null };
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
    const mode = body.mode === undefined || body.mode === null ? 'teams' : body.mode;
    if (mode !== 'teams' && mode !== 'house') throw new ApiFailure('validation', 'mode must be "teams" or "house".');

    const rehearsal = body.rehearsal;
    if (mode === 'house' && rehearsal && typeof rehearsal === 'object') {
      const players = (rehearsal as Record<string, unknown>).players;
      if (players !== undefined && players !== null && (typeof players !== 'number' || !Number.isInteger(players) || players < 5 || players > 8)) {
        throw new ApiFailure('validation', 'A house rehearsal needs 5 to 8 players.');
      }
      state = createHouseRehearsal(typeof players === 'number' ? { players } : {}, ctx);
    } else if (mode === 'house') {
      const raw = typeof body.name === 'string' ? body.name.trim() : '';
      if (raw.length > 40) throw new ApiFailure('validation', 'Party names are 40 characters at most.');
      state = createSession({ name: raw, mode: 'house' }, ctx);
    } else if (rehearsal && typeof rehearsal === 'object') {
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
      // No set chosen: start with the starter bank, so auto-fill has something to work with.
      const setId = typeof body.questionSetId === 'string' && body.questionSetId ? body.questionSetId : 'starter';
      if (setId) {
        const set = await findQuestionSet(store, setId);
        if (!set) throw new ApiFailure('not_found', 'Question set not found.');
        questions = set.questions;
      }
      state = createSession(questions ? { name, questions } : { name }, ctx);
    }

    const saved = await insertNewSession(withCreatorOrigin(state, requestOrigin(req, Date.now())), store);
    const res: CreateSessionResponse = { sessionId: saved.id };
    return json(res);
  });
}
