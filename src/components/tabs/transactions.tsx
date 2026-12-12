import * as React from "react"
import { cn } from "cn"
import { ArrowRightIcon, CopyIcon, PlusIcon, SearchIcon, XIcon } from "lucide-react"

import { defaultRangeState, EmptyState, Money, NativeSelect, RangePicker, SubTabs, TextInput, type RangeState } from "@/components/common"
import { useTxnEditor } from "@/components/txn-editor"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useAppData, useTransactions } from "@/hooks/use-data"
import { useNavigate, type Route } from "@/hooks/use-route"
import { filterTransactions, sortByDateDesc, summarize, type TransactionFilter } from "@/lib/analytics"
import { presetRange } from "@/lib/dates"
import { formatDay } from "@/lib/format"
import { saveTransaction } from "@/lib/storage/actions"
import { activeItems, categoryName, isRefund, kindOf, sourceName, subcategoryName, txnTitle, type Lookup } from "@/lib/taxonomy"
import type { Transaction } from "@/lib/types"

export function TransactionRow({ t, lookup, onClick, onDuplicate }: { t: Transaction; lookup: Lookup; onClick: () => void; onDuplicate?: () => void }) {
  const kind = kindOf(t, lookup)
  const refund = isRefund(t, lookup)
  const sub = t.subcategoryId ? subcategoryName(t.subcategoryId, lookup) : null
  return (
    <div className="group flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-muted/60">
      <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={onClick}>
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{txnTitle(t, lookup)}</div>
          <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            <span className="truncate">
              {categoryName(t.categoryId, lookup)}
              {sub ? ` › ${sub}` : ""}
            </span>
            <span aria-hidden>·</span>
            <span className="flex items-center gap-1 truncate">
              {sourceName(t.sourceId, lookup)}
              {t.toSourceId && (
                <>
                  <ArrowRightIcon className="size-3" />
                  {sourceName(t.toSourceId, lookup)}
                </>
              )}
            </span>
            {t.description && t.merchantId && (
              <>
                <span aria-hidden>·</span>
                <span className="truncate">{t.description}</span>
              </>
            )}
            {lookup.categories.get(t.categoryId)?.reimbursable && (
              <Badge variant={t.reimbursed ? "secondary" : "outline"} className="h-4 px-1.5 text-[10px]">
                {t.reimbursed ? "reimbursed" : "awaiting reimbursement"}
              </Badge>
            )}
          </div>
        </div>
        <Money
          value={t.amount}
          className={cn("shrink-0 font-semibold", refund && "text-positive", kind === "transfer" && !refund && "text-muted-foreground", kind === "investment" && "text-bonus", kind === "income" && "text-positive")}
        />
      </button>
      {onDuplicate && (
        <Button variant="ghost" size="icon-sm" className="hidden shrink-0 group-hover:inline-flex" aria-label="Duplicate" onClick={onDuplicate}>
          <CopyIcon />
        </Button>
      )}
    </div>
  )
}

const withoutIdentity = (t: Transaction): Partial<Transaction> => {
  const copy: Partial<Transaction> = { ...t }
  delete copy.id
  delete copy.createdAt
  delete copy.updatedAt
  return copy
}

/** Transactions grouped under day headers with day totals of spending. */
export function GroupedList({ txns, lookup }: { txns: Transaction[]; lookup: Lookup }) {
  const editor = useTxnEditor()
  const groups = React.useMemo(() => {
    const map = new Map<string, Transaction[]>()
    for (const t of sortByDateDesc(txns)) map.set(t.date, [...(map.get(t.date) ?? []), t])
    return [...map.entries()]
  }, [txns])
  return (
    <div className="flex flex-col gap-3">
      {groups.map(([date, items]) => (
        <Card key={date} size="sm" className="gap-1 py-2">
          <div className="flex items-center justify-between px-4 pt-1 text-xs font-medium text-muted-foreground">
            <span>{formatDay(date)}</span>
            {summarize(items, lookup).netSpent !== 0 && <Money value={summarize(items, lookup).netSpent} />}
          </div>
          <div className="px-2">
            {items.map((t) => (
              <TransactionRow
                key={t.id}
                t={t}
                lookup={lookup}
                onClick={() => editor.open(t)}
                onDuplicate={() => editor.open(withoutIdentity(t))}
              />
            ))}
          </div>
        </Card>
      ))}
    </div>
  )
}

