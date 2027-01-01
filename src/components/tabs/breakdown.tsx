import * as React from "react"
import { cn } from "cn"
import {
  ArrowUpRightIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FlameIcon,
  LayersIcon,
  MapPinIcon,
  ReceiptIcon,
  SearchIcon,
  SparklesIcon,
  StoreIcon,
  TrendingUpIcon,
  UsersIcon,
  XIcon,
} from "lucide-react"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ReferenceLine, XAxis, YAxis } from "recharts"

import { EmptyState, Kpi, Money, TextInput, type RangeState } from "@/components/common"
import { MerchantAvatar } from "@/components/merchant-avatar"
import { MultiSelectFilter, type MultiSelectOption } from "@/components/multi-select-filter"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import { useAppData, useTransactions } from "@/hooks/use-data"
import { usePersistedState } from "@/hooks/use-persisted"
import { useNavigate } from "@/hooks/use-route"
import { dailySpend, filterTransactions, monthlySeries, netGroupSum, NO_LOCATION, NO_MERCHANT, summarize, type Group, type ReimbursementFilter } from "@/lib/analytics"
import { monthOf, monthsBetween } from "@/lib/dates"
import { formatCompact, formatDay, formatMoney, formatPercent, formatShortMonth } from "@/lib/format"
import { categoryName, isCategorizedRefund, isRefund, isSpend, reimbursementKindOf, reimbursementSubcategoryName, sourceName, subcategoryName, txnTitle, type Lookup } from "@/lib/taxonomy"
import { REIMBURSEMENT_KINDS, type Transaction } from "@/lib/types"

const PALETTE = [
  "oklch(0.72 0.15 160)",
  "oklch(0.7 0.16 250)",
  "oklch(0.75 0.15 70)",
  "oklch(0.68 0.19 20)",
  "oklch(0.7 0.17 300)",
  "oklch(0.76 0.13 200)",
  "oklch(0.72 0.16 120)",
  "oklch(0.7 0.14 340)",
  "oklch(0.65 0.05 260)",
]

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const

type BreakdownScope = "all" | "personal" | "for-others" | "reimbursable" | "pending" | "reimbursed" | "non-reimbursable"
type RankDim = "subcategories" | "merchants" | "places" | "sources" | "tags"

type BreakdownFilters = {
  scope: BreakdownScope
  search: string
  categoryIds: string[]
  subcategoryIds: string[]
  merchantIds: string[]
  locationIds: string[]
  sourceIds: string[]
  personIds: string[]
  tags: string[]
  reimbursementSubcategoryIds: string[]
  minAmount: string
  maxAmount: string
}

const DEFAULT_FILTERS: BreakdownFilters = {
  scope: "all",
  search: "",
  categoryIds: [],
  subcategoryIds: [],
  merchantIds: [],
  locationIds: [],
  sourceIds: [],
  personIds: [],
  tags: [],
  reimbursementSubcategoryIds: [],
  minAmount: "",
  maxAmount: "",
}

const toggleIn = (arr: string[], id: string) => (arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id])

const Tip = ({ active, payload, label, labelFormat }: { active?: boolean; payload?: { name?: string; value?: number; color?: string }[]; label?: string | number; labelFormat?: (l: string | number) => string }) =>
  active && payload?.length ? (
    <div className="rounded-lg bg-popover px-3 py-2 text-xs shadow-lg ring-1 ring-foreground/10">
      {label !== undefined && label !== "" && <div className="mb-1 font-medium">{labelFormat ? labelFormat(label) : label}</div>}
      {payload
        .filter((p) => p.value !== undefined && p.value !== 0)
        .map((p, i) => (
          <div key={`${p.name}-${i}`} className="flex items-center gap-2">
            <span className="size-2 shrink-0 rounded-full" style={{ background: p.color }} />
            <span className="flex-1 text-muted-foreground">{p.name}</span>
            <span className="font-medium tabular-nums">{formatMoney(p.value ?? 0)}</span>
          </div>
        ))}
    </div>
  ) : null

function dayOfWeekStats(txns: Transaction[], lookup: Lookup) {
  const totals = Array.from({ length: 7 }, () => 0)
  const counts = Array.from({ length: 7 }, () => 0)
  const dates = Array.from({ length: 7 }, () => new Set<string>())

  for (const t of txns) {
    const spend = isSpend(t, lookup)
    const refund = isCategorizedRefund(t, lookup)
    if (!spend && !refund) continue
    const [y, m, d] = t.date.split("-").map(Number)
    const dow = new Date(y, m - 1, d).getDay()
    if (spend) {
      totals[dow] += t.amount
      counts[dow]++
      dates[dow].add(t.date)
    } else {
      totals[dow] -= t.amount
    }
  }

  return WEEK_ORDER.map((dow) => {
    const total = Math.max(0, Math.round(totals[dow] * 100) / 100)
    const activeDays = dates[dow].size
    return {
      dow,
      day: DAYS[dow],
      total,
      count: counts[dow],
      avgPerActiveDay: activeDays ? Math.round(total / activeDays) : 0,
      isWeekend: dow === 0 || dow === 6,
    }
  })
}

function tagNetGroups(txns: Transaction[], lookup: Lookup): Group[] {
  const map = new Map<string, Group>()
  for (const t of txns) {
    const spend = isSpend(t, lookup)
    const refund = isCategorizedRefund(t, lookup)
    if (!spend && !refund) continue
    const tags = t.tags?.length ? t.tags : ["__untagged__"]
    for (const tg of tags) {
      const g = map.get(tg) ?? { key: tg, amount: 0, count: 0 }
      if (spend) {
        g.amount += t.amount
        g.count++
      } else {
        g.amount -= t.amount
      }
      map.set(tg, g)
    }
  }
  return [...map.values()]
    .map((g) => ({ ...g, amount: Math.round(g.amount * 100) / 100 }))
    .filter((g) => g.amount > 0 || g.count > 0)
    .sort((a, b) => b.amount - a.amount)
}

