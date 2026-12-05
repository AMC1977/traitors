import type { CoachMessage } from '@/lib/types';
import type { SchemaReport, ServerStore } from '@/lib/store';

/** Re-check at most once a minute per server instance: the console polls every second. */
const CHECK_EVERY_MS = 60_000;
let cached: { store: ServerStore; at: number; report: SchemaReport } | null = null;

export async function schemaReport(store: ServerStore, now: number = Date.now()): Promise<SchemaReport> {
  if (cached && cached.store === store && now - cached.at < CHECK_EVERY_MS) return cached.report;
  let report: SchemaReport;
  try {
    report = await store.checkSchema();
  } catch (e) {
    report = { ok: false, missing: [], note: `Could not check the database: ${(e as Error).message}` };
  }
  cached = { store, at: now, report };
  return report;
}

export function resetSchemaReport(): void {
  cached = null;
}

/** The coach message for a database that is behind the code, or null. */
export function schemaMessage(report: SchemaReport): CoachMessage | null {
  if (report.ok) return null;
  const parts: string[] = [];
  if (report.missing.length > 0) parts.push(`Missing: ${report.missing.join(', ')}.`);
  if (report.note) parts.push(report.note);
  return {
    id: 'database',
    severity: 'problem',
    text: `Your database needs updating before you play, or answers and votes may fail. In Supabase, open the SQL Editor, paste the whole of supabase/schema.sql and press Run (it is safe to run again). ${parts.join(' ')}`,
    dismissable: false,
    actions: [],
  };
}
