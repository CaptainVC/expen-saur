import * as React from "react"
import { cn } from "cn"
import { ArchiveIcon, ArrowDownToLineIcon, ImagePlusIcon, ListIcon, MergeIcon, PencilIcon, PlusIcon, SearchIcon, SparklesIcon, Trash2Icon } from "lucide-react"

import { ConfirmButton, EmptyState, FormField, NativeSelect, SectionHeader, Sheet, TextInput } from "@/components/common"
import { MerchantAvatar, resizeImageToDataUri } from "@/components/merchant-avatar"
import { SourceOptions } from "@/components/transaction-form"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { useAppData, useTransactions } from "@/hooks/use-data"
import { useNavigate } from "@/hooks/use-route"
import { presetRange } from "@/lib/dates"
import { formatDay, formatMoney } from "@/lib/format"
import { slugId } from "@/lib/ids"
import { merchantStats, repeatPayees } from "@/lib/merchants"
import { demoteMerchantToOneOff, mergeMerchant, promotePayeeToMerchant, setMerchantIcon, updateMerchants } from "@/lib/storage/actions"
import { activeItems, categoryName, subcategoriesFor, subcategoryName } from "@/lib/taxonomy"
import type { Merchant } from "@/lib/types"

type MerchantFormProps = { open: boolean; onClose: () => void; initial?: Merchant; usage: number }

function MerchantForm(props: MerchantFormProps) {
  return props.open ? <MerchantFormBody {...props} /> : null
}

