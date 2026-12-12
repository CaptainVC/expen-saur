import { ConflictError, type StorageBackend, type Versioned } from "./backend"

const KEY = "expensaur.demo.v1"

type Files = Record<string, Versioned<unknown>>

/** Sample data kept in this browser only, so the hosted site is explorable without connecting anything. */
export class DemoBackend implements StorageBackend {
  readonly kind = "demo"
  readonly description = "Sample data in this browser"
  private files: Files
  private readonly persist: boolean

  constructor(seed: () => Record<string, unknown>, persist = true) {
    this.persist = persist
    const saved = persist ? localStorage.getItem(KEY) : null
    this.files = saved ? (JSON.parse(saved) as Files) : Object.fromEntries(Object.entries(seed()).map(([p, data]) => [p, { data, version: "1" }]))
    this.save()
  }

  static reset() {
    localStorage.removeItem(KEY)
  }

  private save() {
    if (this.persist) localStorage.setItem(KEY, JSON.stringify(this.files))
  }

  async read<T>(path: string): Promise<Versioned<T> | null> {
    const f = this.files[path]
    return f ? (structuredClone(f) as Versioned<T>) : null
  }

  async write<T>(path: string, data: T, version: string | null): Promise<string> {
    const current = this.files[path]?.version ?? null
    if (current !== version) throw new ConflictError()
    const next = String(Number(current ?? 0) + 1)
    this.files[path] = { data: structuredClone(data), version: next }
    this.save()
    return next
  }

  async list(dir: string): Promise<string[]> {
    const prefix = `${dir}/`
    return Object.keys(this.files)
      .filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes("/"))
      .map((p) => p.slice(prefix.length))
  }
}
