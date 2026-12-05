import { describe, expect, it } from 'vitest';
import { SupabaseStore } from '@/lib/store/supabase';
import type { PendingInput } from '@/lib/types';

/** A store whose database has the ordered submit functions but not the column they use (seen live, 5 Dec). */
function storeWith(rpc: (fn: string) => { data: unknown; error: { code?: string; message: string } | null }) {
  const store = new SupabaseStore('http://localhost:1', 'service-key');
  const calls: string[] = [];
  (store as unknown as { db: unknown }).db = {
    rpc: async (fn: string) => {
      calls.push(fn);
      return rpc(fn);
    },
  };
  return { store, calls };
}

const input: PendingInput = {
  playerId: 'p_1',
  kind: 'answer',
  key: 'q0',
  value: { type: 'answer', questionIndex: 0, option: 1 },
  at: 1000,
  seq: 1,
  deviceId: 'd1',
};

describe('Supabase submitInput on a half-migrated database', () => {
  it('falls back to the plain function when the ordered ones need a missing column', async () => {
    const missingColumn = { code: '42703', message: 'column s.inputs_max_at does not exist' };
    const { store, calls } = storeWith((fn) => (fn === 'submit_player_input' ? { data: 7, error: null } : { data: null, error: missingColumn }));
    await expect(store.submitInput('s_1', input)).resolves.toEqual({ inputsRev: 7, at: 1000 });
    expect(calls).toEqual(['submit_player_input_capped', 'submit_player_input_ordered', 'submit_player_input']);
    // The next tap goes straight to the working function.
    await store.submitInput('s_1', input);
    expect(calls.slice(3)).toEqual(['submit_player_input']);
  });

  it('still reports a real SQL error', async () => {
    const { store } = storeWith(() => ({ data: null, error: { code: '23505', message: 'duplicate key' } }));
    await expect(store.submitInput('s_1', input)).rejects.toThrow(/duplicate key/);
  });
});

describe('Supabase database self-check', () => {
  type Err = { code?: string; message: string } | null;
  /** A fake PostgREST client: `missingColumns` are "table.column"; `missingFunctions` are returned by the helper. */
  function fake(opts: { missingColumns?: string[]; missingTables?: string[]; helper?: 'ok' | 'absent'; missingFunctions?: string[] }) {
    const store = new SupabaseStore('http://localhost:1', 'service-key');
    (store as unknown as { db: unknown }).db = {
      from: (table: string) => ({
        select: (cols: string) => ({
          limit: async (): Promise<{ error: Err }> => {
            if (opts.missingTables?.includes(table)) return { error: { code: '42P01', message: `relation "public.${table}" does not exist` } };
            const gone = cols.split(',').find((c) => opts.missingColumns?.includes(`${table}.${c}`));
            return { error: gone ? { code: '42703', message: `column ${table}.${gone} does not exist` } : null };
          },
        }),
      }),
      rpc: async () =>
        opts.helper === 'absent'
          ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.traitors_schema_check' } }
          : { data: opts.missingFunctions ?? [], error: null },
    };
    return store;
  }

  it('passes on a complete database', async () => {
    await expect(fake({}).checkSchema()).resolves.toEqual({ ok: true, missing: [], note: null });
  });

  it("names exactly the missing column that broke answers on 5 Dec", async () => {
    const r = await fake({ missingColumns: ['sessions.inputs_max_at'] }).checkSchema();
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(['sessions.inputs_max_at']);
  });

  it('reports missing tables, functions and a missing check helper', async () => {
    const r = await fake({ missingTables: ['question_usage'], missingFunctions: ['submit_player_input_capped'] }).checkSchema();
    expect(r.missing).toEqual(['table question_usage', 'function submit_player_input_capped']);
    const r2 = await fake({ helper: 'absent' }).checkSchema();
    expect(r2.missing).toEqual(['function traitors_schema_check']);
  });
});

describe('console warning', () => {
  it('puts a database problem at the top of the coach, and nothing when the database is fine', async () => {
    const { schemaMessage } = await import('@/lib/server/schemaStatus');
    expect(schemaMessage({ ok: true, missing: [], note: null })).toBeNull();
    const msg = schemaMessage({ ok: false, missing: ['sessions.inputs_max_at'], note: null })!;
    expect(msg.severity).toBe('problem');
    expect(msg.dismissable).toBe(false);
    expect(msg.text).toContain('supabase/schema.sql');
    expect(msg.text).toContain('sessions.inputs_max_at');
  });
});
