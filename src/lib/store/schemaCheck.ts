/**
 * What the code needs from the Supabase database (supabase/schema.sql). Kept next to the code
 * so a deploy that needs new SQL is caught by the console before a game, not during one.
 */

/** Every column the server reads or writes, by table (including those used inside the SQL functions). */
export const EXPECTED_COLUMNS: Record<string, string[]> = {
  sessions: [
    'id',
    'join_code',
    'screen_token',
    'version',
    'state',
    'updated_at',
    'rev',
    'wake_at',
    'summary',
    'screen_seen_at',
    'inputs_rev',
    'inputs_max_at',
  ],
  player_tokens: ['token', 'session_id', 'player_id', 'device_id', 'last_seen_at', 'state_version'],
  player_inputs: ['session_id', 'player_id', 'kind', 'key', 'value', 'at', 'seq'],
  question_sets: ['id', 'name', 'questions', 'updated_at', 'meta'],
  question_usage: ['question_id', 'last_used_at', 'uses'],
};

/** Every SQL function the server calls. */
export const EXPECTED_FUNCTIONS = [
  'sync_player_tokens',
  'submit_player_input',
  'delete_player_inputs',
  'submit_player_input_ordered',
  'submit_player_input_capped',
];

/** The read-only helper in schema.sql that reports which functions are missing. */
export const SCHEMA_CHECK_FUNCTION = 'traitors_schema_check';

export interface SchemaReport {
  /** True when nothing the code needs is missing. */
  ok: boolean;
  /** e.g. "sessions.inputs_max_at", "function submit_player_input_capped". */
  missing: string[];
  /** Set when the check itself could not run fully (for example the helper is not installed). */
  note: string | null;
}
