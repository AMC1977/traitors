/** Thrown by Store.createSession when the id, join code or screen token already exists. */
export class DuplicateKeyError extends Error {
  constructor(message = 'Duplicate key') {
    super(message);
    this.name = 'DuplicateKeyError';
  }
}

export function isDuplicateKeyError(e: unknown): boolean {
  return e instanceof Error && e.name === 'DuplicateKeyError';
}

/** Thrown when the server is missing required environment configuration. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export function isConfigError(e: unknown): e is ConfigError {
  return e instanceof Error && e.name === 'ConfigError';
}
