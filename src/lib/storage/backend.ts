export type BackendKind = "github" | "local" | "demo"

export type Versioned<T> = { data: T; version: string | null }

/** A tiny file store: JSON documents addressed by relative path, with optimistic concurrency. */
export interface StorageBackend {
  readonly kind: BackendKind
  /** Where the data lives, for display. */
  readonly description: string
  read<T>(path: string): Promise<Versioned<T> | null>
  /** Writes when `version` still matches the stored file (null = must not exist yet). Returns the new version. */
  write<T>(path: string, data: T, version: string | null, message: string): Promise<string>
  /** JSON file names directly inside `dir`. */
  list(dir: string): Promise<string[]>
}

/** The file changed since it was read (edited on another device). */
export class ConflictError extends Error {
  constructor(message = "The file was changed elsewhere") {
    super(message)
    this.name = "ConflictError"
  }
}

export class AuthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "AuthError"
  }
}

/**
 * Read-modify-write that survives concurrent edits: on a version conflict the latest file is
 * re-read and the same mutation re-applied, so edits from another device are never overwritten.
 */
export async function updateDoc<T>(
  backend: StorageBackend,
  path: string,
  cached: Versioned<T> | null,
  mutate: (doc: T) => T,
  empty: () => T,
  message: string,
  maxAttempts = 4
): Promise<Versioned<T>> {
  let current = cached ?? (await backend.read<T>(path)) ?? { data: empty(), version: null }
  for (let attempt = 1; ; attempt++) {
    const next = mutate(structuredClone(current.data))
    try {
      const version = await backend.write(path, next, current.version, message)
      return { data: next, version }
    } catch (e) {
      if (!(e instanceof ConflictError) || attempt >= maxAttempts) throw e
      current = (await backend.read<T>(path)) ?? { data: empty(), version: null }
    }
  }
}

export const PATHS = {
  config: "config.json",
  merchants: "merchants.json",
  merchantIcons: "merchant-icons.json",
  budgets: "budgets.json",
  monthsDir: "transactions",
  month: (ym: string) => `transactions/${ym}.json`,
} as const
