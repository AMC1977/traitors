import { FileStore } from './file';
import { SupabaseStore } from './supabase';
import { ConfigError } from './errors';
import type { ServerStore } from './types';

export { DuplicateKeyError, isDuplicateKeyError, ConfigError, isConfigError } from './errors';
export { FileStore } from './file';
export { SupabaseStore } from './supabase';
export * from './types';
export * from './schemaCheck';

export type StoreKind = 'supabase' | 'file';

export interface StoreConfig {
  kind: StoreKind;
  url?: string;
  key?: string;
  dir?: string;
}

/**
 * Resolves the store from the environment.
 * Supabase when a URL (SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL) and a server key
 * (SUPABASE_SERVICE_ROLE_KEY, else SUPABASE_SECRET_KEY) are present. Otherwise the
 * file store at TRAITORS_DATA_DIR ?? '.data'. In production (or on Vercel) without
 * Supabase and without an explicit TRAITORS_DATA_DIR, throws ConfigError, because
 * the deployed filesystem is read-only.
 */
export function resolveStoreConfig(env: NodeJS.ProcessEnv = process.env): StoreConfig {
  const url = env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY;
  if (url && key) return { kind: 'supabase', url, key };
  const explicitDir = env.TRAITORS_DATA_DIR;
  const deployed = !!env.VERCEL || env.NODE_ENV === 'production';
  if (deployed && (!explicitDir || env.VERCEL)) {
    const missing = [
      !url ? 'SUPABASE_URL' : null,
      !key ? 'SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY)' : null,
    ].filter(Boolean);
    throw new ConfigError(
      `Storage is not configured: set ${missing.join(' and ')} in the deployment environment. ` +
        'The file store cannot be used in production because the filesystem is read-only.',
    );
  }
  return { kind: 'file', dir: explicitDir || '.data' };
}

let memo: { key: string; store: ServerStore } | null = null;

/** Memoised store for the current environment (re-created if the env config changes, e.g. in tests). */
export function getStore(): ServerStore {
  const cfg = resolveStoreConfig();
  const key = cfg.kind === 'supabase' ? `supabase|${cfg.url}|${cfg.key}` : `file|${cfg.dir}`;
  if (memo && memo.key === key) return memo.store;
  const store: ServerStore = cfg.kind === 'supabase' ? new SupabaseStore(cfg.url!, cfg.key!) : new FileStore(cfg.dir!);
  memo = { key, store };
  return store;
}
