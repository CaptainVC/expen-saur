import * as React from "react"
import { cn } from "cn"
import { CloudIcon, FolderIcon, LayoutDashboardIcon, LockIcon, MoonIcon, PlusIcon, ReceiptTextIcon, RefreshCwIcon, SettingsIcon, SparklesIcon, StoreIcon, SunIcon, WalletIcon, XIcon } from "lucide-react"

import { DataSync } from "@/components/config/data-sync"
import { TextInput } from "@/components/common"
import { BudgetTab } from "@/components/tabs/budget"
import { ConfigurationTab } from "@/components/tabs/configuration"
import { DashboardTab } from "@/components/tabs/dashboard"
import { MerchantsTab } from "@/components/tabs/merchants"
import { TransactionsTab } from "@/components/tabs/transactions"
import { useTheme } from "@/components/theme-provider"
import { TxnEditorProvider, useTxnEditor } from "@/components/txn-editor"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { DataProvider, useConnection } from "@/hooks/use-data"
import { NavContext, routeHref, useRoute, type Tab } from "@/hooks/use-route"
import type { DataStore } from "@/lib/storage/store"

const NAV: { tab: Tab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { tab: "dashboard", label: "Dashboard", icon: LayoutDashboardIcon },
  { tab: "transactions", label: "Transactions", icon: ReceiptTextIcon },
  { tab: "budget", label: "Budget", icon: WalletIcon },
  { tab: "merchants", label: "Merchants", icon: StoreIcon },
  { tab: "configuration", label: "Configure", icon: SettingsIcon },
]

function Logo({ className }: { className?: string }) {
  return <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className={className} />
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  const isDark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches)
  return (
    <Button variant="ghost" size="icon" aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"} onClick={() => setTheme(isDark ? "light" : "dark")}>
      {isDark ? <SunIcon /> : <MoonIcon />}
    </Button>
  )
}

function useStoreState(store: DataStore | null) {
  const noop = React.useCallback(() => () => {}, [])
  const zero = React.useCallback(() => 0, [])
  React.useSyncExternalStore(store?.subscribe ?? noop, store?.getSnapshot ?? zero)
  return store
}

function StorageBadge({ store }: { store: DataStore | null }) {
  useStoreState(store)
  if (!store) return null
  const Icon = store.backend.kind === "github" ? CloudIcon : store.backend.kind === "local" ? FolderIcon : SparklesIcon
  return (
    <a href={routeHref("configuration", "data")} className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs", store.backend.kind === "demo" ? "border-tax/50 text-tax" : "text-muted-foreground")} title={store.backend.description}>
      {store.saving ? <RefreshCwIcon className="size-3.5 animate-spin" /> : <Icon className="size-3.5" />}
      <span className="hidden sm:inline">{store.saving ? "Saving…" : store.backend.kind === "github" ? "Synced" : store.backend.kind === "local" ? "Local" : "Demo"}</span>
    </a>
  )
}

function Header({ tab, store, showNav }: { tab: Tab; store: DataStore | null; showNav: boolean }) {
  const { reload } = useConnection()
  return (
    <header className="sticky top-0 z-30 border-b bg-background/85 pt-[env(safe-area-inset-top)] backdrop-blur supports-backdrop-filter:bg-background/70">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4">
        <Logo className="size-8 shrink-0" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold tracking-tight">Expen-saur</h1>
        </div>
        {showNav && (
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {NAV.map(({ tab: t, label, icon: Icon }) => (
              <a key={t} href={routeHref(t)} aria-current={tab === t ? "page" : undefined} className={cn("flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium", tab === t ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}>
                <Icon className="size-4" /> {label}
              </a>
            ))}
          </nav>
        )}
        <StorageBadge store={store} />
        {store && (
          <Button variant="ghost" size="icon" aria-label="Refresh data" onClick={() => void reload()}>
            <RefreshCwIcon />
          </Button>
        )}
        <ThemeToggle />
      </div>
    </header>
  )
}

function BottomNav({ tab }: { tab: Tab }) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" aria-label="Main">
      <div className="grid grid-cols-5">
        {NAV.map(({ tab: t, label, icon: Icon }) => (
          <a key={t} href={routeHref(t)} aria-current={tab === t ? "page" : undefined} className={cn("flex flex-col items-center gap-0.5 py-2 text-[11px]", tab === t ? "text-foreground" : "text-muted-foreground")}>
            <Icon className="size-5" />
            {label}
          </a>
        ))}
      </div>
    </nav>
  )
}

