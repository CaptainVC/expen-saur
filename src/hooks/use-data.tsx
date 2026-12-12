import * as React from "react"

import { monthsBetween, type MonthRange } from "@/lib/dates"
import { sampleFiles } from "@/lib/sample"
import { AuthError, PATHS, type BackendKind, type StorageBackend } from "@/lib/storage/backend"
import { decryptString } from "@/lib/storage/crypto"
import { DemoBackend } from "@/lib/storage/demo"
import { GitHubBackend } from "@/lib/storage/github"
import { LocalBackend } from "@/lib/storage/local"
import { loadBackendChoice, loadGitHubSettings, saveBackendChoice, type GitHubSettings } from "@/lib/storage/settings"
import { DataStore } from "@/lib/storage/store"
import { buildLookup, type Lookup } from "@/lib/taxonomy"
import type { AppConfig, Budget, Merchant, MerchantIconsFile, MonthFile, Transaction } from "@/lib/types"

export type Connection =
  | { status: "connecting" }
  | { status: "locked"; settings: GitHubSettings }
  | { status: "needs-setup"; store: DataStore }
  | { status: "ready"; store: DataStore }
  | { status: "error"; message: string }

type DataContextValue = {
  conn: Connection
  localDataDir: string | null
  /** Switch storage; for GitHub pass the plain token (already unlocked). */
  connect: (kind: BackendKind, token?: string) => Promise<void>
  unlock: (pin: string) => Promise<void>
  reload: () => Promise<void>
}

const DataContext = React.createContext<DataContextValue | null>(null)

async function openStore(backend: StorageBackend): Promise<Connection> {
  const store = new DataStore(backend)
  try {
    const hasConfig = await store.init()
    return hasConfig ? { status: "ready", store } : { status: "needs-setup", store }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return { status: "error", message: e instanceof AuthError ? message : `Could not load data from ${backend.description}: ${message}` }
  }
}

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [conn, setConn] = React.useState<Connection>({ status: "connecting" })
  const [localDataDir, setLocalDataDir] = React.useState<string | null>(null)
  const localDirRef = React.useRef<string | null>(null)

  const connect = React.useCallback(async (kind: BackendKind, token?: string) => {
    setConn({ status: "connecting" })
    let backend: StorageBackend
    if (kind === "local") {
      const dir = localDirRef.current ?? (await LocalBackend.probe())
      if (!dir) {
        setConn({ status: "error", message: "The local data folder is only available while running `npm run dev`." })
        return
      }
      backend = new LocalBackend(dir)
    } else if (kind === "github") {
      const settings = loadGitHubSettings()
      const plain = token ?? settings?.token
      if (!settings?.owner || !settings.repo) {
        setConn({ status: "error", message: "GitHub data repository is not configured yet." })
        return
      }
      if (!plain) {
        setConn(settings.encryptedToken ? { status: "locked", settings } : { status: "error", message: "No GitHub token saved yet." })
        return
      }
      backend = new GitHubBackend(settings, plain)
    } else backend = new DemoBackend(() => sampleFiles())
    saveBackendChoice(kind)
    setConn(await openStore(backend))
  }, [])

  const unlock = React.useCallback(
    async (pin: string) => {
      const settings = loadGitHubSettings()
      if (!settings?.encryptedToken) throw new Error("Nothing to unlock")
      let token: string
      try {
        token = await decryptString(settings.encryptedToken, pin)
      } catch {
        throw new Error("Wrong PIN")
      }
      await connect("github", token)
    },
    [connect]
  )

  React.useEffect(() => {
    let cancelled = false
    ;(async () => {
      const dir = await LocalBackend.probe()
      if (cancelled) return
      localDirRef.current = dir
      setLocalDataDir(dir)
      const saved = loadBackendChoice()
      const gh = loadGitHubSettings()
      const choice: BackendKind = saved === "local" && !dir ? (gh ? "github" : "demo") : (saved ?? (dir ? "local" : gh ? "github" : "demo"))
      await connect(choice)
    })()
    return () => {
      cancelled = true
    }
  }, [connect])

  const reload = React.useCallback(async () => {
    if (conn.status !== "ready" && conn.status !== "needs-setup") return
    const ok = await conn.store.refresh()
    setConn(ok ? { status: "ready", store: conn.store } : { status: "needs-setup", store: conn.store })
  }, [conn])

  const value = React.useMemo(() => ({ conn, localDataDir, connect, unlock, reload }), [conn, localDataDir, connect, unlock, reload])
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

export function useConnection() {
  const ctx = React.useContext(DataContext)
  if (!ctx) throw new Error("useConnection must be used inside DataProvider")
  return ctx
}

/** The store of a ready connection. Only call from components rendered when status is "ready". */
export function useStore(): DataStore {
  const { conn } = useConnection()
  if (conn.status !== "ready") throw new Error("Data is not ready")
  return conn.store
}

export type AppData = {
  store: DataStore
  config: AppConfig
  merchants: Merchant[]
  merchantIcons: Record<string, string>
  budgets: Budget[]
  lookup: Lookup
  saving: boolean
}

export function useAppData(): AppData {
  const store = useStore()
  const snap = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
  return React.useMemo(() => {
    void snap
    const config = store.get<AppConfig>(PATHS.config)!
    const merchants = store.get<{ merchants: Merchant[] }>(PATHS.merchants)?.merchants ?? []
    const merchantIcons = store.get<MerchantIconsFile>(PATHS.merchantIcons)?.icons ?? {}
    const budgets = store.get<{ budgets: Budget[] }>(PATHS.budgets)?.budgets ?? []
    return { store, config, merchants, merchantIcons, budgets, lookup: buildLookup(config, merchants, merchantIcons), saving: store.saving }
  }, [store, snap])
}

/** Transactions for a month range, loading month files on demand. */
export function useTransactions(range: MonthRange): { transactions: Transaction[]; loading: boolean; error: string | null } {
  const store = useStore()
  const snap = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
  const months = React.useMemo(() => monthsBetween(range.from, range.to), [range.from, range.to])
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    store.ensureMonths(months).then(
      () => setError(null),
      (e: unknown) => setError(e instanceof Error ? e.message : String(e))
    )
  }, [store, months])

  return React.useMemo(() => {
    void snap
    const transactions = months.flatMap((m) => store.get<MonthFile>(PATHS.month(m))?.transactions ?? [])
    const loading = !error && (months.some((m) => !store.isLoaded(PATHS.month(m))) || store.isLoading(months))
    return { transactions, loading, error }
  }, [store, months, snap, error])
}

/** Every month that has a file, for the "all time" merchant stats etc. */
export function useAllMonths(): string[] {
  const store = useStore()
  const snap = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
  return React.useMemo(() => {
    void snap
    return [...store.availableMonths].sort()
  }, [store, snap])
}
