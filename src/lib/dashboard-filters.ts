import { currentMonth, daysInMonth, monthOf, monthsBetween, todayYmd, type MonthRange } from "./dates"
import { netGroupSum, type Group } from "./analytics"
import { isCategorizedRefund, isRefund, isReimbursable, isSpend, kindOf, type Lookup } from "./taxonomy"
import type { AppConfig, Transaction, TypeKind } from "./types"

export type OverviewKpiId = "inflow" | "spent" | "avg-per-day" | "invested" | "transfers" | "pending"

export const OVERVIEW_KPI_LABELS: Record<OverviewKpiId, string> = {
  inflow: "Inflow",
  spent: "Spent",
  "avg-per-day": "Avg per day",
  invested: "Invested",
  transfers: "Transfers",
  pending: "Awaiting reimbursement",
}

export type NowRef = { month: string; day: number }

const pad = (n: number) => String(n).padStart(2, "0")
const r2 = (n: number) => Math.round(n * 100) / 100

export function toggleSelection<T>(items: readonly T[], item: T): T[] {
  return items.includes(item) ? items.filter((x) => x !== item) : [...items, item]
}

export function matchesOverviewKpi(t: Transaction, kpi: OverviewKpiId, lookup: Lookup): boolean {
  switch (kpi) {
    case "inflow":
      return kindOf(t, lookup) === "income"
    case "spent":
    case "avg-per-day":
      return isSpend(t, lookup) || isRefund(t, lookup)
    case "invested":
      return kindOf(t, lookup) === "investment"
    case "transfers":
      return kindOf(t, lookup) === "transfer" && !isRefund(t, lookup)
    case "pending":
      return isSpend(t, lookup) && isReimbursable(t, lookup) && !t.reimbursed
  }
}

/** Matches a transaction against active Overview KPI filters; empty selection defaults to spending. */
export function matchesOverviewKpis(t: Transaction, selectedKpis: readonly OverviewKpiId[], lookup: Lookup): boolean {
  if (selectedKpis.length === 0) return isSpend(t, lookup) || isRefund(t, lookup)
  return selectedKpis.some((k) => matchesOverviewKpi(t, k, lookup))
}

export function filterBySelectedPeriods(txns: Transaction[], selectedPeriods: readonly string[], mode: "month" | "day"): Transaction[] {
  if (selectedPeriods.length === 0) return txns
  const set = new Set(selectedPeriods)
  return txns.filter((t) => set.has(mode === "month" ? monthOf(t.date) : t.date))
}

export function elapsedDaysForPeriods(months: readonly string[], selectedPeriods: readonly string[], mode: "month" | "day", now?: NowRef): number {
  const curMonth = now?.month ?? currentMonth()
  const curDay = now?.day ?? Number(todayYmd().slice(8))
  if (mode === "day") {
    if (selectedPeriods.length > 0) return selectedPeriods.length
    const single = months[0]
    if (!single) return 0
    return single === curMonth ? curDay : daysInMonth(single)
  }
  const activeMonths = selectedPeriods.length > 0 ? months.filter((m) => selectedPeriods.includes(m)) : months
  return activeMonths.reduce((a, m) => a + (m === curMonth ? curDay : daysInMonth(m)), 0)
}

export type OverviewChartPoint = { key: string; x: string | number; amount: number }