function MiniBarList({
  groups,
  total,
  label,
  activeKeys,
  onSelect,
  limit = 6,
}: {
  groups: Group[]
  total: number
  label: (k: string) => string
  activeKeys?: string[]
  onSelect?: (k: string) => void
  limit?: number
}) {
  const [all, setAll] = React.useState(false)
  const shown = all ? groups : groups.slice(0, limit)
  if (!groups.length) return <p className="py-4 text-center text-xs text-muted-foreground">No data in this slice.</p>
  return (
    <div className="flex flex-col gap-2">
      {shown.map((g, i) => (
        <button
          key={g.key}
          type="button"
          onClick={() => onSelect?.(g.key)}
          className={cn(
            "flex flex-col gap-1 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-muted/60",
            activeKeys?.includes(g.key) && "bg-muted ring-1 ring-primary/40"
          )}
        >
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="size-2 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
              <span className="truncate font-medium">{label(g.key)}</span>
              <span className="shrink-0 text-muted-foreground">×{g.count}</span>
            </span>
            <span className="shrink-0 tabular-nums">
              {formatMoney(g.amount)}{" "}
              <span className="text-muted-foreground">{total > 0 && g.amount > 0 ? formatPercent(g.amount / total) : ""}</span>
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full"
              style={{ width: `${total > 0 ? Math.min(100, Math.max(0, (g.amount / total) * 100)) : 0}%`, background: PALETTE[i % PALETTE.length] }}
            />
          </div>
        </button>
      ))}
      {groups.length > limit && (
        <Button variant="ghost" size="xs" className="self-start" onClick={() => setAll((v) => !v)}>
          {all ? "Show less" : `Show all ${groups.length}`}
        </Button>
      )}
    </div>
  )
}