function FilterBar({ filter, onChange, lookup }: { filter: TransactionFilter; onChange: (f: TransactionFilter) => void; lookup: Lookup }) {
  const { config, merchants } = useAppData()
  const categories = filter.typeId ? config.categories.filter((c) => c.typeId === filter.typeId) : config.categories
  const active = Object.entries(filter).filter(([k, v]) => k !== "search" && v)
  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <TextInput type="search" placeholder="Search merchant, description, amount…" className="pl-8" value={filter.search ?? ""} onChange={(e) => onChange({ ...filter, search: e.target.value })} />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <NativeSelect aria-label="Type" value={filter.typeId ?? ""} onChange={(e) => onChange({ ...filter, typeId: e.target.value || undefined, categoryId: undefined, subcategoryId: undefined })}>
          <option value="">All types</option>
          {config.types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Category" value={filter.categoryId ?? ""} onChange={(e) => onChange({ ...filter, categoryId: e.target.value || undefined, subcategoryId: undefined })}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Payment source" value={filter.sourceId ?? ""} onChange={(e) => onChange({ ...filter, sourceId: e.target.value || undefined })}>
          <option value="">All sources</option>
          {config.sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Merchant" value={filter.merchantId ?? ""} onChange={(e) => onChange({ ...filter, merchantId: e.target.value || undefined })}>
          <option value="">All merchants</option>
          {activeItems(merchants, filter.merchantId)
            .slice()
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
        </NativeSelect>
      </div>
      {active.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {filter.subcategoryId && <Badge variant="secondary">{subcategoryName(filter.subcategoryId, lookup)}</Badge>}
          {filter.tag && <Badge variant="secondary">#{lookup.tags.get(filter.tag) ?? filter.tag}</Badge>}
          <Button variant="ghost" size="xs" onClick={() => onChange({ search: filter.search })}>
            <XIcon /> Clear filters
          </Button>
        </div>
      )}
    </div>
  )
}

function ListView({ route }: { route: Route }) {
  const { lookup } = useAppData()
  const editor = useTxnEditor()
  const [range, setRange] = React.useState<RangeState>(() => {
    const from = route.params.get("from")
    const to = route.params.get("to")
    return from && to ? { preset: "custom", range: { from, to } } : defaultRangeState()
  })
  const [filter, setFilter] = React.useState<TransactionFilter>(() => ({
    merchantId: route.params.get("merchant") ?? undefined,
    categoryId: route.params.get("category") ?? undefined,
    subcategoryId: route.params.get("subcategory") ?? undefined,
    sourceId: route.params.get("source") ?? undefined,
    typeId: route.params.get("type") ?? undefined,
  }))
  const { transactions, loading, error } = useTransactions(range.range)
  const shown = React.useMemo(() => filterTransactions(transactions, filter, lookup), [transactions, filter, lookup])
  const s = summarize(shown, lookup)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <RangePicker value={range} onChange={setRange} />
        <Button onClick={() => editor.open()} className="hidden sm:inline-flex">
          <PlusIcon /> Add transaction
        </Button>
      </div>
      <FilterBar filter={filter} onChange={setFilter} lookup={lookup} />
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <span>
          {shown.length} transaction{shown.length === 1 ? "" : "s"}
        </span>
        <span>
          Spent <Money value={s.netSpent} className="font-medium text-foreground" />
        </span>
        {s.invested > 0 && (
          <span>
            Invested <Money value={s.invested} className="font-medium text-foreground" />
          </span>
        )}
        {s.transferred > 0 && (
          <span>
            Transfers <Money value={s.transferred} className="font-medium text-foreground" />
          </span>
        )}
      </div>
      {error ? (
        <EmptyState title="Could not load transactions">{error}</EmptyState>
      ) : loading && !transactions.length ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>
      ) : shown.length ? (
        <GroupedList txns={shown} lookup={lookup} />
      ) : (
        <EmptyState title="No transactions here yet" action={<Button onClick={() => editor.open()}>Add one</Button>}>
          Change the date range or filters, or add a transaction.
        </EmptyState>
      )}
    </div>
  )
}

function ReviewView() {
  const { lookup, store } = useAppData()
  const [range, setRange] = React.useState<RangeState>(() => ({ preset: "last-3", range: presetRange("last-3") }))
  const { transactions } = useTransactions(range.range)

  const noSub = transactions.filter((t) => !t.subcategoryId && lookup.subcategories.size && [...lookup.subcategories.values()].some((s) => s.categoryId === t.categoryId && !s.archived))
  const broken = transactions.filter((t) => !lookup.categories.has(t.categoryId) || !lookup.sources.has(t.sourceId) || !lookup.types.has(t.typeId))
  const pending = transactions.filter((t) => lookup.categories.get(t.categoryId)?.reimbursable && !t.reimbursed)

  const section = (title: string, description: string, items: Transaction[], action?: (t: Transaction) => React.ReactNode) => (
    <section className="flex flex-col gap-2">
      <div>
        <h3 className="font-medium">
          {title} <span className="text-muted-foreground">({items.length})</span>
        </h3>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {items.length ? (
        <ReviewList items={items} lookup={lookup} action={action} />
      ) : (
        <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">Nothing to review.</p>
      )}
    </section>
  )

  return (
    <div className="flex flex-col gap-6">
      <RangePicker value={range} onChange={setRange} />
      {section("Awaiting reimbursement", "Reimbursable expenses not yet paid back.", pending, (t) => (
        <Button size="sm" variant="outline" onClick={() => void saveTransaction(store, { ...t, reimbursed: true, updatedAt: new Date().toISOString() }, t).catch(() => {})}>
          Mark reimbursed
        </Button>
      ))}
      {section("Missing subcategory", "The category has subcategories but none was picked.", noSub)}
      {broken.length > 0 && section("Broken references", "Type, category or payment source no longer exists in your configuration.", broken)}
    </div>
  )
}

function ReviewList({ items, lookup, action }: { items: Transaction[]; lookup: Lookup; action?: (t: Transaction) => React.ReactNode }) {
  const editor = useTxnEditor()
  return (
    <Card size="sm" className="gap-0 py-1">
      <div className="px-2">
        {sortByDateDesc(items).map((t) => (
          <div key={t.id} className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <TransactionRow t={t} lookup={lookup} onClick={() => editor.open(t)} />
            </div>
            <span className="hidden text-xs text-muted-foreground sm:block">{t.date}</span>
            {action?.(t)}
          </div>
        ))}
      </div>
    </Card>
  )
}

export function TransactionsTab({ route }: { route: Route }) {
  const navigate = useNavigate()
  const sub = route.sub === "review" ? "review" : "list"
  return (
    <div className="flex flex-col gap-4">
      <SubTabs
        tabs={[
          { value: "list", label: "All transactions" },
          { value: "review", label: "Review" },
        ]}
        value={sub}
        onChange={(v) => navigate("transactions", v)}
      />
      {sub === "list" ? <ListView key={route.params.toString()} route={route} /> : <ReviewView />}
    </div>
  )
}
