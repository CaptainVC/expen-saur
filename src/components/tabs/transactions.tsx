import * as React from "react"
import { cn } from "cn"
import { ArrowRightIcon, CheckIcon, ChevronDownIcon, CopyIcon, PlusIcon, SearchIcon, XIcon } from "lucide-react"

import { defaultRangeState, EmptyState, Money, NativeSelect, RangePicker, SubTabs, TextInput, type RangeState } from "@/components/common"
import { MerchantAvatar } from "@/components/merchant-avatar"
import { MultiSelectFilter, type MultiSelectOption } from "@/components/multi-select-filter"
import { useTxnEditor } from "@/components/txn-editor"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useAppData, useTransactions } from "@/hooks/use-data"
import { rangeFromParams, readStored, sanitizeRange, usePersistedRange, writeStored } from "@/hooks/use-persisted"
import { routeHref, useNavigate, type Route } from "@/hooks/use-route"
import { clearReview, collectReviewBuckets, filterTransactions, NO_LOCATION, NO_MERCHANT, sortByDateDesc, summarize, type ReimbursementFilter, type TransactionFilter } from "@/lib/analytics"
import { isMonth, isYmd, presetRange } from "@/lib/dates"
import { formatDay, formatShortMonth } from "@/lib/format"
import { suggestMerchants } from "@/lib/merchants"
import { saveTransaction } from "@/lib/storage/actions"
import { activeItems, categoryName, isRefund, kindOf, reimbursementKindOf, reimbursementSubcategoryName, sourceName, subcategoryName, txnTitle, typeName, type Lookup } from "@/lib/taxonomy"
import type { Merchant, Transaction } from "@/lib/types"

const REIMBURSEMENT_FILTER_LABELS: Record<ReimbursementFilter, string> = {
  personal: "Personal only",
  "for-others": "For others (all)",
  reimbursable: "Reimbursable (all)",
  pending: "Awaiting reimbursement",
  reimbursed: "Reimbursed",
  "non-reimbursable": "Non-reimbursable",
  refunds: "Refunds only",
}