export function BreakdownView({ range }: { range: RangeState }) {
  const { config, merchants, lookup } = useAppData()
  const navigate = useNavigate()
  const { transactions, loading } = useTransactions(range.range)
  const [rawFilters, setFilters] = usePersistedState<BreakdownFilters>("breakdown-filters-v2", () => DEFAULT_FILTERS)
  const filters: BreakdownFilters = React.useMemo(() => ({ ...DEFAULT_FILTERS, ...rawFilters }), [rawFilters])
  const [rankDim, setRankDim] = usePersistedState<RankDim>("breakdown-rank-dim", () => "subcategories")
  const [expanded, setExpanded] = React.useState<Set<string>>(() => new Set())

  const setFilter = <K extends keyof BreakdownFilters>(k: K, v: BreakdownFilters[K]) => setFilters((p) => ({ ...DEFAULT_FILTERS, ...p, [k]: v }))

  // Apply all interactive filters onto the range's transactions
  const filtered = React.useMemo(() => {
    const reimbursement: ReimbursementFilter | undefined = filters.scope === "all" ? undefined : filters.scope
    const minVal = filters.minAmount.trim() ? Number(filters.minAmount) : undefined
    const maxVal = filters.maxAmount.trim() ? Number(filters.maxAmount) : undefined
    return filterTransactions(
      transactions,
      {
        search: filters.search || undefined,
        categoryIds: filters.categoryIds.length ? filters.categoryIds : undefined,
        subcategoryIds: filters.subcategoryIds.length ? filters.subcategoryIds : undefined,
        merchantIds: filters.merchantIds.length ? filters.merchantIds : undefined,
        locationIds: filters.locationIds.length ? filters.locationIds : undefined,
        sourceIds: filters.sourceIds.length ? filters.sourceIds : undefined,
        personIds: filters.personIds.length ? filters.personIds : undefined,
        tags: filters.tags.length ? filters.tags : undefined,
        reimbursement,
        reimbursementSubcategoryIds: filters.reimbursementSubcategoryIds.length ? filters.reimbursementSubcategoryIds : undefined,
        minAmount: Number.isFinite(minVal) ? minVal : undefined,
        maxAmount: Number.isFinite(maxVal) ? maxVal : undefined,
      },
      lookup
    )
  }, [transactions, filters, lookup])

  const s = React.useMemo(() => summarize(filtered, lookup), [filtered, lookup])
  const months = monthsBetween(range.range.from, range.range.to)
  const singleMonth = months.length === 1 ? months[0] : null

  // Options for every multi-select filter
  const categoryOptions: MultiSelectOption[] = React.useMemo(
    () =>
      config.categories
        .filter((c) => lookup.types.get(c.typeId)?.kind === "expense" && !c.refund && (!c.archived || filters.categoryIds.includes(c.id)))
        .map((c) => ({ id: c.id, label: c.name })),
    [config.categories, lookup.types, filters.categoryIds]
  )

  const subcategoryOptions: MultiSelectOption[] = React.useMemo(() => {
    const expCatIds = new Set(categoryOptions.map((c) => c.id))
    const allowedCats = filters.categoryIds.length ? new Set(filters.categoryIds) : expCatIds
    const subs = config.subcategories
      .filter((sc) => allowedCats.has(sc.categoryId) && (!sc.archived || filters.subcategoryIds.includes(sc.id)))
      .map((sc) => ({
        id: sc.id,
        label: sc.name,
        hint: categoryName(sc.categoryId, lookup),
      }))
      .sort((a, b) => a.label.localeCompare(b.label))
    return [{ id: NO_LOCATION, label: "No subcategory", italic: true }, ...subs]
  }, [config.subcategories, categoryOptions, filters.categoryIds, filters.subcategoryIds, lookup])

  const merchantOptions: MultiSelectOption[] = React.useMemo(() => {
    const list = merchants
      .filter((m) => !m.archived || filters.merchantIds.includes(m.id))
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((m) => ({
        id: m.id,
        label: m.name,
        hint: m.categoryId ? categoryName(m.categoryId, lookup) : undefined,
        searchText: m.aliases?.join(" "),
        icon: <MerchantAvatar merchantId={m.id} name={m.name} lookup={lookup} size="xs" />,
      }))
    return [{ id: NO_MERCHANT, label: "No merchant", italic: true }, ...list]
  }, [merchants, filters.merchantIds, lookup])

  const locationOptions: MultiSelectOption[] = React.useMemo(() => {
    const list = config.locations
      .filter((l) => !l.archived || filters.locationIds.includes(l.id))
      .map((l) => ({ id: l.id, label: l.name }))
    return [{ id: NO_LOCATION, label: "No place", italic: true }, ...list]
  }, [config.locations, filters.locationIds])

  const sourceOptions: MultiSelectOption[] = React.useMemo(
    () => config.sources.filter((src) => !src.archived || filters.sourceIds.includes(src.id)).map((src) => ({ id: src.id, label: src.name })),
    [config.sources, filters.sourceIds]
  )

  const personOptions: MultiSelectOption[] = React.useMemo(
    () => config.people.filter((p) => !p.archived || filters.personIds.includes(p.id)).map((p) => ({ id: p.id, label: p.name })),
    [config.people, filters.personIds]
  )

  const tagOptions: MultiSelectOption[] = React.useMemo(
    () => config.tags.filter((t) => !t.archived || filters.tags.includes(t.id)).map((t) => ({ id: t.id, label: `#${t.name}` })),
    [config.tags, filters.tags]
  )

  const reimbSubOptions: MultiSelectOption[] = React.useMemo(() => {
    const kindFilter =
      filters.scope === "reimbursable" || filters.scope === "pending" || filters.scope === "reimbursed"
        ? "reimbursable"
        : filters.scope === "non-reimbursable"
          ? "non-reimbursable"
          : null
    const subs = (config.reimbursementSubcategories ?? [])
      .filter((rs) => (!kindFilter || rs.kind === kindFilter) && (!rs.archived || filters.reimbursementSubcategoryIds.includes(rs.id)))
      .map((rs) => ({ id: rs.id, label: rs.name, hint: rs.kind === "reimbursable" ? "Reimb." : "Non-reimb." }))
    return subs.length || filters.reimbursementSubcategoryIds.includes(NO_LOCATION) ? [{ id: NO_LOCATION, label: "No subcategory", italic: true }, ...subs] : []
  }, [config.reimbursementSubcategories, filters.scope, filters.reimbursementSubcategoryIds])

  const byCategory = React.useMemo(() => netGroupSum(filtered, (t) => t.categoryId, lookup), [filtered, lookup])
  const bySubcategory = React.useMemo(
    () =>
      netGroupSum(
        filtered,
        (t) => `${t.categoryId}::${t.subcategoryId ?? ""}`,
        lookup
      ),
    [filtered, lookup]
  )
  const byMerchant = React.useMemo(
    () =>
      netGroupSum(
        filtered.filter((t) => t.merchantId),
        (t) => t.merchantId,
        lookup
      ),
    [filtered, lookup]
  )
  const byLocation = React.useMemo(() => netGroupSum(filtered, (t) => t.locationId ?? NO_LOCATION, lookup), [filtered, lookup])
  const bySource = React.useMemo(() => netGroupSum(filtered, (t) => t.sourceId, lookup), [filtered, lookup])
  const byTag = React.useMemo(() => tagNetGroups(filtered, lookup), [filtered, lookup])
  const byPerson = React.useMemo(
    () =>
      netGroupSum(
        filtered.filter((t) => t.personId),
        (t) => t.personId,
        lookup
      ),
    [filtered, lookup]
  )
  const dowData = React.useMemo(() => dayOfWeekStats(filtered, lookup), [filtered, lookup])

  // Donut auto-drills: Categories -> Subcategories (when category picked) -> Merchants (when subcategory picked)
  const donutMode: "categories" | "subcategories" | "merchants" = filters.subcategoryIds.length > 0 ? "merchants" : filters.categoryIds.length > 0 ? "subcategories" : "categories"
  const donutGroups = React.useMemo(() => {
    const raw =
      donutMode === "merchants"
        ? netGroupSum(filtered, (t) => t.merchantId ?? NO_MERCHANT, lookup)
        : donutMode === "subcategories"
          ? netGroupSum(filtered, (t) => t.subcategoryId ?? NO_LOCATION, lookup)
          : byCategory
    const positive = raw.filter((g) => g.amount > 0)
    if (positive.length <= 7) return positive
    const head = positive.slice(0, 7)
    const rest = positive.slice(7)
    return [...head, { key: "__rest__", amount: Math.round(rest.reduce((a, g) => a + g.amount, 0) * 100) / 100, count: rest.reduce((a, g) => a + g.count, 0) }]
  }, [donutMode, filtered, byCategory, lookup])

  const donutLabel = (k: string) => {
    if (k === "__rest__") return "All others"
    if (donutMode === "merchants") return k === NO_MERCHANT ? "No merchant" : (lookup.merchants.get(k)?.name ?? k)
    if (donutMode === "subcategories") return k === NO_LOCATION ? "No subcategory" : subcategoryName(k, lookup)
    return categoryName(k, lookup)
  }

  const donutData = donutGroups.map((g, i) => ({
    key: g.key,
    name: donutLabel(g.key),
    value: g.amount,
    count: g.count,
    color: PALETTE[i % PALETTE.length],
  }))
  const donutTotal = donutData.reduce((a, d) => a + d.value, 0)

  // Trend chart for the filtered slice
  const trendData = React.useMemo(() => {
    if (singleMonth) return dailySpend(filtered, singleMonth, lookup).map((d) => ({ x: String(d.day), amount: d.amount }))
    return monthlySeries(filtered, range.range, lookup).map((m) => ({ x: m.month, amount: Math.max(0, Math.round(m.total * 100) / 100) }))
  }, [singleMonth, filtered, range.range, lookup])
  const trendAvg = React.useMemo(() => {
    const nonZero = trendData.filter((d) => d.amount > 0)
    return nonZero.length ? Math.round(nonZero.reduce((a, d) => a + d.amount, 0) / nonZero.length) : 0
  }, [trendData])

  // Top 8 individual expenses
  const topTxns = React.useMemo(
    () =>
      filtered
        .filter((t) => isSpend(t, lookup))
        .slice()
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 8),
    [filtered, lookup]
  )

  // Reimbursement breakdown
  const reimbTree = React.useMemo(
    () =>
      REIMBURSEMENT_KINDS.map((kind) => {
        const txns = filtered.filter((t) => reimbursementKindOf(t, lookup) === kind.value)
        const subs = netGroupSum(txns, (t) => t.reimbursementSubcategoryId ?? "", lookup)
        const total = Math.round(txns.reduce((a, t) => a + (isRefund(t, lookup) ? -t.amount : t.amount), 0) * 100) / 100
        return { kind, total, count: txns.filter((t) => isSpend(t, lookup)).length, subs }
      }).filter((x) => x.count > 0 || x.total !== 0),
    [filtered, lookup]
  )

  // Deep-dive accordion rows: per category with gross, refunds, net, avg, and subcategories
  const categoryDetails = React.useMemo(() => {
    return byCategory.map((cat, idx) => {
      const catTxns = filtered.filter((t) => t.categoryId === cat.key && (isSpend(t, lookup) || isCategorizedRefund(t, lookup)))
      const refunds = catTxns.filter((t) => isCategorizedRefund(t, lookup)).reduce((a, t) => a + t.amount, 0)
      const subs = netGroupSum(catTxns, (t) => t.subcategoryId ?? "", lookup)
      return {
        ...cat,
        color: PALETTE[idx % PALETTE.length],
        refunds: Math.round(refunds * 100) / 100,
        avg: cat.count ? Math.round(cat.amount / cat.count) : 0,
        subs,
      }
    })
  }, [byCategory, filtered, lookup])

  // Smart auto-computed insights
  const insights = React.useMemo(() => {
    const out: { icon: React.ComponentType<{ className?: string }>; label: string; detail: string }[] = []
    if (s.netSpent <= 0) return out

    if (byCategory.length >= 3 && filters.categoryIds.length === 0) {
      const top3 = byCategory.slice(0, 3)
      const sum3 = top3.reduce((a, g) => a + Math.max(0, g.amount), 0)
      out.push({
        icon: LayersIcon,
        label: `Top 3 drive ${formatPercent(sum3 / s.netSpent)}`,
        detail: top3.map((g) => categoryName(g.key, lookup)).join(", "),
      })
    }

    const peak = dowData.slice().sort((a, b) => b.total - a.total)[0]
    const wknd = dowData.filter((d) => d.isWeekend)
    const wkdy = dowData.filter((d) => !d.isWeekend)
    const wkndAvg = wknd.reduce((a, d) => a + d.total, 0) / 2
    const wkdyAvg = wkdy.reduce((a, d) => a + d.total, 0) / 5
    if (peak && peak.total > 0) {
      const diffPct = wkdyAvg > 0 ? Math.round(((wkndAvg - wkdyAvg) / wkdyAvg) * 100) : 0
      out.push({
        icon: FlameIcon,
        label: `${peak.day} is your biggest spend day`,
        detail: `${formatMoney(peak.total)} total${diffPct >= 10 ? ` · weekends +${diffPct}% vs weekdays` : diffPct <= -10 ? ` · weekdays +${-diffPct}% vs weekends` : ""}`,
      })
    }

    const forOthers = Math.max(0, s.reimbursableSpent + s.nonReimbursableSpent)
    if (filters.scope === "all" && forOthers > 0) {
      out.push({
        icon: UsersIcon,
        label: `${formatPercent(forOthers / s.netSpent)} spent for others`,
        detail: `${formatMoney(s.personalSpent)} personal · ${formatMoney(forOthers)} for others`,
      })
    }

    const realLocs = byLocation.filter((g) => g.key !== NO_LOCATION && g.amount > 0)
    if (realLocs.length > 1 && filters.locationIds.length === 0) {
      const away = realLocs.slice(1).reduce((a, g) => a + g.amount, 0)
      out.push({
        icon: MapPinIcon,
        label: `${formatMoney(away)} spent outside ${lookup.locations.get(realLocs[0].key) ?? realLocs[0].key}`,
        detail: realLocs
          .slice(1, 4)
          .map((g) => `${lookup.locations.get(g.key) ?? g.key} ${formatMoney(g.amount)}`)
          .join(" · "),
      })
    }

    return out.slice(0, 4)
  }, [s, byCategory, dowData, byLocation, filters.categoryIds.length, filters.scope, filters.locationIds.length, lookup])

  // Ranked horizontal bar chart data based on chosen dimension
  const rankRows = React.useMemo(() => {
    const labelOfSub = (k: string) => {
      const [cid, sid] = k.split("::")
      return sid ? `${subcategoryName(sid, lookup)}${filters.categoryIds.length === 1 ? "" : ` (${categoryName(cid, lookup)})`}` : `${categoryName(cid, lookup)} (none)`
    }
    const mapRows = (gs: Group[], labelFn: (k: string) => string) =>
      gs
        .filter((g) => g.amount > 0)
        .slice(0, 10)
        .map((g, i) => ({
          key: g.key,
          name: labelFn(g.key),
          amount: g.amount,
          count: g.count,
          color: PALETTE[i % PALETTE.length],
        }))

    switch (rankDim) {
      case "subcategories":
        return mapRows(bySubcategory, labelOfSub)
      case "merchants":
        return mapRows(byMerchant, (k) => lookup.merchants.get(k)?.name ?? k)
      case "places":
        return mapRows(byLocation, (k) => (k === NO_LOCATION ? "No place" : (lookup.locations.get(k) ?? k)))
      case "sources":
        return mapRows(bySource, (k) => sourceName(k, lookup))
      case "tags":
        return mapRows(byTag, (k) => (k === "__untagged__" ? "Untagged" : (lookup.tags.get(k) ?? k)))
    }
  }, [rankDim, bySubcategory, byMerchant, byLocation, bySource, byTag, filters.categoryIds.length, lookup])

  const baseParams: Record<string, string | undefined> = {
    ...(range.preset !== "custom" ? { preset: range.preset } : { from: range.range.from, to: range.range.to }),
    q: filters.search || undefined,
    reimbursement: filters.scope !== "all" ? filters.scope : undefined,
    reimbursementSub: filters.reimbursementSubcategoryIds.length === 1 ? filters.reimbursementSubcategoryIds[0] : undefined,
    category: filters.categoryIds.length === 1 ? filters.categoryIds[0] : undefined,
    subcategory: filters.subcategoryIds.length === 1 ? filters.subcategoryIds[0] : undefined,
    merchants: filters.merchantIds.length ? filters.merchantIds.join(",") : undefined,
    location: filters.locationIds.length === 1 ? filters.locationIds[0] : undefined,
    source: filters.sourceIds.length === 1 ? filters.sourceIds[0] : undefined,
    person: filters.personIds.length === 1 ? filters.personIds[0] : undefined,
    tags: filters.tags.length ? filters.tags.join(",") : undefined,
  }
  const drillToTxns = (extra: Record<string, string | undefined> = {}) => navigate("transactions", "list", { ...baseParams, ...extra })

  // Removable active chips
  const chips: { id: string; label: string; remove: () => void }[] = []
  for (const id of filters.categoryIds) chips.push({ id: `cat:${id}`, label: categoryName(id, lookup), remove: () => setFilter("categoryIds", filters.categoryIds.filter((x) => x !== id)) })
  for (const id of filters.subcategoryIds)
    chips.push({ id: `sub:${id}`, label: id === NO_LOCATION ? "No subcategory" : subcategoryName(id, lookup), remove: () => setFilter("subcategoryIds", filters.subcategoryIds.filter((x) => x !== id)) })
  for (const id of filters.merchantIds)
    chips.push({ id: `m:${id}`, label: id === NO_MERCHANT ? "No merchant" : (lookup.merchants.get(id)?.name ?? id), remove: () => setFilter("merchantIds", filters.merchantIds.filter((x) => x !== id)) })
  for (const id of filters.locationIds)
    chips.push({ id: `loc:${id}`, label: id === NO_LOCATION ? "No place" : (lookup.locations.get(id) ?? id), remove: () => setFilter("locationIds", filters.locationIds.filter((x) => x !== id)) })
  for (const id of filters.sourceIds) chips.push({ id: `src:${id}`, label: sourceName(id, lookup), remove: () => setFilter("sourceIds", filters.sourceIds.filter((x) => x !== id)) })
  for (const id of filters.personIds) chips.push({ id: `p:${id}`, label: lookup.people.get(id) ?? id, remove: () => setFilter("personIds", filters.personIds.filter((x) => x !== id)) })
  for (const id of filters.tags) chips.push({ id: `tg:${id}`, label: `#${lookup.tags.get(id) ?? id}`, remove: () => setFilter("tags", filters.tags.filter((x) => x !== id)) })
  for (const id of filters.reimbursementSubcategoryIds)
    chips.push({
      id: `rs:${id}`,
      label: id === NO_LOCATION ? "No subcategory" : reimbursementSubcategoryName(id, lookup),
      remove: () => setFilter("reimbursementSubcategoryIds", filters.reimbursementSubcategoryIds.filter((x) => x !== id)),
    })
  if (filters.minAmount.trim()) chips.push({ id: "min", label: `≥ ₹${filters.minAmount}`, remove: () => setFilter("minAmount", "") })
  if (filters.maxAmount.trim()) chips.push({ id: "max", label: `≤ ₹${filters.maxAmount}`, remove: () => setFilter("maxAmount", "") })

  const activeFilterCount = chips.length + (filters.scope !== "all" ? 1 : 0) + (filters.search.trim() ? 1 : 0)

  const toggleExpand = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  if (loading && !transactions.length) return <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>

  const chartCfg: ChartConfig = { amount: { label: "Net spent", color: PALETTE[0] } }

  return (
    <div className="flex flex-col gap-4">
      {/* Full multi-select filter bar */}
      <Card size="sm" className="overflow-visible">
        <CardContent className="flex flex-col gap-3 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["all", "All expenses"],
                  ["personal", "Personal only"],
                  ["for-others", "For others"],
                  ["reimbursable", "Reimbursable"],
                  ["pending", "Awaiting reimb."],
                  ["reimbursed", "Reimbursed"],
                  ["non-reimbursable", "Non-reimbursable"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setFilters((p) => ({ ...DEFAULT_FILTERS, ...p, scope: val, reimbursementSubcategoryIds: val === "all" || val === "personal" ? [] : p.reimbursementSubcategoryIds }))}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs transition-colors",
                    filters.scope === val ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            {activeFilterCount > 0 && (
              <Button variant="ghost" size="xs" onClick={() => setFilters(DEFAULT_FILTERS)}>
                <XIcon /> Reset ({activeFilterCount})
              </Button>
            )}
          </div>

          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <TextInput
                type="search"
                placeholder="Search merchant, description, notes, place…"
                className="pl-8"
                value={filters.search}
                onChange={(e) => setFilter("search", e.target.value)}
              />
            </div>
            <div className="flex items-center gap-1.5">
              <TextInput
                inputMode="decimal"
                placeholder="Min ₹"
                aria-label="Minimum amount"
                className="w-24 tabular-nums"
                value={filters.minAmount}
                onChange={(e) => setFilter("minAmount", e.target.value.replace(/[^\d.]/g, ""))}
              />
              <span className="text-xs text-muted-foreground">–</span>
              <TextInput
                inputMode="decimal"
                placeholder="Max ₹"
                aria-label="Maximum amount"
                className="w-24 tabular-nums"
                value={filters.maxAmount}
                onChange={(e) => setFilter("maxAmount", e.target.value.replace(/[^\d.]/g, ""))}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            <MultiSelectFilter
              ariaLabel="Categories"
              allLabel="All categories"
              pluralLabel="categories"
              placeholder="Filter categories…"
              options={categoryOptions}
              selected={filters.categoryIds}
              onChange={(ids) => setFilter("categoryIds", ids)}
            />
            <MultiSelectFilter
              ariaLabel="Subcategories"
              allLabel="All subcategories"
              pluralLabel="subcategories"
              placeholder="Filter subcategories…"
              options={subcategoryOptions}
              selected={filters.subcategoryIds}
              onChange={(ids) => setFilter("subcategoryIds", ids)}
            />
            <MultiSelectFilter
              ariaLabel="Merchants"
              allLabel="All merchants"
              pluralLabel="merchants"
              placeholder="Filter merchants…"
              options={merchantOptions}
              selected={filters.merchantIds}
              onChange={(ids) => setFilter("merchantIds", ids)}
            />
            <MultiSelectFilter
              ariaLabel="Places"
              allLabel="All places"
              pluralLabel="places"
              placeholder="Filter places…"
              options={locationOptions}
              selected={filters.locationIds}
              onChange={(ids) => setFilter("locationIds", ids)}
            />
            <MultiSelectFilter
              ariaLabel="Payment sources"
              allLabel="All sources"
              pluralLabel="sources"
              placeholder="Filter sources…"
              options={sourceOptions}
              selected={filters.sourceIds}
              onChange={(ids) => setFilter("sourceIds", ids)}
            />
            <MultiSelectFilter
              ariaLabel="People"
              allLabel="All people"
              pluralLabel="people"
              placeholder="Filter people…"
              options={personOptions}
              selected={filters.personIds}
              onChange={(ids) => setFilter("personIds", ids)}
            />
            <MultiSelectFilter
              ariaLabel="Tags"
              allLabel="All tags"
              pluralLabel="tags"
              placeholder="Filter tags…"
              options={tagOptions}
              selected={filters.tags}
              onChange={(ids) => setFilter("tags", ids)}
            />
            {reimbSubOptions.length > 0 && (
              <MultiSelectFilter
                ariaLabel="Reimbursement subcategories"
                allLabel="All reimb. subcats"
                pluralLabel="reimb. subcats"
                placeholder="Filter reimb. subcats…"
                options={reimbSubOptions}
                selected={filters.reimbursementSubcategoryIds}
                onChange={(ids) => setFilter("reimbursementSubcategoryIds", ids)}
              />
            )}
          </div>

          {chips.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {chips.map((c) => (
                <Badge key={c.id} variant="secondary" className="gap-1">
                  {c.label}
                  <button type="button" aria-label={`Remove ${c.label}`} onClick={c.remove}>
                    <XIcon className="size-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {s.spendCount === 0 && s.refunds === 0 ? (
        <EmptyState
          title="No expenses match these filters"
          action={
            activeFilterCount > 0 ? (
              <Button variant="outline" onClick={() => setFilters(DEFAULT_FILTERS)}>
                Reset filters
              </Button>
            ) : undefined
          }
        >
          Try widening the date range or clearing a filter.
        </EmptyState>
      ) : (
        <>
          {/* KPI strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              label="Net spent"
              icon={ReceiptIcon}
              value={formatMoney(s.netSpent)}
              hint={s.refunds > 0 ? `${formatMoney(s.spent)} gross − ${formatMoney(s.refunds)} refunds` : `${s.spendCount} expenses`}
            />
            <Kpi
              label="Average expense"
              icon={TrendingUpIcon}
              value={formatMoney(s.spendCount ? s.netSpent / s.spendCount : 0)}
              hint={`${s.spendCount} transactions`}
            />
            <Kpi
              label={donutMode === "merchants" ? "Top merchant" : donutMode === "subcategories" ? "Top subcategory" : "Top category"}
              icon={LayersIcon}
              value={donutData[0]?.name ?? "—"}
              hint={donutData[0] ? `${formatMoney(donutData[0].value)} · ${donutTotal ? formatPercent(donutData[0].value / donutTotal) : ""}` : undefined}
            />
            <Kpi
              label="Top merchant"
              icon={StoreIcon}
              value={byMerchant[0] ? (lookup.merchants.get(byMerchant[0].key)?.name ?? byMerchant[0].key) : "—"}
              hint={byMerchant[0] ? `${formatMoney(byMerchant[0].amount)} · ×${byMerchant[0].count}` : undefined}
            />
          </div>

          {/* Smart auto-insights */}
          {insights.length > 0 && (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {insights.map((ins) => {
                const Icon = ins.icon
                return (
                  <div key={ins.label} className="flex items-start gap-2.5 rounded-xl border bg-muted/25 px-3.5 py-2.5">
                    <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold">{ins.label}</div>
                      <div className="truncate text-[11px] text-muted-foreground">{ins.detail}</div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* Row 1: Donut + Filtered Trend */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>
                  {donutMode === "merchants"
                    ? "Share by merchant"
                    : donutMode === "subcategories"
                      ? filters.categoryIds.length === 1
                        ? `${categoryName(filters.categoryIds[0], lookup)} · by subcategory`
                        : "Share by subcategory"
                      : "Share by category"}
                </CardTitle>
                <CardDescription>
                  {donutMode === "categories"
                    ? "Click any category to drill into its subcategories"
                    : donutMode === "subcategories"
                      ? "Click any subcategory to drill into its merchants"
                      : "Click a merchant to filter or view transactions"}
                </CardDescription>
                {(filters.categoryIds.length > 0 || filters.subcategoryIds.length > 0) && (
                  <CardAction>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => (filters.subcategoryIds.length > 0 ? setFilter("subcategoryIds", []) : setFilter("categoryIds", []))}
                    >
                      {filters.subcategoryIds.length > 0 ? "Back to subcategories" : "All categories"}
                    </Button>
                  </CardAction>
                )}
              </CardHeader>
              <CardContent>
                <div className="grid items-center gap-4 sm:grid-cols-[200px_1fr]">
                  <div className="relative mx-auto h-48 w-48">
                    <ChartContainer config={chartCfg} className="aspect-square h-48 w-48">
                      <PieChart>
                        <ChartTooltip content={<Tip />} />
                        <Pie
                          data={donutData}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={56}
                          outerRadius={84}
                          paddingAngle={2}
                          strokeWidth={0}
                          onClick={(_data, idx) => {
                            const entry = donutData[idx]
                            if (!entry?.key || entry.key === "__rest__") return
                            if (donutMode === "categories") setFilter("categoryIds", [entry.key])
                            else if (donutMode === "subcategories") setFilter("subcategoryIds", [entry.key])
                            else setFilter("merchantIds", toggleIn(filters.merchantIds, entry.key))
                          }}
                          className="cursor-pointer"
                        >
                          {donutData.map((d) => (
                            <Cell key={d.key} fill={d.color} />
                          ))}
                        </Pie>
                      </PieChart>
                    </ChartContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="text-[10px] tracking-wide text-muted-foreground uppercase">Net</span>
                      <span className="text-sm font-semibold tabular-nums">{formatCompact(donutTotal)}</span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {donutData.map((d) => (
                      <button
                        key={d.key}
                        type="button"
                        disabled={d.key === "__rest__"}
                        onClick={() => {
                          if (donutMode === "categories") setFilter("categoryIds", [d.key])
                          else if (donutMode === "subcategories") setFilter("subcategoryIds", [d.key])
                          else setFilter("merchantIds", toggleIn(filters.merchantIds, d.key))
                        }}
                        className="flex items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-muted/60 disabled:cursor-default disabled:hover:bg-transparent"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="size-2.5 shrink-0 rounded-full" style={{ background: d.color }} />
                          {donutMode === "merchants" && d.key !== "__rest__" && d.key !== NO_MERCHANT && (
                            <MerchantAvatar merchantId={d.key} name={d.name} lookup={lookup} size="xs" />
                          )}
                          <span className="truncate font-medium">{d.name}</span>
                          <span className="text-muted-foreground">×{d.count}</span>
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {formatMoney(d.value)} <span className="text-muted-foreground">{donutTotal ? formatPercent(d.value / donutTotal) : ""}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{singleMonth ? "Daily spend (filtered)" : "Monthly trend (filtered)"}</CardTitle>
                <CardDescription>Average {formatMoney(trendAvg)} / {singleMonth ? "active day" : "month"}</CardDescription>
                <CardAction>
                  <Button variant="ghost" size="xs" onClick={() => drillToTxns()}>
                    View txns <ArrowUpRightIcon className="size-3.5" />
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent>
                <ChartContainer config={chartCfg} className="aspect-auto h-52 w-full">
                  <AreaChart data={trendData} margin={{ left: 0, right: 8, top: 8 }}>
                    <defs>
                      <linearGradient id="breakdownArea" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={PALETTE[0]} stopOpacity={0.35} />
                        <stop offset="95%" stopColor={PALETTE[0]} stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} />
                    <XAxis
                      dataKey="x"
                      tickLine={false}
                      axisLine={false}
                      tickMargin={6}
                      minTickGap={10}
                      tickFormatter={(v) => (singleMonth ? String(v) : formatShortMonth(String(v)))}
                    />
                    <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => formatCompact(v)} />
                    <ChartTooltip content={<Tip labelFormat={(l) => (singleMonth ? `${l} ${formatShortMonth(singleMonth)}` : formatShortMonth(String(l)))} />} />
                    {trendAvg > 0 && <ReferenceLine y={trendAvg} stroke={PALETTE[2]} strokeDasharray="4 4" strokeOpacity={0.7} />}
                    <Area type="monotone" dataKey="amount" name="Net spent" stroke={PALETTE[0]} strokeWidth={2} fill="url(#breakdownArea)" />
                  </AreaChart>
                </ChartContainer>
              </CardContent>
            </Card>
          </div>

          {/* Row 2: Switchable Top-10 Horizontal Bar Chart + Day-of-Week Pattern */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Top 10 breakdown</CardTitle>
                <CardDescription>Click any bar to cross-filter this page</CardDescription>
                <CardAction>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        ["subcategories", "Subcategories"],
                        ["merchants", "Merchants"],
                        ["places", "Places"],
                        ["sources", "Sources"],
                        ["tags", "Tags"],
                      ] as const
                    ).map(([dim, label]) => (
                      <button
                        key={dim}
                        type="button"
                        onClick={() => setRankDim(dim)}
                        className={cn(
                          "rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                          rankDim === dim ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </CardAction>
              </CardHeader>
              <CardContent>
                {rankRows.length === 0 ? (
                  <p className="py-10 text-center text-xs text-muted-foreground">No data for this dimension.</p>
                ) : (
                  <ChartContainer config={chartCfg} className="aspect-auto h-72 w-full">
                    <BarChart data={rankRows} layout="vertical" margin={{ left: 4, right: 12, top: 4, bottom: 4 }}>
                      <CartesianGrid horizontal={false} />
                      <XAxis type="number" tickLine={false} axisLine={false} tickFormatter={(v: number) => formatCompact(v)} />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={140}
                        interval={0}
                        tickLine={false}
                        axisLine={false}
                        tick={({ x, y, payload }) => {
                          const raw = String(payload?.value ?? "")
                          const label = raw.length > 18 ? `${raw.slice(0, 17)}…` : raw
                          return (
                            <text x={x} y={y} dy="0.35em" textAnchor="end" className="fill-muted-foreground text-xs">
                              {raw !== label && <title>{raw}</title>}
                              {label}
                            </text>
                          )
                        }}
                      />
                      <ChartTooltip content={<Tip />} />
                      <Bar
                        dataKey="amount"
                        name="Net spent"
                        radius={[0, 4, 4, 0]}
                        className="cursor-pointer"
                        onClick={(_data, idx) => {
                          const entry = rankRows[idx]
                          if (!entry?.key) return
                          if (rankDim === "subcategories") {
                            const [, sid] = entry.key.split("::")
                            setFilter("subcategoryIds", toggleIn(filters.subcategoryIds, sid || NO_LOCATION))
                          } else if (rankDim === "merchants") {
                            setFilter("merchantIds", toggleIn(filters.merchantIds, entry.key))
                          } else if (rankDim === "places") {
                            setFilter("locationIds", toggleIn(filters.locationIds, entry.key))
                          } else if (rankDim === "sources") {
                            setFilter("sourceIds", toggleIn(filters.sourceIds, entry.key))
                          } else if (rankDim === "tags" && entry.key !== "__untagged__") {
                            setFilter("tags", toggleIn(filters.tags, entry.key))
                          }
                        }}
                      >
                        {rankRows.map((r) => (
                          <Cell key={r.key} fill={r.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ChartContainer>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Spending by day of week</CardTitle>
                <CardDescription>Spot weekend spikes vs weekday routines</CardDescription>
              </CardHeader>
              <CardContent>
                <ChartContainer config={chartCfg} className="aspect-auto h-64 w-full">
                  <BarChart data={dowData} margin={{ left: 0, right: 4, top: 8 }}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="day" tickLine={false} axisLine={false} />
                    <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => formatCompact(v)} />
                    <ChartTooltip content={<Tip />} />
                    <Bar dataKey="total" name="Net spent" radius={[4, 4, 0, 0]}>
                      {dowData.map((d) => (
                        <Cell key={d.day} fill={d.isWeekend ? PALETTE[2] : PALETTE[1]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ChartContainer>
                <div className="mt-2 flex items-center gap-4 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ background: PALETTE[1] }} /> Weekday
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ background: PALETTE[2] }} /> Weekend
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Row 3: Cross-filter dimension cards */}
          <div className="grid gap-4 md:grid-cols-3">
            <Card size="sm">
              <CardHeader>
                <CardTitle>By place</CardTitle>
                <CardDescription>Click to toggle place filter</CardDescription>
              </CardHeader>
              <CardContent>
                <MiniBarList
                  groups={byLocation}
                  total={s.netSpent}
                  activeKeys={filters.locationIds}
                  label={(k) => (k === NO_LOCATION ? "No place" : (lookup.locations.get(k) ?? k))}
                  onSelect={(k) => setFilter("locationIds", toggleIn(filters.locationIds, k))}
                />
              </CardContent>
            </Card>

            <Card size="sm">
              <CardHeader>
                <CardTitle>By payment source</CardTitle>
                <CardDescription>Click to toggle source filter</CardDescription>
              </CardHeader>
              <CardContent>
                <MiniBarList
                  groups={bySource}
                  total={s.netSpent}
                  activeKeys={filters.sourceIds}
                  label={(k) => sourceName(k, lookup)}
                  onSelect={(k) => setFilter("sourceIds", toggleIn(filters.sourceIds, k))}
                />
              </CardContent>
            </Card>

            <Card size="sm">
              <CardHeader>
                <CardTitle>By tag & people</CardTitle>
                <CardDescription>Click to toggle tag or person</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <MiniBarList
                  groups={byTag.filter((g) => g.key !== "__untagged__")}
                  total={s.netSpent}
                  activeKeys={filters.tags}
                  limit={8}
                  label={(k) => `#${lookup.tags.get(k) ?? k}`}
                  onSelect={(k) => setFilter("tags", toggleIn(filters.tags, k))}
                />
                {byPerson.length > 0 && (
                  <div className="border-t pt-3">
                    <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">People</div>
                    <MiniBarList
                      groups={byPerson}
                      total={s.netSpent}
                      activeKeys={filters.personIds}
                      label={(k) => lookup.people.get(k) ?? k}
                      onSelect={(k) => setFilter("personIds", toggleIn(filters.personIds, k))}
                    />
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Row 4: Expandable Category -> Subcategory Accordion + Top Largest Expenses */}
          <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
            <Card size="sm">
              <CardHeader>
                <CardTitle>Category & subcategory explorer</CardTitle>
                <CardDescription>Expand any category for subcategory breakdown, refunds & averages</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col divide-y">
                {categoryDetails.map((cat) => {
                  const isOpen = expanded.has(cat.key) || filters.categoryIds.length > 0 || filters.subcategoryIds.length > 0
                  const hasSubs = cat.subs.length > 1 || !!cat.subs[0]?.key
                  return (
                    <div key={cat.key} className="py-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => (hasSubs ? toggleExpand(cat.key) : drillToTxns({ category: cat.key }))}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          {hasSubs ? (
                            isOpen ? <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" /> : <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
                          ) : (
                            <span className="size-4 shrink-0" />
                          )}
                          <span className="size-2.5 shrink-0 rounded-full" style={{ background: cat.color }} />
                          <span className="truncate text-sm font-medium">{categoryName(cat.key, lookup)}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">×{cat.count}</span>
                          {cat.refunds > 0 && (
                            <Badge variant="outline" className="hidden h-4 border-positive/40 px-1.5 text-[10px] text-positive sm:inline-flex">
                              −{formatMoney(cat.refunds)}
                            </Badge>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => drillToTxns({ category: cat.key })}
                          className="shrink-0 text-right text-sm font-semibold tabular-nums hover:underline"
                          title={`Avg ${formatMoney(cat.avg)} / txn`}
                        >
                          {formatMoney(cat.amount)}{" "}
                          <span className="text-xs font-normal text-muted-foreground">
                            {s.netSpent > 0 && cat.amount > 0 ? formatPercent(cat.amount / s.netSpent) : ""}
                          </span>
                        </button>
                      </div>
                      {isOpen && hasSubs && (
                        <div className="mt-1.5 flex flex-col gap-1 pl-8">
                          {cat.subs.map((sc) => (
                            <button
                              key={sc.key}
                              type="button"
                              onClick={() => drillToTxns({ category: cat.key, subcategory: sc.key || NO_LOCATION })}
                              className="flex items-baseline justify-between gap-2 rounded px-1.5 py-0.5 text-left text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                            >
                              <span className="truncate">
                                {sc.key ? subcategoryName(sc.key, lookup) : "No subcategory"} <span className="opacity-70">×{sc.count}</span>
                              </span>
                              <span className="shrink-0 tabular-nums">
                                {formatMoney(sc.amount)} <span className="opacity-70">{cat.amount > 0 && sc.amount > 0 ? formatPercent(sc.amount / cat.amount) : ""}</span>
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </CardContent>
            </Card>

            <div className="flex flex-col gap-4">
              <Card size="sm">
                <CardHeader>
                  <CardTitle className="flex items-center gap-1.5">
                    <SparklesIcon className="size-4" /> Largest expenses
                  </CardTitle>
                  <CardDescription>Top individual spends in this slice</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col divide-y">
                  {topTxns.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        const month = monthOf(t.date)
                        navigate("transactions", "list", { from: month, to: month, txn: t.id })
                      }}
                      className="flex items-center justify-between gap-2.5 py-2 text-left hover:bg-muted/40"
                    >
                      <MerchantAvatar merchantId={t.merchantId} name={txnTitle(t, lookup)} lookup={lookup} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{txnTitle(t, lookup)}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {formatDay(t.date)} · {categoryName(t.categoryId, lookup)}
                          {t.subcategoryId ? ` › ${subcategoryName(t.subcategoryId, lookup)}` : ""}
                        </div>
                      </div>
                      <Money value={t.amount} className="shrink-0 text-sm font-semibold" />
                    </button>
                  ))}
                </CardContent>
              </Card>

              {reimbTree.length > 0 && (
                <Card size="sm">
                  <CardHeader>
                    <CardTitle>For others / reimbursement</CardTitle>
                    <CardDescription>Click any row to cross-filter</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col divide-y">
                    {reimbTree.map(({ kind, total, count, subs }) => (
                      <div key={kind.value} className="py-2">
                        <button
                          type="button"
                          onClick={() => setFilter("scope", filters.scope === kind.value ? "all" : kind.value)}
                          className="flex w-full items-baseline justify-between gap-2 text-left text-sm font-medium hover:underline"
                        >
                          <span>
                            {kind.label} <span className="text-xs font-normal text-muted-foreground">×{count}</span>
                          </span>
                          <Money value={total} />
                        </button>
                        <div className="mt-1 flex flex-col gap-0.5 pl-3">
                          {subs.map((sc) => {
                            const subKey = sc.key || NO_LOCATION
                            const active = filters.reimbursementSubcategoryIds.includes(subKey)
                            return (
                              <button
                                key={subKey}
                                type="button"
                                onClick={() => {
                                  const nextIds = toggleIn(filters.reimbursementSubcategoryIds, subKey)
                                  const added = nextIds.includes(subKey)
                                  const scopeMatchesKind =
                                    kind.value === "reimbursable"
                                      ? filters.scope === "reimbursable" || filters.scope === "pending" || filters.scope === "reimbursed"
                                      : filters.scope === "non-reimbursable"
                                  setFilters((p) => ({
                                    ...DEFAULT_FILTERS,
                                    ...p,
                                    reimbursementSubcategoryIds: nextIds,
                                    scope: !sc.key && added && !scopeMatchesKind ? kind.value : p.scope,
                                  }))
                                }}
                                className={cn(
                                  "flex items-baseline justify-between gap-2 text-left text-xs text-muted-foreground hover:text-foreground",
                                  active && "font-medium text-foreground"
                                )}
                              >
                                <span className="truncate">
                                  {sc.key ? reimbursementSubcategoryName(sc.key, lookup) : "No subcategory"} ×{sc.count}
                                </span>
                                <Money value={sc.amount} />
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