export function overviewPeriodSeries(
  txns: Transaction[],
  range: MonthRange,
  single: string | null,
  selectedKpis: readonly OverviewKpiId[],
  lookup: Lookup,
  now?: NowRef
): OverviewChartPoint[] {
  const curMonth = now?.month ?? currentMonth()
  const curDay = now?.day ?? Number(todayYmd().slice(8))

  if (single) {
    const days: OverviewChartPoint[] = Array.from({ length: daysInMonth(single) }, (_, i) => ({
      key: `${single}-${pad(i + 1)}`,
      x: i + 1,
      amount: 0,
    }))
    for (const t of txns) {
      if (monthOf(t.date) !== single) continue
      if (!matchesOverviewKpis(t, selectedKpis, lookup)) continue
      const idx = Number(t.date.slice(8, 10)) - 1
      if (idx < 0 || idx >= days.length) continue
      if (isRefund(t, lookup)) {
        if (isCategorizedRefund(t, lookup)) days[idx].amount -= t.amount
      } else {
        days[idx].amount += t.amount
      }
    }
    for (const d of days) d.amount = Math.max(0, r2(d.amount))
    return days
  }

  const buckets = new Map<string, OverviewChartPoint>(
    monthsBetween(range.from, range.to).map((m) => [m, { key: m, x: m, amount: 0 }])
  )
  for (const t of txns) {
    if (!matchesOverviewKpis(t, selectedKpis, lookup)) continue
    const bucket = buckets.get(monthOf(t.date))
    if (!bucket) continue
    if (isRefund(t, lookup)) bucket.amount -= t.amount
    else bucket.amount += t.amount
  }

  const perDayOnly = selectedKpis.length === 1 && selectedKpis[0] === "avg-per-day"
  const out: OverviewChartPoint[] = []
  for (const b of buckets.values()) {
    let amount = b.amount
    if (perDayOnly) {
      const elapsed = b.key === curMonth ? curDay : daysInMonth(b.key)
      amount = elapsed > 0 ? amount / elapsed : 0
    }
    out.push({ ...b, amount: Math.max(0, r2(amount)) })
  }
  return out
}

export function overviewKpiTotal(txns: Transaction[], selectedKpis: readonly OverviewKpiId[], lookup: Lookup): number {
  let total = 0
  for (const t of txns) {
    if (!matchesOverviewKpis(t, selectedKpis, lookup)) continue
    if (isRefund(t, lookup)) total -= t.amount
    else total += t.amount
  }
  return r2(total)
}

export function overviewGroupSum(
  txns: Transaction[],
  keyOf: (t: Transaction) => string | undefined,
  selectedKpis: readonly OverviewKpiId[],
  lookup: Lookup
): Group[] {
  if (selectedKpis.length === 0) return netGroupSum(txns, keyOf, lookup)
  const map = new Map<string, Group>()
  for (const t of txns) {
    if (!matchesOverviewKpis(t, selectedKpis, lookup)) continue
    const refund = isRefund(t, lookup)
    if (refund && !isCategorizedRefund(t, lookup)) continue
    const key = keyOf(t) ?? ""
    const g = map.get(key) ?? { key, amount: 0, count: 0 }
    if (refund) {
      g.amount -= t.amount
    } else {
      g.amount += t.amount
      g.count++
    }
    map.set(key, g)
  }
  return [...map.values()]
    .map((g) => ({ ...g, amount: r2(g.amount) }))
    .filter((g) => g.amount > 0 || g.count > 0)
    .sort((a, b) => b.amount - a.amount)
}

export type OverviewDrillRange = { preset: string; range: MonthRange }

export function overviewDrillParams(
  range: OverviewDrillRange,
  scope: "all" | "personal" | "for-others",
  selectedPeriods: readonly string[],
  single: string | null,
  selectedKpis: readonly OverviewKpiId[],
  config: AppConfig
): Record<string, string | undefined> {
  const params: Record<string, string | undefined> = {}

  if (selectedPeriods.length === 0) {
    if (range.preset !== "custom") params.preset = range.preset
    else {
      params.from = range.range.from
      params.to = range.range.to
    }
  } else if (single) {
    params.from = single
    params.to = single
    params.dates = [...selectedPeriods].sort().join(",")
  } else {
    const sorted = [...selectedPeriods].sort()
    const from = sorted[0]
    const to = sorted[sorted.length - 1]
    params.from = from
    params.to = to
    if (monthsBetween(from, to).length !== sorted.length) {
      params.months = sorted.join(",")
    }
  }

  if (selectedKpis.length === 1 && selectedKpis[0] === "pending") {
    params.reimbursement = "pending"
  } else {
    if (scope !== "all") params.reimbursement = scope
    if (selectedKpis.length > 0) {
      const kinds = new Set<TypeKind>()
      for (const k of selectedKpis) {
        if (k === "inflow") kinds.add("income")
        else if (k === "invested") kinds.add("investment")
        else if (k === "transfers") kinds.add("transfer")
        else kinds.add("expense")
      }
      const typeIds = config.types.filter((t) => kinds.has(t.kind)).map((t) => t.id)
      if (typeIds.length === 1) params.type = typeIds[0]
      else if (typeIds.length > 1) params.types = typeIds.join(",")
    }
  }

  return params
}
