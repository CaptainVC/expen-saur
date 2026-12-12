import { defaultConfig, emptyBudgets, emptyMerchantIcons, emptyMerchants } from "../defaults"
import type { AppConfig, BudgetsFile, MerchantIconsFile, MerchantsFile, MonthFile } from "../types"
import { PATHS, updateDoc, type StorageBackend, type Versioned } from "./backend"

type Mutation = { id: number; apply: (doc: unknown) => unknown }

type Doc = {
  base: Versioned<unknown> | null
  pending: Mutation[]
  /** Serialises writes to the same file so we never race ourselves. */
  chain: Promise<unknown>
}

export type StoreError = { message: string; at: number }

export const emptyMonth = (month: string): MonthFile => ({ version: 1, month, transactions: [] })

export function emptyFor(path: string): () => unknown {
  if (path === PATHS.config) return defaultConfig
  if (path === PATHS.merchants) return emptyMerchants
  if (path === PATHS.merchantIcons) return emptyMerchantIcons
  if (path === PATHS.budgets) return emptyBudgets
  const m = /^transactions\/(\d{4}-\d{2})\.json$/.exec(path)
  if (m) return () => emptyMonth(m[1])
  throw new Error(`No empty template for ${path}`)
}

/**
 * Holds the loaded data files and applies edits optimistically: the UI sees a change at once,
 * while writes are queued per file and retried on conflicts. Framework-agnostic; React binds via subscribe().
 */
export class DataStore {
  readonly backend: StorageBackend
  private docs = new Map<string, Doc>()
  private loading = new Map<string, Promise<void>>()
  private listeners = new Set<() => void>()
  private seq = 0
  private snapshot = 0
  private inflight = 0
  availableMonths = new Set<string>()
  error: StoreError | null = null

  constructor(backend: StorageBackend) {
    this.backend = backend
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  getSnapshot = () => this.snapshot

  private emit() {
    this.snapshot++
    for (const fn of this.listeners) fn()
  }

  get saving() {
    return this.inflight > 0
  }

  /** Loads config/merchants/merchant-icons/budgets and the month index. Returns false when config.json is missing. */
  async init(): Promise<boolean> {
    const [config, merchants, merchantIcons, budgets, months] = await Promise.all([
      this.backend.read<AppConfig>(PATHS.config),
      this.backend.read<MerchantsFile>(PATHS.merchants),
      this.backend.read<MerchantIconsFile>(PATHS.merchantIcons),
      this.backend.read<BudgetsFile>(PATHS.budgets),
      this.backend.list(PATHS.monthsDir),
    ])
    this.setBase(PATHS.config, config)
    this.setBase(PATHS.merchants, merchants ?? { data: emptyMerchants(), version: null })
    this.setBase(PATHS.merchantIcons, merchantIcons ?? { data: emptyMerchantIcons(), version: null })
    this.setBase(PATHS.budgets, budgets ?? { data: emptyBudgets(), version: null })
    this.availableMonths = new Set(months.map((n) => n.replace(/\.json$/, "")).filter((m) => /^\d{4}-\d{2}$/.test(m)))
    this.emit()
    return config !== null
  }

  private setBase(path: string, base: Versioned<unknown> | null) {
    const doc = this.docs.get(path)
    if (doc) doc.base = base
    else this.docs.set(path, { base, pending: [], chain: Promise.resolve() })
  }

  /** Current view of a file: last saved state with not-yet-saved edits applied on top. */
  get<T>(path: string): T | undefined {
    const doc = this.docs.get(path)
    if (!doc) return undefined
    let data = doc.base?.data
    if (data === undefined && doc.pending.length) data = emptyFor(path)()
    for (const m of doc.pending) data = m.apply(structuredClone(data))
    return data as T | undefined
  }

  isLoaded(path: string) {
    return this.docs.has(path)
  }

  /** Loads month files not yet in memory. Months with no file are treated as empty. */
  async ensureMonths(months: string[]): Promise<void> {
    const work = months.map((m) => {
      const path = PATHS.month(m)
      if (this.docs.has(path)) return Promise.resolve()
      if (!this.availableMonths.has(m)) {
        this.setBase(path, null)
        return Promise.resolve()
      }
      let p = this.loading.get(path)
      if (!p) {
        p = this.backend
          .read<MonthFile>(path)
          .then((v) => {
            this.setBase(path, v)
            this.emit()
          })
          .finally(() => this.loading.delete(path))
        this.loading.set(path, p)
      }
      return p
    })
    await Promise.all(work)
    if (work.length) this.emit()
  }

  isLoading(months: string[]) {
    return months.some((m) => this.loading.has(PATHS.month(m)))
  }

  /** Optimistically applies `apply`, then persists it. Resolves once saved; rejects (and rolls back) on failure. */
  mutate<T>(path: string, apply: (doc: T) => T, message: string): Promise<void> {
    if (!this.docs.has(path)) this.setBase(path, null)
    const doc = this.docs.get(path)!
    const mutation: Mutation = { id: ++this.seq, apply: apply as (d: unknown) => unknown }
    doc.pending.push(mutation)
    this.inflight++
    const m = /^transactions\/(\d{4}-\d{2})\.json$/.exec(path)
    if (m) this.availableMonths.add(m[1])
    this.emit()

    const run = doc.chain.then(async () => {
      try {
        doc.base = await updateDoc(this.backend, path, doc.base, mutation.apply, emptyFor(path), message)
      } catch (e) {
        this.error = { message: e instanceof Error ? e.message : String(e), at: Date.now() }
        throw e
      } finally {
        doc.pending = doc.pending.filter((p) => p.id !== mutation.id)
        this.inflight--
        this.emit()
      }
    })
    doc.chain = run.catch(() => undefined)
    return run
  }

  clearError() {
    this.error = null
    this.emit()
  }

  /** Drops cached files so the next read fetches fresh copies (e.g. after editing on another device). */
  async refresh(): Promise<boolean> {
    const loadedMonths = [...this.docs.keys()].filter((p) => p.startsWith(`${PATHS.monthsDir}/`)).map((p) => p.slice(13, 20))
    for (const key of [...this.docs.keys()]) if (!this.docs.get(key)!.pending.length) this.docs.delete(key)
    const ok = await this.init()
    await this.ensureMonths(loadedMonths)
    return ok
  }
}