export function TransactionRow({ t, lookup, onClick, onDuplicate }: { t: Transaction; lookup: Lookup; onClick: () => void; onDuplicate?: () => void }) {
  const kind = kindOf(t, lookup)
  const refund = isRefund(t, lookup)
  const sub = t.subcategoryId ? subcategoryName(t.subcategoryId, lookup) : null
  const reimbKind = reimbursementKindOf(t, lookup)
  const reimbSub = t.reimbursementSubcategoryId ? reimbursementSubcategoryName(t.reimbursementSubcategoryId, lookup) : null
  const person = t.personId ? lookup.people.get(t.personId) : null
  return (
    <div className="group flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-muted/60">
      <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={onClick}>
        <MerchantAvatar
          merchantId={t.merchantId}
          name={txnTitle(t, lookup)}
          lookup={lookup}
          kind={kind}
          refund={refund}
          size="md"
        />
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{txnTitle(t, lookup)}</div>
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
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
            {t.description && (t.merchantId || (t.payee && t.payee !== t.description)) && (
              <>
                <span aria-hidden>·</span>
                <span className="truncate">{t.description}</span>
              </>
            )}
            {person && (
              <>
                <span aria-hidden>·</span>
                <span className="truncate">{person}</span>
              </>
            )}
            {refund && kind === "expense" && (
              <Badge variant="outline" className="h-4 border-positive/40 px-1.5 text-[10px] text-positive">
                refund
              </Badge>
            )}
            {reimbKind === "reimbursable" && (
              <Badge variant={t.reimbursed ? "secondary" : "outline"} className="h-4 px-1.5 text-[10px]">
                {t.reimbursed ? "reimbursed" : "awaiting reimbursement"}
                {reimbSub ? ` · ${reimbSub}` : ""}
              </Badge>
            )}
            {reimbKind === "non-reimbursable" && (
              <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                non-reimbursable{reimbSub ? ` › ${reimbSub}` : ""}
              </Badge>
            )}
            {t.needsReview && (
              <Badge variant="outline" className="h-4 border-tax/40 px-1.5 text-[10px] text-tax">
                needs review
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
  delete copy.needsReview
  delete copy.reviewReason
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

function MerchantMultiSelect({ merchants, selected, onChange, lookup }: { merchants: Merchant[]; selected: string[]; onChange: (ids: string[]) => void; lookup: Lookup }) {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const rootRef = React.useRef<HTMLDivElement>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  React.useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 0)
  }, [open])

  const allActive = React.useMemo(
    () =>
      merchants
        .filter((m) => !m.archived || selected.includes(m.id))
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name)),
    [merchants, selected]
  )

  const q = query.trim()
  const visible = React.useMemo(() => (q ? suggestMerchants(allActive, q, allActive.length) : allActive), [allActive, q])
  const showNoMerchant = !q || "no merchant".includes(q.toLowerCase()) || "none".includes(q.toLowerCase()) || "missing".includes(q.toLowerCase())
  const selectedSet = React.useMemo(() => new Set(selected), [selected])

  const toggle = (id: string) => {
    onChange(selectedSet.has(id) ? selected.filter((x) => x !== id) : [...selected, id])
  }

  const label =
    selected.length === 0
      ? "All merchants"
      : selected.length === 1
        ? selected[0] === NO_MERCHANT
          ? "No merchant"
          : (lookup.merchants.get(selected[0])?.name ?? selected[0])
        : `${selected.length} merchants`

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label="Merchant"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-10 w-full items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent px-2.5 text-left text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:h-9 md:text-sm dark:bg-input/30",
          selected.length === 0 && "text-foreground"
        )}
      >
        <span className="truncate">{label}</span>
        <span className="flex shrink-0 items-center gap-0.5 text-muted-foreground">
          {selected.length > 0 && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Clear merchant filter"
              className="rounded p-0.5 hover:bg-muted hover:text-foreground"
              onClick={(e) => {
                e.stopPropagation()
                onChange([])
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation()
                  onChange([])
                }
              }}
            >
              <XIcon className="size-3.5" />
            </span>
          )}
          <ChevronDownIcon className={cn("size-4 transition-transform", open && "rotate-180")} />
        </span>
      </button>

      {open && (
        <div className="absolute right-0 left-0 z-30 mt-1 min-w-60 rounded-lg bg-popover p-1.5 shadow-lg ring-1 ring-foreground/10 sm:left-auto sm:w-72">
          <div className="relative mb-1.5">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <TextInput
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type to filter merchants…"
              className="h-8 pl-7 text-xs md:h-8 md:text-xs"
            />
          </div>
          <div className="max-h-64 overflow-y-auto">
            {showNoMerchant && (
              <button
                type="button"
                onClick={() => toggle(NO_MERCHANT)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted",
                  selectedSet.has(NO_MERCHANT) && "bg-muted/70 font-medium"
                )}
              >
                <span className={cn("flex size-4 shrink-0 items-center justify-center rounded border", selectedSet.has(NO_MERCHANT) ? "border-primary bg-primary text-primary-foreground" : "border-input")}>
                  {selectedSet.has(NO_MERCHANT) && <CheckIcon className="size-3" />}
                </span>
                <span className="flex-1 truncate italic">No merchant</span>
              </button>
            )}
            {visible.map((m) => {
              const checked = selectedSet.has(m.id)
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => toggle(m.id)}
                  className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted", checked && "bg-muted/70 font-medium")}
                >
                  <span className={cn("flex size-4 shrink-0 items-center justify-center rounded border", checked ? "border-primary bg-primary text-primary-foreground" : "border-input")}>
                    {checked && <CheckIcon className="size-3" />}
                  </span>
                  <MerchantAvatar merchantId={m.id} name={m.name} lookup={lookup} size="xs" />
                  <span className="flex-1 truncate">{m.name}</span>
                  {m.categoryId && <span className="truncate text-xs text-muted-foreground">{lookup.categories.get(m.categoryId)?.name}</span>}
                </button>
              )
            })}
            {!showNoMerchant && visible.length === 0 && <p className="px-2 py-3 text-center text-xs text-muted-foreground">No matching merchants</p>}
          </div>
          {selected.length > 0 && (
            <div className="mt-1 flex items-center justify-between border-t pt-1.5 text-xs">
              <span className="px-1 text-muted-foreground">{selected.length} selected</span>
              <Button type="button" variant="ghost" size="xs" onClick={() => onChange([])}>
                Clear
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function FilterBar({ filter, onChange, lookup, focusedTxn }: { filter: TransactionFilter; onChange: (f: TransactionFilter) => void; lookup: Lookup; focusedTxn?: Transaction }) {
  const { config, merchants } = useAppData()
  const activeTypeIds = filter.typeIds?.length ? filter.typeIds : filter.typeId ? [filter.typeId] : []
  const categories = activeTypeIds.length ? config.categories.filter((c) => activeTypeIds.includes(c.typeId)) : config.categories
  const selectedSubcategories = React.useMemo(
    () => (filter.subcategoryIds?.length ? filter.subcategoryIds : filter.subcategoryId ? [filter.subcategoryId] : []),
    [filter.subcategoryIds, filter.subcategoryId]
  )
  const subcategories = React.useMemo(() => {
    if (!filter.categoryId) return []
    const selectedSet = new Set(selectedSubcategories)
    return config.subcategories.filter((s) => s.categoryId === filter.categoryId && (!s.archived || selectedSet.has(s.id)))
  }, [config.subcategories, filter.categoryId, selectedSubcategories])
  const subcategoryOptions: MultiSelectOption[] = React.useMemo(
    () => [
      ...subcategories.map((s) => ({ id: s.id, label: s.name })),
      ...(subcategories.length ? [{ id: NO_LOCATION, label: "No subcategory", italic: true }] : []),
    ],
    [subcategories]
  )
  const selectedMerchants = filter.merchantIds ?? (filter.merchantId ? [filter.merchantId] : [])
  const selectedTags = React.useMemo(() => filter.tags ?? (filter.tag ? [filter.tag] : []), [filter.tags, filter.tag])
  const tagOptions: MultiSelectOption[] = React.useMemo(
    () => config.tags.filter((t) => !t.archived || selectedTags.includes(t.id)).map((t) => ({ id: t.id, label: `#${t.name}` })),
    [config.tags, selectedTags]
  )
  const active = Object.entries(filter).filter(([k, v]) => k !== "search" && (Array.isArray(v) ? v.length > 0 : !!v))
  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-2 sm:grid-cols-[1fr_14rem]">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <TextInput type="search" placeholder="Search merchant, description, amount…" className="pl-8" value={filter.search ?? ""} onChange={(e) => onChange({ ...filter, search: e.target.value })} />
        </div>
        <MultiSelectFilter
          ariaLabel="Tags"
          allLabel="All tags"
          pluralLabel="tags"
          placeholder="Filter tags…"
          options={tagOptions}
          selected={selectedTags}
          onChange={(ids) => onChange({ ...filter, tag: undefined, tags: ids.length ? ids : undefined })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <NativeSelect
          aria-label="Type"
          value={filter.typeId ?? (filter.typeIds?.length === 1 ? filter.typeIds[0] : "")}
          onChange={(e) => onChange({ ...filter, typeId: e.target.value || undefined, typeIds: undefined, categoryId: undefined, subcategoryId: undefined, subcategoryIds: undefined })}
        >
          <option value="">All types</option>
          {config.types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Category" value={filter.categoryId ?? ""} onChange={(e) => onChange({ ...filter, categoryId: e.target.value || undefined, subcategoryId: undefined, subcategoryIds: undefined })}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
        {subcategoryOptions.length > 0 ? (
          <MultiSelectFilter
            ariaLabel="Subcategories"
            allLabel="All subcategories"
            pluralLabel="subcategories"
            placeholder="Filter subcategories…"
            options={subcategoryOptions}
            selected={selectedSubcategories}
            onChange={(ids) =>
              onChange({
                ...filter,
                subcategoryId: ids.length === 1 ? ids[0] : undefined,
                subcategoryIds: ids.length > 1 ? ids : undefined,
              })
            }
          />
        ) : (
          <NativeSelect aria-label="Subcategory" value="" disabled>
            <option value="">Subcategory —</option>
          </NativeSelect>
        )}
        <NativeSelect aria-label="Payment source" value={filter.sourceId ?? ""} onChange={(e) => onChange({ ...filter, sourceId: e.target.value || undefined })}>
          <option value="">All sources</option>
          {config.sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </NativeSelect>
        <MerchantMultiSelect
          merchants={merchants}
          selected={selectedMerchants}
          lookup={lookup}
          onChange={(ids) => onChange({ ...filter, merchantId: undefined, merchantIds: ids.length ? ids : undefined })}
        />
        <NativeSelect aria-label="Location" value={filter.locationId ?? ""} onChange={(e) => onChange({ ...filter, locationId: e.target.value || undefined })}>
          <option value="">All places</option>
          <option value={NO_LOCATION}>No place</option>
          {activeItems(config.locations, filter.locationId).map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Reimbursement" value={filter.reimbursement ?? ""} onChange={(e) => onChange({ ...filter, reimbursement: (e.target.value || undefined) as ReimbursementFilter | undefined, reimbursementSubcategoryId: undefined })}>
          <option value="">All scopes</option>
          {(Object.entries(REIMBURSEMENT_FILTER_LABELS) as [ReimbursementFilter, string][]).map(([val, label]) => (
            <option key={val} value={val}>
              {label}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Person" value={filter.personId ?? ""} onChange={(e) => onChange({ ...filter, personId: e.target.value || undefined })}>
          <option value="">All people</option>
          {activeItems(config.people, filter.personId).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      {active.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {filter.id && (
            <Badge variant="secondary" className="gap-1">
              {focusedTxn ? `${txnTitle(focusedTxn, lookup)} · ${formatDay(focusedTxn.date)}` : "Single transaction"}
              <button type="button" aria-label="Remove transaction filter" onClick={() => onChange({ ...filter, id: undefined })}>
                <XIcon className="size-3" />
              </button>
            </Badge>
          )}
          {filter.typeIds?.map((id) => (
            <Badge key={id} variant="secondary" className="gap-1">
              {typeName(id, lookup)}
              <button
                type="button"
                aria-label={`Remove ${typeName(id, lookup)} filter`}
                onClick={() => {
                  const next = (filter.typeIds ?? []).filter((x) => x !== id)
                  onChange({ ...filter, typeId: undefined, typeIds: next.length ? next : undefined })
                }}
              >
                <XIcon className="size-3" />
              </button>
            </Badge>
          ))}
          {filter.months?.map((m) => (
            <Badge key={m} variant="secondary" className="gap-1">
              {formatShortMonth(m)}
              <button
                type="button"
                aria-label={`Remove ${formatShortMonth(m)} filter`}
                onClick={() => {
                  const next = (filter.months ?? []).filter((x) => x !== m)
                  onChange({ ...filter, months: next.length ? next : undefined })
                }}
              >
                <XIcon className="size-3" />
              </button>
            </Badge>
          ))}
          {filter.dates?.map((d) => (
            <Badge key={d} variant="secondary" className="gap-1">
              {formatDay(d)}
              <button
                type="button"
                aria-label={`Remove ${formatDay(d)} filter`}
                onClick={() => {
                  const next = (filter.dates ?? []).filter((x) => x !== d)
                  onChange({ ...filter, dates: next.length ? next : undefined })
                }}
              >
                <XIcon className="size-3" />
              </button>
            </Badge>
          ))}
          {selectedSubcategories.map((id) => {
            const label = id === NO_LOCATION ? "No subcategory" : subcategoryName(id, lookup)
            return (
              <Badge key={id} variant="secondary" className="gap-1">
                {label}
                <button
                  type="button"
                  aria-label={`Remove ${label} filter`}
                  onClick={() => {
                    const next = selectedSubcategories.filter((x) => x !== id)
                    onChange({
                      ...filter,
                      subcategoryId: next.length === 1 ? next[0] : undefined,
                      subcategoryIds: next.length > 1 ? next : undefined,
                    })
                  }}
                >
                  <XIcon className="size-3" />
                </button>
              </Badge>
            )
          })}
          {selectedMerchants.map((id) => (
            <Badge key={id} variant="secondary" className="gap-1">
              {id === NO_MERCHANT ? "No merchant" : (lookup.merchants.get(id)?.name ?? id)}
              <button
                type="button"
                aria-label={`Remove ${id === NO_MERCHANT ? "No merchant" : (lookup.merchants.get(id)?.name ?? id)}`}
                onClick={() => {
                  const next = selectedMerchants.filter((x) => x !== id)
                  onChange({ ...filter, merchantId: undefined, merchantIds: next.length ? next : undefined })
                }}
              >
                <XIcon className="size-3" />
              </button>
            </Badge>
          ))}
          {filter.locationId && <Badge variant="secondary">{filter.locationId === NO_LOCATION ? "No place" : (lookup.locations.get(filter.locationId) ?? filter.locationId)}</Badge>}
          {filter.reimbursement && <Badge variant="secondary">{REIMBURSEMENT_FILTER_LABELS[filter.reimbursement]}</Badge>}
          {filter.reimbursementSubcategoryId && (
            <Badge variant="secondary">
              {filter.reimbursementSubcategoryId === NO_LOCATION ? "No subcategory" : reimbursementSubcategoryName(filter.reimbursementSubcategoryId, lookup)}
            </Badge>
          )}
          {filter.personId && <Badge variant="secondary">{lookup.people.get(filter.personId) ?? filter.personId}</Badge>}
          {selectedTags.map((id) => (
            <Badge key={id} variant="secondary" className="gap-1">
              #{lookup.tags.get(id) ?? id}
              <button
                type="button"
                aria-label={`Remove tag ${lookup.tags.get(id) ?? id}`}
                onClick={() => {
                  const next = selectedTags.filter((x) => x !== id)
                  onChange({ ...filter, tag: undefined, tags: next.length ? next : undefined })
                }}
              >
                <XIcon className="size-3" />
              </button>
            </Badge>
          ))}
          <Button variant="ghost" size="xs" onClick={() => onChange({ search: filter.search })}>
            <XIcon /> Clear filters
          </Button>
        </div>
      )}
    </div>
  )
}

export function filterFromParams(params: URLSearchParams): TransactionFilter {
  const typesParam = params.get("types")
  const typeIds = typesParam ? typesParam.split(",").filter(Boolean) : undefined
  const subcategoriesParam = params.get("subcategories")
  const subcategoryParam = params.get("subcategory")
  const subcategoryIds = subcategoriesParam ? subcategoriesParam.split(",").filter(Boolean) : undefined
  const merchantsParam = params.get("merchants")
  const merchantParam = params.get("merchant")
  const merchantIds = merchantsParam ? merchantsParam.split(",").filter(Boolean) : merchantParam ? [merchantParam] : undefined
  const tagsParam = params.get("tags")
  const tagParam = params.get("tag")
  const tags = tagsParam ? tagsParam.split(",").filter(Boolean) : tagParam ? [tagParam] : undefined
  const monthsParam = params.get("months")
  const months = monthsParam ? monthsParam.split(",").filter(isMonth) : undefined
  const datesParam = params.get("dates")
  const dates = datesParam ? datesParam.split(",").filter(isYmd) : undefined
  return {
    id: params.get("txn") ?? undefined,
    search: params.get("q") ?? undefined,
    merchantIds: merchantIds?.length ? merchantIds : undefined,
    categoryId: params.get("category") ?? undefined,
    subcategoryId: !subcategoryIds?.length ? (subcategoryParam ?? undefined) : undefined,
    subcategoryIds: subcategoryIds?.length ? subcategoryIds : undefined,
    sourceId: params.get("source") ?? undefined,
    typeId: !typeIds?.length ? (params.get("type") ?? undefined) : undefined,
    typeIds: typeIds?.length ? typeIds : undefined,
    locationId: params.get("location") ?? undefined,
    personId: params.get("person") ?? undefined,
    tags: tags?.length ? tags : undefined,
    reimbursement: (params.get("reimbursement") as ReimbursementFilter | null) ?? undefined,
    reimbursementSubcategoryId: params.get("reimbursementSub") ?? undefined,
    months: months?.length ? months : undefined,
    dates: dates?.length ? dates : undefined,
  }
}

export function listParamsFromState(range: RangeState, filter: TransactionFilter): Record<string, string | undefined> {
  const merchantIds = filter.merchantIds?.length ? filter.merchantIds : filter.merchantId ? [filter.merchantId] : undefined
  const subcategoryIds = filter.subcategoryIds?.length ? filter.subcategoryIds : undefined
  const tags = filter.tags?.length ? filter.tags : filter.tag ? [filter.tag] : undefined
  return {
    preset: range.preset !== "this-month" ? range.preset : undefined,
    from: range.preset === "custom" ? range.range.from : undefined,
    to: range.preset === "custom" ? range.range.to : undefined,
    txn: filter.id,
    q: filter.search || undefined,
    type: !filter.typeIds?.length ? filter.typeId : undefined,
    types: filter.typeIds?.length ? filter.typeIds.join(",") : undefined,
    category: filter.categoryId,
    subcategory: !subcategoryIds?.length ? filter.subcategoryId : undefined,
    subcategories: subcategoryIds?.length ? subcategoryIds.join(",") : undefined,
    source: filter.sourceId,
    merchants: merchantIds?.length ? merchantIds.join(",") : undefined,
    location: filter.locationId,
    reimbursement: filter.reimbursement,
    reimbursementSub: filter.reimbursementSubcategoryId,
    person: filter.personId,
    tags: tags?.length ? tags.join(",") : undefined,
    months: filter.months?.length ? filter.months.join(",") : undefined,
    dates: filter.dates?.length ? filter.dates.join(",") : undefined,
  }
}

type StoredListState = { range?: RangeState; filter?: TransactionFilter }

function ListView({ route }: { route: Route }) {
  const { lookup } = useAppData()
  const editor = useTxnEditor()
  const hasParams = route.params.size > 0
  const [range, setRange] = React.useState<RangeState>(() => {
    const fromUrl = rangeFromParams(route.params)
    if (fromUrl) return fromUrl
    return sanitizeRange(readStored<StoredListState>("txns-list", {}).range, defaultRangeState)
  })
  const [filter, setFilter] = React.useState<TransactionFilter>(() => {
    if (hasParams) return filterFromParams(route.params)
    return readStored<StoredListState>("txns-list", {}).filter ?? {}
  })

  React.useEffect(() => {
    // Keep single-transaction focus in the URL hash for reloads, but don't trap future bare visits to Transactions.
    const persistedFilter = filter.id ? { ...filter, id: undefined } : filter
    writeStored<StoredListState>("txns-list", { range, filter: persistedFilter })
    const href = routeHref("transactions", "list", listParamsFromState(range, filter))
    if (href !== window.location.hash) window.history.replaceState(null, "", href)
  }, [range, filter])

  const { transactions, loading, error } = useTransactions(range.range)
  const focusedTxn = React.useMemo(
    () => (filter.id ? transactions.find((t) => t.id === filter.id) : undefined),
    [transactions, filter.id]
  )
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
      <FilterBar filter={filter} onChange={setFilter} lookup={lookup} focusedTxn={focusedTxn} />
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

function ReviewView({
  range,
  setRange,
  transactions,
}: {
  range: RangeState
  setRange: (v: RangeState) => void
  transactions: Transaction[]
}) {
  const { lookup, store } = useAppData()
  const { needsReview, pendingReimbursement, missingSubcategory, brokenReferences } = React.useMemo(
    () => collectReviewBuckets(transactions, lookup),
    [transactions, lookup]
  )

  const section = (
    title: string,
    description: string,
    items: Transaction[],
    action?: (t: Transaction) => React.ReactNode,
    showReason = false
  ) => (
    <section className="flex flex-col gap-2">
      <div>
        <h3 className="font-medium">
          {title} <span className="text-muted-foreground">({items.length})</span>
        </h3>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {items.length ? (
        <ReviewList items={items} lookup={lookup} action={action} showReason={showReason} />
      ) : (
        <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">Nothing to review.</p>
      )}
    </section>
  )

  return (
    <div className="flex flex-col gap-6">
      <RangePicker value={range} onChange={setRange} />
      {section(
        "Needs review",
        "Flagged during import or manual entry for confirmation.",
        needsReview,
        (t) => (
          <Button size="sm" variant="outline" onClick={() => void saveTransaction(store, clearReview(t), t).catch(() => {})}>
            Mark reviewed
          </Button>
        ),
        true
      )}
      {section("Awaiting reimbursement", "Reimbursable expenses not yet paid back.", pendingReimbursement, (t) => (
        <Button size="sm" variant="outline" onClick={() => void saveTransaction(store, { ...t, reimbursed: true, updatedAt: new Date().toISOString() }, t).catch(() => {})}>
          Mark reimbursed
        </Button>
      ))}
      {section("Missing subcategory", "The category has subcategories but none was picked.", missingSubcategory)}
      {brokenReferences.length > 0 && section("Broken references", "Type, category or payment source no longer exists in your configuration.", brokenReferences)}
    </div>
  )
}

function ReviewList({
  items,
  lookup,
  action,
  showReason = false,
}: {
  items: Transaction[]
  lookup: Lookup
  action?: (t: Transaction) => React.ReactNode
  showReason?: boolean
}) {
  const editor = useTxnEditor()
  return (
    <Card size="sm" className="gap-0 py-1">
      <div className="px-2">
        {sortByDateDesc(items).map((t) => (
          <div key={t.id} className="flex flex-col">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <TransactionRow t={t} lookup={lookup} onClick={() => editor.open(t)} />
              </div>
              <span className="hidden text-xs text-muted-foreground sm:block">{t.date}</span>
              {action?.(t)}
            </div>
            {showReason && t.reviewReason && (
              <p className="pb-2 pl-13 text-xs text-tax">{t.reviewReason}</p>
            )}
          </div>
        ))}
      </div>
    </Card>
  )
}

export function TransactionsTab({ route }: { route: Route }) {
  const navigate = useNavigate()
  const sub = route.sub === "review" ? "review" : "list"
  const [reviewRange, setReviewRange] = usePersistedRange("txns-review", () => ({ preset: "last-3", range: presetRange("last-3") }))
  const { transactions: reviewTxns } = useTransactions(reviewRange.range)
  const flaggedCount = React.useMemo(() => reviewTxns.filter((t) => t.needsReview).length, [reviewTxns])
  return (
    <div className="flex flex-col gap-4">
      <SubTabs
        tabs={[
          { value: "list", label: "All transactions" },
          { value: "review", label: flaggedCount > 0 ? `Review (${flaggedCount})` : "Review" },
        ]}
        value={sub}
        onChange={(v) => navigate("transactions", v)}
      />
      {sub === "list" ? <ListView key={route.params.toString()} route={route} /> : <ReviewView range={reviewRange} setRange={setReviewRange} transactions={reviewTxns} />}
    </div>
  )
}