function AddButton() {
  const editor = useTxnEditor()
  return (
    <Button size="icon-lg" aria-label="Add transaction" className="fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 size-14 rounded-full shadow-lg md:right-8 md:bottom-8" onClick={() => editor.open()}>
      <PlusIcon className="size-6" />
    </Button>
  )
}

function StoreErrorBanner({ store }: { store: DataStore }) {
  useStoreState(store)
  if (!store.error) return null
  return (
    <Alert variant="destructive">
      <AlertTitle>Couldn't save a change</AlertTitle>
      <AlertDescription>{store.error.message}. The change was rolled back; try again or refresh.</AlertDescription>
      <AlertAction>
        <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={() => store.clearError()}>
          <XIcon />
        </Button>
      </AlertAction>
    </Alert>
  )
}

function PinScreen() {
  const { unlock, connect } = useConnection()
  const [pin, setPin] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <form
        className="flex w-full max-w-xs flex-col items-center gap-4 text-center"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          try {
            await unlock(pin)
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err))
            setBusy(false)
          }
        }}
      >
        <Logo className="size-14" />
        <div>
          <h1 className="flex items-center justify-center gap-2 text-lg font-semibold">
            <LockIcon className="size-4" /> Enter PIN
          </h1>
          <p className="text-sm text-muted-foreground">Unlocks your GitHub token on this device.</p>
        </div>
        <TextInput type="password" inputMode="numeric" autoFocus autoComplete="current-password" className="text-center text-lg" value={pin} onChange={(e) => setPin(e.target.value)} />
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy || !pin}>
          {busy ? "Unlocking…" : "Unlock"}
        </Button>
        <Button type="button" variant="link" size="sm" onClick={() => void connect("demo")}>
          Open demo instead
        </Button>
      </form>
    </div>
  )
}

function Main() {
  const { conn } = useConnection()
  const [route, navigate] = useRoute()

  if (conn.status === "connecting")
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-3 text-muted-foreground">
        <Logo className="size-14 animate-pulse" />
        <p className="text-sm">Loading your data…</p>
      </div>
    )
  if (conn.status === "locked") return <PinScreen />

  const store = conn.status === "ready" || conn.status === "needs-setup" ? conn.store : null

  if (conn.status !== "ready")
    return (
      <NavContext.Provider value={navigate}>
        <Header tab="configuration" store={store} showNav={false} />
        <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6">
          {conn.status === "error" ? (
            <Alert variant="destructive">
              <AlertTitle>Can't open your data</AlertTitle>
              <AlertDescription>{conn.message}</AlertDescription>
            </Alert>
          ) : (
            <Alert>
              <AlertTitle>No data here yet</AlertTitle>
              <AlertDescription>{store?.backend.description} has no config.json. Initialize it with the starter categories below, or import a backup.</AlertDescription>
            </Alert>
          )}
          <DataSync />
        </main>
      </NavContext.Provider>
    )

  return (
    <NavContext.Provider value={navigate}>
      <TxnEditorProvider>
        <Header tab={route.tab} store={conn.store} showNav />
        <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 pt-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-12">
          <StoreErrorBanner store={conn.store} />
          {conn.store.backend.kind === "demo" && route.tab !== "configuration" && (
            <Alert>
              <SparklesIcon />
              <AlertTitle>You're looking at made-up sample data</AlertTitle>
              <AlertDescription>
                Connect your private data repo in{" "}
                <a className="underline" href={routeHref("configuration", "data")}>
                  Configure → Data &amp; sync
                </a>
                .
              </AlertDescription>
            </Alert>
          )}
          {route.tab === "dashboard" && <DashboardTab route={route} />}
          {route.tab === "transactions" && <TransactionsTab route={route} />}
          {route.tab === "budget" && <BudgetTab route={route} />}
          {route.tab === "merchants" && <MerchantsTab />}
          {route.tab === "configuration" && <ConfigurationTab route={route} />}
        </main>
        <AddButton />
        <BottomNav tab={route.tab} />
      </TxnEditorProvider>
    </NavContext.Provider>
  )
}

export function App() {
  return (
    <DataProvider>
      <Main />
    </DataProvider>
  )
}

export default App
