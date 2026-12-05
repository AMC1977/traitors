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
