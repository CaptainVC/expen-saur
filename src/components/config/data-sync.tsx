import * as React from "react"
import { CheckCircle2Icon, DownloadIcon, ExternalLinkIcon, FolderIcon, GitBranchIcon, LockIcon, RefreshCwIcon, ShieldCheckIcon, SparklesIcon, UploadIcon } from "lucide-react"

import { FormField, SectionHeader, TextInput } from "@/components/common"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { useConnection } from "@/hooks/use-data"
import { exportAll, initializeData } from "@/lib/storage/actions"
import { PATHS, type BackendKind } from "@/lib/storage/backend"
import { encryptString } from "@/lib/storage/crypto"
import { DemoBackend } from "@/lib/storage/demo"
import { GitHubBackend } from "@/lib/storage/github"
import { clearGitHubSettings, defaultGitHubTarget, loadGitHubSettings, saveGitHubSettings } from "@/lib/storage/settings"
import type { DataStore } from "@/lib/storage/store"

const KIND_LABEL: Record<BackendKind, string> = { github: "GitHub private repo", local: "Local data folder", demo: "Demo (sample data)" }

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }))
  const a = Object.assign(document.createElement("a"), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function GitHubConnect({ onDone }: { onDone: () => void }) {
  const { connect } = useConnection()
  const saved = loadGitHubSettings()
  const fallback = defaultGitHubTarget()
  const [repo, setRepo] = React.useState(saved ? `${saved.owner}/${saved.repo}` : fallback.owner ? `${fallback.owner}/${fallback.repo}` : "")
  const [branch, setBranch] = React.useState(saved?.branch ?? "main")
  const [token, setToken] = React.useState("")
  const [usePin, setUsePin] = React.useState(!!saved?.encryptedToken)
  const [pin, setPin] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const submit = async () => {
    setError(null)
    const [owner, name] = repo.trim().split("/")
    if (!owner || !name) return setError("Enter the repository as owner/name")
    if (!token.trim()) return setError("Paste your fine-grained token")
    if (usePin && pin.length < 4) return setError("PIN must be at least 4 characters")
    setBusy(true)
    try {
      const target = { owner, repo: name, branch: branch.trim() || "main" }
      const info = await new GitHubBackend(target, token.trim()).checkAccess()
      if (!info.private) throw new Error("That repository is public. Your data must live in a private repository.")
      saveGitHubSettings({ ...target, ...(usePin ? { encryptedToken: await encryptString(token.trim(), pin) } : { token: token.trim() }) })
      await connect("github", token.trim())
      setToken("")
      setPin("")
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
        <FormField label="Private data repository">
          <TextInput placeholder="owner/expen-saur-data" autoCapitalize="none" autoCorrect="off" value={repo} onChange={(e) => setRepo(e.target.value)} />
        </FormField>
        <FormField label="Branch">
          <TextInput autoCapitalize="none" value={branch} onChange={(e) => setBranch(e.target.value)} />
        </FormField>
      </div>
      <FormField
        label="Fine-grained personal access token"
        hint={
          <a className="inline-flex items-center gap-1 underline" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">
            Create one <ExternalLinkIcon className="size-3" />
          </a>
        }
      >
        <TextInput type="password" autoComplete="off" placeholder="github_pat_…" value={token} onChange={(e) => setToken(e.target.value)} />
      </FormField>
      <ol className="list-decimal space-y-0.5 pl-5 text-xs text-muted-foreground">
        <li>Repository access: “Only select repositories” → your data repo.</li>
        <li>Permissions → Repository → Contents: “Read and write”. Nothing else.</li>
        <li>Pick an expiry (e.g. 1 year); you'll just paste a new one when it expires.</li>
      </ol>
      <label className="flex items-center justify-between gap-3 text-sm">
        <span>
          Lock with a PIN <span className="block text-xs text-muted-foreground">Token is stored encrypted; you enter the PIN each time the app opens.</span>
        </span>
        <Switch checked={usePin} onCheckedChange={(v: boolean) => setUsePin(v)} />
      </label>
      {usePin && (
        <FormField label="PIN">
          <TextInput type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={(e) => setPin(e.target.value)} />
        </FormField>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={busy} className="justify-self-start">
        {busy ? "Connecting…" : "Connect"}
      </Button>
    </form>
  )
}

function Backup({ store }: { store: DataStore }) {
  const [msg, setMsg] = React.useState<string | null>(null)
  const fileRef = React.useRef<HTMLInputElement>(null)

  const importFile = async (file: File) => {
    try {
      const data = JSON.parse(await file.text()) as Awaited<ReturnType<typeof exportAll>>
      if (!data.config?.types) throw new Error("Not an expen-saur backup file")
      const months = Object.entries(data.months ?? {})
      if (!confirm(`Replace config, ${data.merchants?.merchants.length ?? 0} merchants, budgets and ${months.length} month files in ${store.backend.description}?`)) return
      const writes = [
        store.mutate(PATHS.config, () => data.config, "Import config"),
        data.merchants && store.mutate(PATHS.merchants, () => data.merchants, "Import merchants"),
        data.budgets && store.mutate(PATHS.budgets, () => data.budgets, "Import budgets"),
      ]
      // Month files one after another keeps GitHub commits in order and under rate limits.
      for (const [m, doc] of months) if (doc) await store.mutate(PATHS.month(m), () => doc, `Import ${m}`)
      await Promise.all(writes)
      setMsg(`Imported ${months.length} months.`)
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Backup</CardTitle>
        <CardDescription>Download everything as one JSON file, or restore one (e.g. to move from demo/local to GitHub).</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={async () => download(`backup-expen-saur-${new Date().toISOString().slice(0, 10)}.json`, await exportAll(store))}>
          <DownloadIcon /> Export
        </Button>
        <Button variant="outline" onClick={() => fileRef.current?.click()}>
          <UploadIcon /> Import
        </Button>
        <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && void importFile(e.target.files[0])} />
        {msg && <span className="text-sm text-muted-foreground">{msg}</span>}
      </CardContent>
    </Card>
  )
}

/** Storage status and switching. Works before data is loaded, so it doubles as the first-run screen. */
export function DataSync() {
  const { conn, connect, reload, localDataDir } = useConnection()
  const [showGitHub, setShowGitHub] = React.useState(false)
  const store = conn.status === "ready" || conn.status === "needs-setup" ? conn.store : null
  const current = store?.backend.kind
  const gh = loadGitHubSettings()

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader title="Data & sync" description="Where your config, merchants, budgets and monthly transaction files are stored." />

      {store && (
        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              <CheckCircle2Icon className="size-4 text-positive" /> {KIND_LABEL[store.backend.kind]}
              {store.saving && <Badge variant="secondary">saving…</Badge>}
            </CardTitle>
            <CardDescription className="break-all">{store.backend.description}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => void reload()}>
              <RefreshCwIcon /> Refresh from storage
            </Button>
            {conn.status === "needs-setup" && (
              <Button size="sm" onClick={() => void initializeData(store).then(reload)}>
                <SparklesIcon /> Initialize with starter categories
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-3 lg:grid-cols-3">
        <Card size="sm" className={current === "github" ? "ring-2 ring-primary/60" : ""}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <GitBranchIcon className="size-4" /> GitHub private repo
            </CardTitle>
            <CardDescription>Syncs across your phone and laptop. Each change is a commit in your private repo.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {gh && !showGitHub && (
              <p className="text-sm">
                {gh.owner}/{gh.repo} {gh.encryptedToken && <LockIcon className="inline size-3.5" />}
              </p>
            )}
            {showGitHub || !gh ? (
              <GitHubConnect onDone={() => setShowGitHub(false)} />
            ) : (
              <div className="flex flex-wrap gap-2">
                {current !== "github" && (
                  <Button size="sm" onClick={() => void connect("github")}>
                    Use
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => setShowGitHub(true)}>
                  Change token / PIN
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    clearGitHubSettings()
                    void connect(localDataDir ? "local" : "demo")
                  }}
                >
                  Forget on this device
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card size="sm" className={current === "local" ? "ring-2 ring-primary/60" : ""}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FolderIcon className="size-4" /> Local data folder
            </CardTitle>
            <CardDescription>The gitignored data/ folder, served by `npm run dev`. No token needed.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {localDataDir ? (
              <>
                <p className="text-xs break-all text-muted-foreground">{localDataDir}</p>
                {current !== "local" && (
                  <Button size="sm" className="self-start" onClick={() => void connect("local")}>
                    Use
                  </Button>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Only available when running locally.</p>
            )}
          </CardContent>
        </Card>

        <Card size="sm" className={current === "demo" ? "ring-2 ring-primary/60" : ""}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <SparklesIcon className="size-4" /> Demo
            </CardTitle>
            <CardDescription>Made-up sample data kept in this browser. Safe to play with.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {current !== "demo" && (
              <Button size="sm" variant="outline" onClick={() => void connect("demo")}>
                Use demo
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                DemoBackend.reset()
                if (current === "demo") void connect("demo")
              }}
            >
              Reset demo data
            </Button>
          </CardContent>
        </Card>
      </div>

      {store && conn.status === "ready" && <Backup store={store} />}

      <Card size="sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheckIcon className="size-4" /> Privacy
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-1.5 text-sm text-muted-foreground">
          <p>This site has no server, analytics or third-party scripts; it only talks to api.github.com.</p>
          <p>The token is limited to your one private data repo and lives only in this browser. Revoke it anytime in GitHub settings.</p>
          <p>Nothing personal is in the app's public code repository.</p>
        </CardContent>
      </Card>
    </div>
  )
}
