import { ConflictError, type StorageBackend, type Versioned } from "./backend"

const base = () => `${import.meta.env.BASE_URL}__data/`

/** Reads/writes the gitignored data/ folder through the dev server (only exists under `npm run dev`). */
export class LocalBackend implements StorageBackend {
  readonly kind = "local"
  readonly description: string

  constructor(dataDir: string) {
    this.description = dataDir
  }

  static async probe(): Promise<string | null> {
    // The data API only exists on the dev server; skip the request on the hosted site.
    if (!import.meta.env.DEV) return null
    try {
      const res = await fetch(`${base()}ping`, { cache: "no-store" })
      if (!res.ok || !res.headers.get("content-type")?.includes("json")) return null
      const body = (await res.json()) as { dataDir?: string }
      return body.dataDir ?? null
    } catch {
      return null
    }
  }

  async read<T>(path: string): Promise<Versioned<T> | null> {
    const res = await fetch(`${base()}file?path=${encodeURIComponent(path)}`, { cache: "no-store" })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`Local read failed (${res.status}): ${await res.text()}`)
    return (await res.json()) as Versioned<T>
  }

  async write<T>(path: string, data: T, version: string | null): Promise<string> {
    const res = await fetch(`${base()}file?path=${encodeURIComponent(path)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data, version }),
    })
    if (res.status === 409) throw new ConflictError()
    if (!res.ok) throw new Error(`Local write failed (${res.status}): ${await res.text()}`)
    return ((await res.json()) as { version: string }).version
  }

  async list(dir: string): Promise<string[]> {
    const res = await fetch(`${base()}list?dir=${encodeURIComponent(dir)}`, { cache: "no-store" })
    if (!res.ok) throw new Error(`Local list failed (${res.status})`)
    return (await res.json()) as string[]
  }
}