function MerchantFormBody({ open, onClose, initial, usage }: MerchantFormProps) {
  const { store, config, merchants, merchantIcons } = useAppData()
  const [m, setM] = React.useState<Merchant>(() => initial ?? { id: "", name: "" })
  const [aliases, setAliases] = React.useState(initial?.aliases?.join(", ") ?? "")
  const initialIcon = initial ? (merchantIcons[initial.id] ?? null) : null
  const [iconDraft, setIconDraft] = React.useState<string | null>(initialIcon)
  const [iconDirty, setIconDirty] = React.useState(false)
  const [mergeTargetId, setMergeTargetId] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const fileRef = React.useRef<HTMLInputElement>(null)

  const mergeTargets = React.useMemo(
    () =>
      initial
        ? merchants
            .filter((x) => x.id !== initial.id && !x.archived)
            .slice()
            .sort((a, b) => a.name.localeCompare(b.name))
        : [],
    [merchants, initial]
  )
  const mergeTarget = mergeTargets.find((x) => x.id === mergeTargetId)

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    try {
      const dataUri = await resizeImageToDataUri(file, 64)
      setIconDraft(dataUri)
      setIconDirty(true)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load image")
    }
  }

  const save = () => {
    const name = m.name.trim()
    if (!name) return setError("Name is required")
    if (merchants.some((x) => x.id !== initial?.id && x.name.toLowerCase() === name.toLowerCase())) return setError("A merchant with this name already exists")
    const next: Merchant = { ...m, name, id: initial?.id ?? slugId(name, merchants.map((x) => x.id)) }
    const list = aliases
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean)
    if (list.length) next.aliases = list
    else delete next.aliases
    for (const k of ["categoryId", "subcategoryId", "sourceId", "notes"] as const) if (!next[k]) delete next[k]
    if (!next.archived) delete next.archived
    void updateMerchants(store, (f) => ({ ...f, merchants: initial ? f.merchants.map((x) => (x.id === next.id ? next : x)) : [...f.merchants, next] }), `${initial ? "update" : "add"} ${name}`).catch(() => {})
    if (iconDirty) void setMerchantIcon(store, next.id, iconDraft, name).catch(() => {})
    onClose()
  }

  const category = m.categoryId ? config.categories.find((c) => c.id === m.categoryId) : undefined

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={initial ? "Edit merchant" : "New merchant"}
      footer={
        <>
          {initial && usage === 0 && (
            <ConfirmButton
              className="mr-auto"
              onConfirm={() => {
                void updateMerchants(store, (f) => ({ ...f, merchants: f.merchants.filter((x) => x.id !== initial.id) }), `delete ${initial.name}`).catch(() => {})
                if (merchantIcons[initial.id]) void setMerchantIcon(store, initial.id, null, initial.name).catch(() => {})
                onClose()
              }}
            >
              Delete
            </ConfirmButton>
          )}
          <Button onClick={save}>Save</Button>
        </>
      }
    >
      <div className="grid gap-4">
        <FormField label="Logo" hint="Stored privately in merchant-icons.json (resized to 64×64 PNG).">
          <div className="flex items-center gap-3">
            <MerchantAvatar merchantId={initial?.id} name={m.name || "?"} src={iconDraft} size="lg" />
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                <ImagePlusIcon className="size-3.5" /> {iconDraft ? "Change logo" : "Upload logo"}
              </Button>
              {iconDraft && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setIconDraft(null)
                    setIconDirty(true)
                  }}
                >
                  <Trash2Icon className="size-3.5" /> Remove
                </Button>
              )}
            </div>
          </div>
        </FormField>
        <FormField label="Name">
          <TextInput value={m.name} onChange={(e) => setM({ ...m, name: e.target.value })} />
        </FormField>
        <FormField label="Aliases" hint="Comma separated. Short forms or bank-statement names that should match this merchant.">
          <TextInput value={aliases} placeholder="e.g. CC, Corner Cafe Pvt Ltd" onChange={(e) => setAliases(e.target.value)} />
        </FormField>
        <p className="text-xs text-muted-foreground">Defaults are filled in automatically when you pick this merchant on a transaction.</p>
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Default category">
            <NativeSelect value={m.categoryId ?? ""} onChange={(e) => setM({ ...m, categoryId: e.target.value || undefined, subcategoryId: undefined })}>
              <option value="">None</option>
              {activeItems(config.types).map((t) => (
                <optgroup key={t.id} label={t.name}>
                  {activeItems(
                    config.categories.filter((c) => c.typeId === t.id),
                    m.categoryId
                  ).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Default subcategory">
            <NativeSelect value={m.subcategoryId ?? ""} disabled={!category} onChange={(e) => setM({ ...m, subcategoryId: e.target.value || undefined })}>
              <option value="">None</option>
              {category &&
                subcategoriesFor(config, category.id, m.subcategoryId).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </NativeSelect>
          </FormField>
        </div>
        <FormField label="Default payment source">
          <NativeSelect value={m.sourceId ?? ""} onChange={(e) => setM({ ...m, sourceId: e.target.value || undefined })}>
            <option value="">None</option>
            <SourceOptions config={config} keepId={m.sourceId} />
          </NativeSelect>
        </FormField>
        <FormField label="Notes">
          <TextInput value={m.notes ?? ""} onChange={(e) => setM({ ...m, notes: e.target.value })} />
        </FormField>
        {initial && (
          <label className="flex items-center justify-between gap-2 text-sm">
            <span>
              Archived <span className="block text-xs text-muted-foreground">Hidden from suggestions; past transactions keep it.</span>
            </span>
            <Switch checked={!!m.archived} onCheckedChange={(v: boolean) => setM({ ...m, archived: v })} />
          </label>
        )}
        {initial && (
          <div className="flex flex-col gap-3 rounded-lg border border-border/80 bg-muted/25 p-3">
            <div className="text-xs font-medium text-muted-foreground">Clean up or consolidate</div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1 text-xs text-muted-foreground">
                Keep “{initial.name}” on past transactions as a one-off payee and remove it from Merchants.
              </div>
              <ConfirmButton
                disabled={busy}
                confirmLabel="Confirm demote"
                onConfirm={() => {
                  setBusy(true)
                  void demoteMerchantToOneOff(store, initial)
                    .then(() => onClose())
                    .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not demote merchant"))
                    .finally(() => setBusy(false))
                }}
              >
                <ArrowDownToLineIcon className="size-3.5" /> Demote to one-off
              </ConfirmButton>
            </div>
            {mergeTargets.length > 0 && (
              <div className="flex flex-col gap-2 border-t border-border/60 pt-2.5">
                <div className="text-xs text-muted-foreground">Merge into another merchant (moves all transactions and aliases):</div>
                <div className="flex items-center gap-2">
                  <NativeSelect aria-label="Merge target merchant" value={mergeTargetId} onChange={(e) => setMergeTargetId(e.target.value)} className="flex-1">
                    <option value="">Choose target merchant…</option>
                    {mergeTargets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </NativeSelect>
                  {mergeTarget && (
                    <ConfirmButton
                      disabled={busy}
                      confirmLabel={`Merge into ${mergeTarget.name}`}
                      onConfirm={() => {
                        setBusy(true)
                        void mergeMerchant(store, initial, mergeTarget)
                          .then(() => onClose())
                          .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not merge merchant"))
                          .finally(() => setBusy(false))
                      }}
                    >
                      <MergeIcon className="size-3.5" /> Merge
                    </ConfirmButton>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
        {initial && usage > 0 && <p className="text-xs text-muted-foreground">Used by {usage} transactions in the last 12 months. Demote or merge above to remove it safely.</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </Sheet>
  )
}

type Sort = "spend" | "name" | "recent"
type UsageFilter = "all" | "frequent" | "one-off" | "unused"

function MerchantList() {
  const { store, merchants, lookup } = useAppData()
  const navigate = useNavigate()
  const range = React.useMemo(() => presetRange("last-12"), [])
  const { transactions } = useTransactions(range)
  const stats = React.useMemo(() => merchantStats(transactions, lookup), [transactions, lookup])
  const repeating = React.useMemo(() => repeatPayees(transactions, 2, lookup), [transactions, lookup])
  const [query, setQuery] = React.useState("")
  const [categoryId, setCategoryId] = React.useState("")
  const [usageFilter, setUsageFilter] = React.useState<UsageFilter>("all")
  const [showArchived, setShowArchived] = React.useState(false)
  const [sort, setSort] = React.useState<Sort>("spend")
  const [promoting, setPromoting] = React.useState<string | null>(null)
  const [editing, setEditing] = React.useState<{ open: boolean; merchant?: Merchant }>({ open: false })

  const visibleBase = React.useMemo(() => merchants.filter((m) => showArchived || !m.archived), [merchants, showArchived])
  const usageCounts = React.useMemo(() => {
    let frequent = 0
    let oneOff = 0
    let unused = 0
    for (const m of visibleBase) {
      const c = stats.get(m.id)?.count ?? 0
      if (c >= 2) frequent++
      else if (c === 1) oneOff++
      else unused++
    }
    return { all: visibleBase.length, frequent, oneOff, unused }
  }, [visibleBase, stats])

  const q = query.trim().toLowerCase()
  const list = visibleBase
    .filter((m) => {
      const c = stats.get(m.id)?.count ?? 0
      if (usageFilter === "frequent") return c >= 2
      if (usageFilter === "one-off") return c === 1
      if (usageFilter === "unused") return c === 0
      return true
    })
    .filter((m) => !categoryId || m.categoryId === categoryId)
    .filter((m) => !q || m.name.toLowerCase().includes(q) || m.aliases?.some((a) => a.toLowerCase().includes(q)))
    .sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name)
      if (sort === "recent") return (stats.get(b.id)?.lastDate ?? "").localeCompare(stats.get(a.id)?.lastDate ?? "") || a.name.localeCompare(b.name)
      return (stats.get(b.id)?.total ?? 0) - (stats.get(a.id)?.total ?? 0) || a.name.localeCompare(b.name)
    })
  const usedCategories = [...new Set(merchants.map((m) => m.categoryId).filter(Boolean))] as string[]

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Merchants"
        description={`${merchants.filter((m) => !m.archived).length} active · spend shown for the last 12 months`}
        actions={
          <Button onClick={() => setEditing({ open: true })}>
            <PlusIcon /> New merchant
          </Button>
        }
      />
      {repeating.length > 0 && (
        <Card size="sm" className="border-primary/25 bg-primary/5">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-1.5 text-sm">
              <SparklesIcon className="size-4 text-primary" /> Repeat one-off payees
            </CardTitle>
            <CardDescription>These one-off payees appeared 2+ times in the last 12 months — promote any you want to track.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col divide-y">
            {repeating.slice(0, 6).map((p) => (
              <div key={p.key} className="flex items-center justify-between gap-3 py-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <MerchantAvatar name={p.name} size="sm" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{p.name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      ×{p.count} · {formatMoney(p.total)}
                      {p.topCategoryId ? ` · ${categoryName(p.topCategoryId, lookup)}` : ""}
                    </div>
                  </div>
                </div>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={promoting === p.key}
                  onClick={() => {
                    setPromoting(p.key)
                    void promotePayeeToMerchant(store, p.name, { categoryId: p.topCategoryId, subcategoryId: p.topSubcategoryId })
                      .catch(() => {})
                      .finally(() => setPromoting(null))
                  }}
                >
                  <PlusIcon className="size-3.5" /> Promote
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["all", `All (${usageCounts.all})`],
              ["frequent", `Frequent 2+ (${usageCounts.frequent})`],
              ["one-off", `One-offs (${usageCounts.oneOff})`],
              ["unused", `Unused (${usageCounts.unused})`],
            ] as [UsageFilter, string][]
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setUsageFilter(val)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                usageFilter === val ? "border-primary bg-primary text-primary-foreground" : "border-input text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <Switch checked={showArchived} onCheckedChange={(v: boolean) => setShowArchived(v)} /> Show archived
        </label>
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <TextInput type="search" placeholder="Search name or alias" className="pl-8" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <NativeSelect aria-label="Category" className="sm:w-48" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">All categories</option>
          {usedCategories.map((c) => (
            <option key={c} value={c}>
              {categoryName(c, lookup)}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Sort" className="sm:w-40" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="spend">Top spend</option>
          <option value="recent">Recently used</option>
          <option value="name">Name</option>
        </NativeSelect>
      </div>
      {list.length ? (
        <Card size="sm" className="py-1">
          <CardContent className="flex flex-col divide-y">
            {list.map((m) => {
              const st = stats.get(m.id)
              return (
                <div key={m.id} className="flex items-center gap-3 py-2.5">
                  <MerchantAvatar merchantId={m.id} name={m.name} lookup={lookup} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 font-medium">
                      <span className="truncate">{m.name}</span>
                      {m.archived && (
                        <Badge variant="outline" className="gap-1">
                          <ArchiveIcon className="size-3" /> archived
                        </Badge>
                      )}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {m.categoryId ? `${categoryName(m.categoryId, lookup)}${m.subcategoryId ? ` › ${subcategoryName(m.subcategoryId, lookup)}` : ""}` : "No default category"}
                      {m.aliases?.length ? ` · aka ${m.aliases.join(", ")}` : ""}
                    </div>
                  </div>
                  <div className="shrink-0 text-right text-sm">
                    <div className="tabular-nums">{st ? formatMoney(st.total) : "—"}</div>
                    <div className="text-xs text-muted-foreground">{st ? `×${st.count} · ${formatDay(st.lastDate!).replace(/^\w+, /, "")}` : "unused"}</div>
                  </div>
                  <Button variant="ghost" size="icon" aria-label={`Transactions at ${m.name}`} onClick={() => navigate("transactions", "list", { merchant: m.id, from: range.from, to: range.to })}>
                    <ListIcon />
                  </Button>
                  <Button variant="ghost" size="icon" aria-label={`Edit ${m.name}`} onClick={() => setEditing({ open: true, merchant: m })}>
                    <PencilIcon />
                  </Button>
                </div>
              )
            })}
          </CardContent>
        </Card>
      ) : (
        <EmptyState title={merchants.length ? "No merchants match" : "No merchants yet"}>Merchants you type on a transaction are saved here automatically, with their default category.</EmptyState>
      )}
      <MerchantForm open={editing.open} initial={editing.merchant} usage={editing.merchant ? (stats.get(editing.merchant.id)?.count ?? 0) : 0} onClose={() => setEditing({ open: false })} />
    </div>
  )
}

export function MerchantsTab() {
  return <MerchantList />
}
