import { budgetStatuses, budgetTotals, type BudgetStatus } from "./budgets"
import {
  monthlySeries,
  netGroupSum,
  summarize,
  type Summary,
} from "./analytics"
import {
  currentMonth,
  daysInMonth,
  monthOf,
  monthsBetween,
  todayYmd,
  type MonthRange,
} from "./dates"
import {
  formatCompact,
  formatMoney,
  formatPercent,
  formatShortMonth,
} from "./format"
import {
  categoryName,
  isCategorizedRefund,
  isForOthers,
  isRefund,
  isSpend,
  sourceName,
  subcategoryName,
  txnTitle,
  type Lookup,
} from "./taxonomy"
import type { Budget, Transaction } from "./types"

export type TrendScope = "all" | "personal" | "for-others"

export function scopeTransactions(
  txns: Transaction[],
  scope: TrendScope,
  lookup: Lookup
): Transaction[] {
  if (scope === "all") return txns
  if (scope === "personal") return txns.filter((t) => !isForOthers(t, lookup))
  return txns.filter((t) => isForOthers(t, lookup))
}

const r2 = (n: number) => Math.round(n * 100) / 100

export function median(values: readonly number[]): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid]
}

function splitHalfMomentum(series: readonly number[]): {
  pct: number | null
  delta: number
} {
  if (series.length < 2) return { pct: null, delta: 0 }
  const mid = Math.floor(series.length / 2)
  const earlier = series.slice(0, mid)
  const recent = series.slice(mid)
  const earlierAvg = earlier.reduce((a, b) => a + b, 0) / earlier.length
  const recentAvg = recent.reduce((a, b) => a + b, 0) / recent.length
  const delta = r2(recentAvg - earlierAvg)
  const pct = earlierAvg >= 50 ? (recentAvg - earlierAvg) / earlierAvg : null
  return { pct, delta }
}

export type TrendMonthRow = {
  month: string
  isCurrent: boolean
  elapsedDays: number
  totalDays: number
  hasActivity: boolean
  netSpent: number
  grossSpent: number
  refunds: number
  txCount: number
  avgTicket: number
  dailyBurn: number
  projectedSpend: number
  income: number
  invested: number
  bankInvested: number
  payrollInvested: number
  epfInvested: number
  npsInvested: number
  netCashflow: number
  savingsRate: number | null
  byCategory: Record<string, number>
  topCategory: { categoryId: string; amount: number } | null
  rolling3: number | null
  vsAvgPct: number | null
  momPct: number | null
  momDelta: number | null
}

export type SubcategoryTrend = {
  subcategoryId: string
  name: string
  total: number
  avg: number
  count: number
  share: number
  monthly: number[]
}

export type CategoryTrend = {
  categoryId: string
  name: string
  total: number
  avg: number
  share: number
  txCount: number
  activeMonthCount: number
  monthly: { month: string; amount: number; isCurrent: boolean }[]
  peak: { month: string; amount: number } | null
  momentumPct: number | null
  momentumDelta: number
  subcategories: SubcategoryTrend[]
  topMerchants: {
    merchantId: string
    name: string
    total: number
    count: number
  }[]
}

/** Sentinel subcategory key matching transactions without a subcategory set. */
export const NO_SUBCATEGORY = "__none__"

export type CategoryDeepDiveSubcategory = SubcategoryTrend & {
  /** Non-empty key (`subcategoryId || NO_SUBCATEGORY`). */
  key: string
  selected: boolean
  /** Share of the currently selected total (0 when excluded or selected total <= 0). */
  filteredShare: number
}

export type CategoryDeepDive = {
  categoryId: string
  name: string
  isFiltered: boolean
  totalSubcategoryCount: number
  selectedSubcategoryCount: number
  total: number
  shareOfCategory: number
  avg: number
  txCount: number
  activeMonthCount: number
  momentumPct: number | null
  momentumDelta: number
  monthly: { month: string; amount: number; isCurrent: boolean }[]
  peak: { month: string; amount: number } | null
  subcategories: CategoryDeepDiveSubcategory[]
  topMerchants: {
    merchantId: string
    name: string
    total: number
    count: number
  }[]
}

export type RecurringTrendItem = {
  key: string
  label: string
  merchantId?: string
  categoryId: string
  subcategoryId?: string
  monthsSeen: number
  totalMonths: number
  totalAmount: number
  typicalAmount: number
  latestAmount: number
  latestMonth: string
  prevAmount: number | null
  driftAmount: number
  driftPct: number | null
  seenInCurrentMonth: boolean
  isTaggedRecurring: boolean
}

export type CumulativePaceResult = {
  months: string[]
  latestMonth: string | null
  prevMonth: string | null
  cutoffDay: number
  series: Array<Record<string, number | string | null>>
  comparison: {
    latestMonth: string
    cutoffDay: number
    latestAmount: number
    typicalAmount: number
    diffAmount: number
    diffPct: number | null
    projectedMonthEnd: number | null
  } | null
}

export type HeatmapDay = {
  date: string
  month: string
  dow: number
  netSpent: number
  count: number
  topTitle: string | null
  isFuture: boolean
  level: 0 | 1 | 2 | 3 | 4
}

export type DailyHeatmapResult = {
  days: HeatmapDay[]
  weeks: (HeatmapDay | null)[][]
  monthLabels: { weekIndex: number; label: string }[]
  thresholds: [number, number, number, number]
  elapsedDays: number
  noSpendDays: number
  noSpendPct: number
  longestNoSpendStreak: number
  weekdayAvg: number
  weekendAvg: number
  weekendDiffPct: number | null
  maxDay: HeatmapDay | null
}

export type TicketBucket = {
  id: "micro" | "everyday" | "mid" | "big"
  label: string
  rangeLabel: string
  count: number
  total: number
  share: number
}

export type TicketDistribution = {
  buckets: TicketBucket[]
  avgTicket: number
  medianTicket: number
  earlierAvgTicket: number | null
  recentAvgTicket: number | null
  avgTicketChangePct: number | null
  totalTxns: number
}

export type BudgetHistoryRow = {
  budget: Budget
  label: string
  cells: BudgetStatus[]
  avgRatio: number
  avgSpent: number
  monthsUnder: number
  monthsOver: number
  activeMonths: number
}

export type BudgetHistoryResult = {
  months: string[]
  monthlyTotals: {
    month: string
    limit: number
    spent: number
    remaining: number
    ratio: number
    state: "ok" | "warning" | "over"
  }[]
  rows: BudgetHistoryRow[]
  monthsOnTrack: number
  activeBudgetMonths: number
  avgUtilization: number
  totalSavedUnder: number
}

export type DimensionTrendKey = "merchants" | "sources" | "tags" | "locations"

export type DimensionTrendRow = {
  key: string
  label: string
  total: number
  avg: number
  share: number
  count: number
  activeMonthCount: number
  monthly: number[]
  momentumPct: number | null
}

export type TrendInsight = {
  id: string
  tone: "positive" | "negative" | "warning" | "info"
  title: string
  detail: string
  action?:
    | { type: "focus-category"; categoryId: string }
    | { type: "txns-month"; month: string }
}

export type TrendsAnalysis = {
  months: string[]
  curMonth: string
  today: string
  todayDay: number
  hasCurrentMonth: boolean
  canExcludePartial: boolean
  excludingPartial: boolean
  summary: Summary
  avgSpend: number
  medianSpend: number
  avgIncome: number
  avgInvested: number
  avgSavingsRate: number | null
  investToSpendRatio: number | null
  minMonth: TrendMonthRow | null
  maxMonth: TrendMonthRow | null
  volatilityCv: number
  consistencyLabel: "Steady" | "Moderate" | "Spiky"
  trendChangePct: number | null
  trendDirection: "rising" | "cooling" | "steady"
  latestCompleteMom: {
    month: string
    prevMonth: string
    pct: number
    delta: number
  } | null
  benchmarkMonths: TrendMonthRow[]
  monthRows: TrendMonthRow[]
  categories: CategoryTrend[]
  recurring: RecurringTrendItem[]
  recurringMonthlyTotal: number
  variableMonthlyAvg: number
  pace: CumulativePaceResult
  heatmap: DailyHeatmapResult
  tickets: TicketDistribution
  budgetHistory: BudgetHistoryResult | null
  insights: TrendInsight[]
}

const RECURRING_SUBCATEGORIES = new Set([
  "rent",
  "water",
  "laundry",
  "toiletries",
  "utilities",
  "gym",
  "health-insurance",
  "ai-subscription",
  "storage",
  "recharges",
  "ott-streaming",
  "memberships",
  "apps-software",
  "vehicle-insurance",
])

export function computeTrendsAnalysis({
  transactions,
  budgets,
  range,
  lookup,
  excludeCurrentPartial = true,
  now = new Date(),
}: {
  transactions: Transaction[]
  budgets: Budget[]
  range: MonthRange
  lookup: Lookup
  excludeCurrentPartial?: boolean
  now?: Date
}): TrendsAnalysis {
  const curMonth = currentMonth(now)
  const today = todayYmd(now)
  const todayDay = Number(today.slice(8, 10))
  const months = monthsBetween(range.from, range.to)
  const hasCurrentMonth = months.includes(curMonth)
  const rawSeries = monthlySeries(transactions, range, lookup)
  const summary = summarize(transactions, lookup)

  // Pre-group month-level spend counts & gross/refunds in O(N)
  const monthMeta = new Map<
    string,
    { gross: number; refunds: number; txCount: number }
  >()
  for (const m of months) monthMeta.set(m, { gross: 0, refunds: 0, txCount: 0 })
  for (const t of transactions) {
    const meta = monthMeta.get(monthOf(t.date))
    if (!meta) continue
    if (isSpend(t, lookup)) {
      meta.gross += t.amount
      meta.txCount++
    } else if (isRefund(t, lookup)) {
      meta.refunds += t.amount
    }
  }

  const baseRows: TrendMonthRow[] = rawSeries.map((r) => {
    const isCurrent = r.month === curMonth
    const totalDays = daysInMonth(r.month)
    const elapsedDays = isCurrent ? Math.min(todayDay, totalDays) : totalDays
    const meta = monthMeta.get(r.month) ?? { gross: 0, refunds: 0, txCount: 0 }
    const netSpent = r2(r.total)
    const hasActivity = meta.txCount > 0 || netSpent !== 0

    let topCategory: { categoryId: string; amount: number } | null = null
    for (const [cid, amt] of Object.entries(r.byCategory)) {
      if (amt > 0 && (!topCategory || amt > topCategory.amount)) {
        topCategory = { categoryId: cid, amount: r2(amt) }
      }
    }

    const rawSr = r.income >= 1000 ? (r.income - r.total) / r.income : null
    const savingsRate = rawSr !== null && rawSr >= -2 ? rawSr : null
    const dailyBurn = elapsedDays > 0 ? netSpent / elapsedDays : 0
    const projectedSpend =
      isCurrent && elapsedDays > 0 ? dailyBurn * totalDays : netSpent

    return {
      month: r.month,
      isCurrent,
      elapsedDays,
      totalDays,
      hasActivity,
      netSpent,
      grossSpent: r2(meta.gross),
      refunds: r2(meta.refunds),
      txCount: meta.txCount,
      avgTicket: meta.txCount > 0 ? r2(netSpent / meta.txCount) : 0,
      dailyBurn: r2(dailyBurn),
      projectedSpend: r2(projectedSpend),
      income: r2(r.income),
      invested: r2(r.invested),
      bankInvested: r2(r.bankInvested),
      payrollInvested: r2(r.payrollInvested),
      epfInvested: r2(r.epfInvested),
      npsInvested: r2(r.npsInvested),
      netCashflow: r2(r.netCashflow),
      savingsRate,
      byCategory: r.byCategory,
      topCategory,
      rolling3: null,
      vsAvgPct: null,
      momPct: null,
      momDelta: null,
    }
  })

  const activeRows = baseRows.filter((r) => r.hasActivity)
  const completedActive = activeRows.filter((r) => !r.isCurrent)
  const canExcludePartial = hasCurrentMonth && completedActive.length >= 2
  const excludingPartial = excludeCurrentPartial && canExcludePartial
  const benchmarkMonths = excludingPartial ? completedActive : activeRows

  const avgSpend = benchmarkMonths.length
    ? r2(
        benchmarkMonths.reduce((a, r) => a + r.netSpent, 0) /
          benchmarkMonths.length
      )
    : 0
  const medianSpend = r2(median(benchmarkMonths.map((r) => r.netSpent)))

  const incomeMonths = activeRows.filter((r) => r.income > 0 || !r.isCurrent)
  const avgIncome = incomeMonths.length
    ? r2(incomeMonths.reduce((a, r) => a + r.income, 0) / incomeMonths.length)
    : 0
  const investMonths = benchmarkMonths.length ? benchmarkMonths : activeRows
  const avgInvested = investMonths.length
    ? r2(investMonths.reduce((a, r) => a + r.invested, 0) / investMonths.length)
    : 0

  const rawPeriodSr =
    summary.income >= 1000
      ? (summary.income - summary.netSpent) / summary.income
      : null
  const avgSavingsRate =
    rawPeriodSr !== null && rawPeriodSr >= -2 ? rawPeriodSr : null
  const investToSpendRatio =
    summary.netSpent > 0 ? summary.invested / summary.netSpent : null

  const sortedBySpend = [...benchmarkMonths].sort(
    (a, b) => a.netSpent - b.netSpent
  )
  const minMonth = sortedBySpend[0] ?? null
  const maxMonth = sortedBySpend[sortedBySpend.length - 1] ?? null

  const variance =
    benchmarkMonths.length >= 2
      ? benchmarkMonths.reduce((a, r) => a + (r.netSpent - avgSpend) ** 2, 0) /
        benchmarkMonths.length
      : 0
  const stdDev = Math.sqrt(variance)
  const volatilityCv = avgSpend > 0 ? stdDev / avgSpend : 0
  const consistencyLabel =
    volatilityCv <= 0.15 ? "Steady" : volatilityCv <= 0.3 ? "Moderate" : "Spiky"

  const { pct: trendChangePct } = splitHalfMomentum(
    benchmarkMonths.map((r) => r.netSpent)
  )
  const trendDirection =
    trendChangePct === null || Math.abs(trendChangePct) < 0.05
      ? "steady"
      : trendChangePct > 0
        ? "rising"
        : "cooling"

  // Fill rolling3, vsAvgPct, momPct across monthRows
  const activeHistory: TrendMonthRow[] = []
  let prevActive: TrendMonthRow | null = null
  const monthRows = baseRows.map((r) => {
    let rolling3: number | null = null
    if (r.hasActivity) {
      activeHistory.push(r)
      const win = activeHistory.slice(-3)
      rolling3 = r2(win.reduce((a, x) => a + x.netSpent, 0) / win.length)
    }
    const vsAvgPct =
      avgSpend > 0 && r.hasActivity ? (r.netSpent - avgSpend) / avgSpend : null
    const momDelta =
      prevActive && r.hasActivity ? r2(r.netSpent - prevActive.netSpent) : null
    const momPct =
      prevActive && r.hasActivity && prevActive.netSpent > 0
        ? (r.netSpent - prevActive.netSpent) / prevActive.netSpent
        : null
    if (r.hasActivity) prevActive = r
    return { ...r, rolling3, vsAvgPct, momPct, momDelta }
  })

  // Latest complete MoM (or latest active MoM if fewer than 2 complete)
  const momCandidates = monthRows.filter(
    (r) =>
      r.hasActivity && r.momPct !== null && (!excludingPartial || !r.isCurrent)
  )
  const latestMomRow = momCandidates[momCandidates.length - 1] ?? null
  const latestCompleteMom = latestMomRow
    ? {
        month: latestMomRow.month,
        prevMonth:
          monthRows
            .filter((r) => r.hasActivity && r.month < latestMomRow.month)
            .slice(-1)[0]?.month ?? "",
        pct: latestMomRow.momPct!,
        delta: latestMomRow.momDelta!,
      }
    : null

  const categories = computeCategoryTrends(
    monthRows,
    benchmarkMonths,
    transactions,
    lookup
  )
  const recurring = computeRecurringTrends(
    transactions,
    months,
    curMonth,
    lookup
  )
  const recurringMonthlyTotal = r2(
    recurring.reduce((a, item) => a + item.typicalAmount, 0)
  )
  const variableMonthlyAvg = r2(Math.max(0, avgSpend - recurringMonthlyTotal))
  const pace = computeCumulativePace(
    transactions,
    months,
    lookup,
    curMonth,
    todayDay
  )
  const heatmap = computeDailyHeatmap(
    transactions,
    range,
    lookup,
    curMonth,
    today
  )
  const tickets = computeTicketDistribution(
    transactions,
    benchmarkMonths,
    lookup
  )
  const budgetHistory = budgets.length
    ? computeBudgetHistory(budgets, transactions, months, lookup)
    : null

  const core: Omit<TrendsAnalysis, "insights"> = {
    months,
    curMonth,
    today,
    todayDay,
    hasCurrentMonth,
    canExcludePartial,
    excludingPartial,
    summary,
    avgSpend,
    medianSpend,
    avgIncome,
    avgInvested,
    avgSavingsRate,
    investToSpendRatio,
    minMonth,
    maxMonth,
    volatilityCv,
    consistencyLabel,
    trendChangePct,
    trendDirection,
    latestCompleteMom,
    benchmarkMonths,
    monthRows,
    categories,
    recurring,
    recurringMonthlyTotal,
    variableMonthlyAvg,
    pace,
    heatmap,
    tickets,
    budgetHistory,
  }

  return {
    ...core,
    insights: generateTrendInsights(core, lookup),
  }
}

export function computeCategoryTrends(
  monthRows: TrendMonthRow[],
  benchmarkMonths: TrendMonthRow[],
  transactions: Transaction[],
  lookup: Lookup
): CategoryTrend[] {
  const byCat = netGroupSum(transactions, (t) => t.categoryId, lookup)
  const totalNet = Math.max(
    0,
    byCat.reduce((a, g) => a + Math.max(0, g.amount), 0)
  )
  const benchSet = new Set(benchmarkMonths.map((r) => r.month))
  const benchRows = monthRows.filter((r) => benchSet.has(r.month))
  const denom =
    benchRows.length || monthRows.filter((r) => r.hasActivity).length || 1

  return byCat.map((g) => {
    const catId = g.key
    const catTxns = transactions.filter(
      (t) =>
        t.categoryId === catId &&
        (isSpend(t, lookup) || isCategorizedRefund(t, lookup))
    )
    const monthly = monthRows.map((r) => ({
      month: r.month,
      amount: r2(Math.max(0, r.byCategory[catId] ?? 0)),
      isCurrent: r.isCurrent,
    }))
    const benchSeries = benchRows.map((r) =>
      Math.max(0, r.byCategory[catId] ?? 0)
    )
    const benchTotal = benchSeries.reduce((a, x) => a + x, 0)
    const avg = r2(benchTotal / denom)
    const activeMonthCount = monthly.filter((m) => m.amount > 0).length
    const { pct: momentumPct, delta: momentumDelta } =
      splitHalfMomentum(benchSeries)

    const peakSource = benchRows.length
      ? monthly.filter((m) => benchSet.has(m.month))
      : monthly
    const peak =
      peakSource
        .filter((m) => m.amount > 0)
        .sort((a, b) => b.amount - a.amount)[0] ?? null

    // Subcategories for this category
    const subMap = new Map<
      string,
      { total: number; count: number; byMonth: Map<string, number> }
    >()
    for (const t of catTxns) {
      const subId = t.subcategoryId ?? ""
      const entry = subMap.get(subId) ?? {
        total: 0,
        count: 0,
        byMonth: new Map(),
      }
      const m = monthOf(t.date)
      if (isSpend(t, lookup)) {
        entry.total += t.amount
        entry.count++
        entry.byMonth.set(m, (entry.byMonth.get(m) ?? 0) + t.amount)
      } else {
        entry.total -= t.amount
        entry.byMonth.set(m, (entry.byMonth.get(m) ?? 0) - t.amount)
      }
      subMap.set(subId, entry)
    }

    const subcategories: SubcategoryTrend[] = [...subMap.entries()]
      .map(([subId, entry]) => {
        const subBenchSum = benchRows.reduce(
          (a, r) => a + Math.max(0, entry.byMonth.get(r.month) ?? 0),
          0
        )
        return {
          subcategoryId: subId,
          name: subId ? subcategoryName(subId, lookup) : "No subcategory",
          total: r2(entry.total),
          avg: r2(subBenchSum / denom),
          count: entry.count,
          share: g.amount > 0 ? Math.max(0, entry.total) / g.amount : 0,
          monthly: monthRows.map((r) =>
            r2(Math.max(0, entry.byMonth.get(r.month) ?? 0))
          ),
        }
      })
      .filter((s) => s.total > 0 || s.count > 0)
      .sort((a, b) => b.total - a.total)

    const topMerchants = netGroupSum(
      catTxns.filter((t) => t.merchantId),
      (t) => t.merchantId,
      lookup
    )
      .slice(0, 5)
      .map((m) => ({
        merchantId: m.key,
        name: lookup.merchants.get(m.key)?.name ?? m.key,
        total: m.amount,
        count: m.count,
      }))

    return {
      categoryId: catId,
      name: categoryName(catId, lookup),
      total: g.amount,
      avg,
      share: totalNet > 0 ? Math.max(0, g.amount) / totalNet : 0,
      txCount: g.count,
      activeMonthCount,
      monthly,
      peak: peak ? { month: peak.month, amount: peak.amount } : null,
      momentumPct,
      momentumDelta,
      subcategories,
      topMerchants,
    }
  })
}

/**
 * Recompute Category Deep-Dive metrics (spend, monthly curve, avg, peak, momentum,
 * and top merchants) restricted to `selectedSubIds`. Passing `null` (or all keys)
 * keeps the unfiltered category view.
 */
export function computeCategoryDeepDive({
  category,
  selectedSubIds,
  monthRows,
  benchmarkMonths,
  transactions,
  lookup,
}: {
  category: CategoryTrend
  selectedSubIds: readonly string[] | null
  monthRows: TrendMonthRow[]
  benchmarkMonths: TrendMonthRow[]
  transactions: Transaction[]
  lookup: Lookup
}): CategoryDeepDive {
  const allKeys = category.subcategories.map(
    (sc) => sc.subcategoryId || NO_SUBCATEGORY
  )
  const allKeySet = new Set(allKeys)
  const selectedSet =
    selectedSubIds === null
      ? allKeySet
      : new Set(selectedSubIds.filter((id) => allKeySet.has(id)))
  const isFiltered = allKeys.length > 0 && selectedSet.size < allKeys.length

  if (!isFiltered) {
    return {
      categoryId: category.categoryId,
      name: category.name,
      isFiltered: false,
      totalSubcategoryCount: allKeys.length,
      selectedSubcategoryCount: allKeys.length,
      total: category.total,
      shareOfCategory: 1,
      avg: category.avg,
      txCount: category.txCount,
      activeMonthCount: category.activeMonthCount,
      momentumPct: category.momentumPct,
      momentumDelta: category.momentumDelta,
      monthly: category.monthly,
      peak: category.peak,
      subcategories: category.subcategories.map((sc) => ({
        ...sc,
        key: sc.subcategoryId || NO_SUBCATEGORY,
        selected: true,
        filteredShare: sc.share,
      })),
      topMerchants: category.topMerchants,
    }
  }

  const filteredTxns =
    selectedSet.size === 0
      ? []
      : transactions.filter(
          (t) =>
            t.categoryId === category.categoryId &&
            (isSpend(t, lookup) || isCategorizedRefund(t, lookup)) &&
            selectedSet.has(t.subcategoryId || NO_SUBCATEGORY)
        )

  const byMonth = new Map<string, number>()
  let rawTotal = 0
  let txCount = 0
  for (const t of filteredTxns) {
    const m = monthOf(t.date)
    if (isSpend(t, lookup)) {
      rawTotal += t.amount
      txCount++
      byMonth.set(m, (byMonth.get(m) ?? 0) + t.amount)
    } else {
      rawTotal -= t.amount
      byMonth.set(m, (byMonth.get(m) ?? 0) - t.amount)
    }
  }
  const total = r2(rawTotal)

  const benchSet = new Set(benchmarkMonths.map((r) => r.month))
  const benchRows = monthRows.filter((r) => benchSet.has(r.month))
  const denom =
    benchRows.length || monthRows.filter((r) => r.hasActivity).length || 1

  const monthly = monthRows.map((r) => ({
    month: r.month,
    amount: r2(Math.max(0, byMonth.get(r.month) ?? 0)),
    isCurrent: r.isCurrent,
  }))
  const benchSeries = benchRows.map((r) =>
    Math.max(0, byMonth.get(r.month) ?? 0)
  )
  const avg = r2(benchSeries.reduce((a, x) => a + x, 0) / denom)
  const activeMonthCount = monthly.filter((m) => m.amount > 0).length
  const { pct: momentumPct, delta: momentumDelta } =
    splitHalfMomentum(benchSeries)

  const peakSource = benchRows.length
    ? monthly.filter((m) => benchSet.has(m.month))
    : monthly
  const peak =
    peakSource
      .filter((m) => m.amount > 0)
      .sort((a, b) => b.amount - a.amount)[0] ?? null

  const topMerchants = netGroupSum(
    filteredTxns.filter((t) => t.merchantId),
    (t) => t.merchantId,
    lookup
  )
    .slice(0, 5)
    .map((m) => ({
      merchantId: m.key,
      name: lookup.merchants.get(m.key)?.name ?? m.key,
      total: m.amount,
      count: m.count,
    }))

  const positiveTotal = Math.max(0, total)
  const shareOfCategory =
    category.total > 0 ? positiveTotal / category.total : 0

  return {
    categoryId: category.categoryId,
    name: category.name,
    isFiltered: true,
    totalSubcategoryCount: allKeys.length,
    selectedSubcategoryCount: selectedSet.size,
    total,
    shareOfCategory,
    avg,
    txCount,
    activeMonthCount,
    momentumPct,
    momentumDelta,
    monthly,
    peak: peak ? { month: peak.month, amount: peak.amount } : null,
    subcategories: category.subcategories.map((sc) => {
      const key = sc.subcategoryId || NO_SUBCATEGORY
      const selected = selectedSet.has(key)
      return {
        ...sc,
        key,
        selected,
        filteredShare:
          selected && positiveTotal > 0
            ? Math.max(0, sc.total) / positiveTotal
            : 0,
      }
    }),
    topMerchants,
  }
}

export function computeRecurringTrends(
  transactions: Transaction[],
  months: string[],
  curMonth: string,
  lookup: Lookup
): RecurringTrendItem[] {
  type Bucket = {
    key: string
    label: string
    merchantId?: string
    categoryId: string
    subcategories: Set<string>
    hasRecurringSubcategory: boolean
    taggedRecurring: boolean
    byMonth: Map<string, { amount: number; count: number }>
  }

  const buckets = new Map<string, Bucket>()

  for (const t of transactions) {
    const spend = isSpend(t, lookup)
    const refund = isCategorizedRefund(t, lookup)
    if (!spend && !refund) continue
    const taggedRecurring = !!t.tags?.includes("recurring")
    let key: string
    let label: string
    if (t.merchantId) {
      key = `m:${t.merchantId}:${t.categoryId}`
      label = lookup.merchants.get(t.merchantId)?.name ?? t.merchantId
    } else if (t.payee?.trim()) {
      const clean = t.payee.trim()
      key = `p:${clean.toLowerCase()}:${t.categoryId}`
      label = clean
    } else if (
      taggedRecurring ||
      (t.subcategoryId && RECURRING_SUBCATEGORIES.has(t.subcategoryId))
    ) {
      key = `s:${t.categoryId}:${t.subcategoryId ?? ""}`
      label = t.subcategoryId
        ? subcategoryName(t.subcategoryId, lookup)
        : categoryName(t.categoryId, lookup)
    } else {
      continue
    }

    const m = monthOf(t.date)
    const b = buckets.get(key) ?? {
      key,
      label,
      merchantId: t.merchantId,
      categoryId: t.categoryId,
      subcategories: new Set<string>(),
      hasRecurringSubcategory: false,
      taggedRecurring: false,
      byMonth: new Map(),
    }
    if (spend) {
      if (taggedRecurring) b.taggedRecurring = true
      if (t.subcategoryId) {
        b.subcategories.add(t.subcategoryId)
        if (RECURRING_SUBCATEGORIES.has(t.subcategoryId)) {
          b.hasRecurringSubcategory = true
        }
      }
    }
    const prev = b.byMonth.get(m) ?? { amount: 0, count: 0 }
    if (spend) {
      prev.amount += t.amount
      prev.count++
    } else {
      prev.amount -= t.amount
    }
    b.byMonth.set(m, prev)
    buckets.set(key, b)
  }

  const minMonths =
    months.length >= 3
      ? Math.min(3, Math.ceil(months.length * 0.5))
      : months.length === 2
        ? 2
        : 1
  const out: RecurringTrendItem[] = []

  for (const b of buckets.values()) {
    const totalAmount = r2(
      [...b.byMonth.values()].reduce((a, v) => a + v.amount, 0)
    )
    if (totalAmount <= 0) continue

    const entries = [...b.byMonth.entries()]
      .map(([m, v]) => [m, { amount: r2(v.amount), count: v.count }] as const)
      .filter(([, v]) => v.amount > 0)
      .sort((a, b) => a[0].localeCompare(b[0]))
    const monthsSeen = entries.length
    if (monthsSeen < minMonths) continue
    if (
      months.length === 1 &&
      !b.taggedRecurring &&
      !b.hasRecurringSubcategory
    ) {
      continue
    }

    const amounts = entries.map(([, v]) => v.amount)
    const avgCountPerMonth =
      entries.reduce((a, [, v]) => a + v.count, 0) / monthsSeen
    const mean = amounts.reduce((a, x) => a + x, 0) / amounts.length
    const std = Math.sqrt(
      amounts.reduce((a, x) => a + (x - mean) ** 2, 0) / amounts.length
    )
    const cv = mean > 0 ? std / mean : 0
    const isStructuralRecurring =
      b.taggedRecurring ||
      b.hasRecurringSubcategory ||
      b.categoryId === "housing" ||
      b.categoryId === "subscriptions"

    // Non-structural merchants (e.g. food delivery ordered 15x/month) only count as recurring if frequency & amounts are steady.
    if (!isStructuralRecurring && (avgCountPerMonth > 2.5 || cv > 0.45))
      continue

    const typicalAmount = r2(median(amounts))
    const [latestMonth, latestEntry] = entries[entries.length - 1]
    const prevEntry =
      entries.length >= 2 ? entries[entries.length - 2][1] : null
    const latestAmount = r2(latestEntry.amount)
    const prevAmount = prevEntry ? r2(prevEntry.amount) : null
    const driftAmount = prevAmount !== null ? r2(latestAmount - prevAmount) : 0
    const driftPct =
      prevAmount && prevAmount > 0 ? driftAmount / prevAmount : null
    const subcategoryId =
      b.subcategories.size === 1 ? [...b.subcategories][0] : undefined

    out.push({
      key: b.key,
      label: b.label,
      merchantId: b.merchantId,
      categoryId: b.categoryId,
      subcategoryId,
      monthsSeen,
      totalMonths: months.length,
      totalAmount,
      typicalAmount,
      latestAmount,
      latestMonth,
      prevAmount,
      driftAmount,
      driftPct,
      seenInCurrentMonth: entries.some(([m]) => m === curMonth),
      isTaggedRecurring: b.taggedRecurring,
    })
  }

  return out.sort((a, b) => b.typicalAmount - a.typicalAmount)
}

export function computeCumulativePace(
  transactions: Transaction[],
  months: string[],
  lookup: Lookup,
  curMonth: string,
  todayDay: number
): CumulativePaceResult {
  const perMonthDelta = new Map<string, number[]>()
  for (const m of months) perMonthDelta.set(m, Array(daysInMonth(m)).fill(0))

  for (const t of transactions) {
    const m = monthOf(t.date)
    const days = perMonthDelta.get(m)
    if (!days) continue
    const idx = Number(t.date.slice(8, 10)) - 1
    if (idx < 0 || idx >= days.length) continue
    if (isSpend(t, lookup)) days[idx] += t.amount
    else if (isRefund(t, lookup)) days[idx] -= t.amount
  }

  const perMonthCumulative = new Map<string, number[]>()
  const activeMonths: string[] = []

  for (const m of months) {
    const daily = perMonthDelta.get(m)!
    let running = 0
    let hasPositive = false
    const cum = daily.map((amt) => {
      running = r2(running + amt)
      if (running > 0) hasPositive = true
      return Math.max(0, running)
    })
    if (hasPositive || running > 0) {
      perMonthCumulative.set(m, cum)
      activeMonths.push(m)
    }
  }

  if (!activeMonths.length) {
    return {
      months: [],
      latestMonth: null,
      prevMonth: null,
      cutoffDay: 1,
      series: [],
      comparison: null,
    }
  }

  const shownMonths = activeMonths.slice(-6)
  const latestMonth = shownMonths[shownMonths.length - 1]
  const prevMonth =
    shownMonths.length >= 2 ? shownMonths[shownMonths.length - 2] : null
  const refMonths = activeMonths.filter((m) => m !== latestMonth)

  const latestIsCurrent = latestMonth === curMonth
  const cutoffDay = latestIsCurrent
    ? Math.max(1, Math.min(todayDay, daysInMonth(latestMonth)))
    : daysInMonth(latestMonth)

  const series: Array<Record<string, number | string | null>> = []
  for (let d = 1; d <= 31; d++) {
    const row: Record<string, number | string | null> = { day: d }
    for (const m of shownMonths) {
      const cum = perMonthCumulative.get(m)!
      if (m === curMonth && d > cutoffDay) {
        row[m] = null
      } else if (d > cum.length) {
        row[m] = null
      } else {
        row[m] = cum[d - 1]
      }
    }
    if (refMonths.length) {
      const vals = refMonths.map((m) => {
        const cum = perMonthCumulative.get(m)!
        return cum[Math.min(d, cum.length) - 1]
      })
      row.typical = r2(vals.reduce((a, x) => a + x, 0) / vals.length)
    } else {
      row.typical = null
    }
    series.push(row)
  }

  const latestCum = perMonthCumulative.get(latestMonth)!
  const latestAmount = latestCum[cutoffDay - 1] ?? 0
  const typicalRow = series[cutoffDay - 1]
  const typicalAmount =
    typeof typicalRow?.typical === "number" ? typicalRow.typical : 0

  const comparison =
    refMonths.length > 0
      ? {
          latestMonth,
          cutoffDay,
          latestAmount,
          typicalAmount,
          diffAmount: r2(latestAmount - typicalAmount),
          diffPct:
            typicalAmount > 0
              ? (latestAmount - typicalAmount) / typicalAmount
              : null,
          projectedMonthEnd:
            latestIsCurrent && cutoffDay > 0
              ? r2((latestAmount / cutoffDay) * daysInMonth(latestMonth))
              : null,
        }
      : null

  return {
    months: shownMonths,
    latestMonth,
    prevMonth,
    cutoffDay,
    series,
    comparison,
  }
}

export function computeDailyHeatmap(
  transactions: Transaction[],
  range: MonthRange,
  lookup: Lookup,
  curMonth: string,
  today: string
): DailyHeatmapResult {
  const months = monthsBetween(range.from, range.to)
  const dayData = new Map<
    string,
    { net: number; count: number; topAmt: number; topTitle: string | null }
  >()

  for (const t of transactions) {
    const spend = isSpend(t, lookup)
    const refund = isCategorizedRefund(t, lookup)
    if (!spend && !refund) continue
    const entry = dayData.get(t.date) ?? {
      net: 0,
      count: 0,
      topAmt: 0,
      topTitle: null,
    }
    if (spend) {
      entry.net += t.amount
      entry.count++
      if (t.amount > entry.topAmt) {
        entry.topAmt = t.amount
        entry.topTitle = txnTitle(t, lookup)
      }
    } else {
      entry.net -= t.amount
    }
    dayData.set(t.date, entry)
  }

  const rawDays: Omit<HeatmapDay, "level">[] = []
  for (const m of months) {
    const dim = daysInMonth(m)
    const [y, mo] = m.split("-").map(Number)
    for (let d = 1; d <= dim; d++) {
      const date = `${m}-${String(d).padStart(2, "0")}`
      const dow = new Date(y, mo - 1, d).getDay()
      const info = dayData.get(date)
      const netSpent = info ? Math.max(0, r2(info.net)) : 0
      const isFuture = m > curMonth || (m === curMonth && date > today)
      rawDays.push({
        date,
        month: m,
        dow,
        netSpent,
        count: info?.count ?? 0,
        topTitle: info?.topTitle ?? null,
        isFuture,
      })
    }
  }

  const positiveAmounts = rawDays
    .filter((d) => !d.isFuture && d.netSpent > 0)
    .map((d) => d.netSpent)
    .sort((a, b) => a - b)

  const q = (p: number) =>
    positiveAmounts.length
      ? positiveAmounts[
          Math.min(
            positiveAmounts.length - 1,
            Math.floor(p * (positiveAmounts.length - 1))
          )
        ]
      : 0

  const thresholds: [number, number, number, number] = [
    q(0.25),
    q(0.5),
    q(0.75),
    q(0.9),
  ]

  const days: HeatmapDay[] = rawDays.map((d) => {
    let level: 0 | 1 | 2 | 3 | 4 = 0
    if (!d.isFuture && d.netSpent > 0) {
      if (d.netSpent <= thresholds[0]) level = 1
      else if (d.netSpent <= thresholds[1]) level = 2
      else if (d.netSpent <= thresholds[2]) level = 3
      else level = 4
    }
    return { ...d, level }
  })

  // Organize into Monday-first weeks (row 0 = Mon ... row 6 = Sun)
  const monIndex = (dow: number) => (dow === 0 ? 6 : dow - 1)
  const weeks: (HeatmapDay | null)[][] = []
  const monthLabels: { weekIndex: number; label: string }[] = []
  let seenMonth = ""

  if (days.length) {
    let week: (HeatmapDay | null)[] = Array(7).fill(null)
    for (const day of days) {
      const rowIdx = monIndex(day.dow)
      if (rowIdx === 0 && week.some((c) => c !== null)) {
        weeks.push(week)
        week = Array(7).fill(null)
      }
      if (day.month !== seenMonth) {
        seenMonth = day.month
        const weekIdx = weeks.length
        if (
          !monthLabels.length ||
          weekIdx - monthLabels[monthLabels.length - 1].weekIndex >= 2
        ) {
          monthLabels.push({
            weekIndex: weekIdx,
            label: formatShortMonth(day.month),
          })
        }
      }
      week[rowIdx] = day
    }
    if (week.some((c) => c !== null)) weeks.push(week)
  }

  const elapsed = days.filter((d) => !d.isFuture)
  const noSpendDays = elapsed.filter((d) => d.netSpent === 0).length
  let curStreak = 0
  let longestNoSpendStreak = 0
  for (const d of elapsed) {
    if (d.netSpent === 0) {
      curStreak++
      if (curStreak > longestNoSpendStreak) longestNoSpendStreak = curStreak
    } else {
      curStreak = 0
    }
  }

  const weekdays = elapsed.filter((d) => d.dow !== 0 && d.dow !== 6)
  const weekends = elapsed.filter((d) => d.dow === 0 || d.dow === 6)
  const weekdayAvg = weekdays.length
    ? r2(weekdays.reduce((a, d) => a + d.netSpent, 0) / weekdays.length)
    : 0
  const weekendAvg = weekends.length
    ? r2(weekends.reduce((a, d) => a + d.netSpent, 0) / weekends.length)
    : 0
  const weekendDiffPct =
    weekdayAvg > 0 && weekends.length > 0
      ? (weekendAvg - weekdayAvg) / weekdayAvg
      : null

  const maxDay =
    elapsed.slice().sort((a, b) => b.netSpent - a.netSpent)[0] ?? null

  return {
    days,
    weeks,
    monthLabels,
    thresholds,
    elapsedDays: elapsed.length,
    noSpendDays,
    noSpendPct: elapsed.length ? noSpendDays / elapsed.length : 0,
    longestNoSpendStreak,
    weekdayAvg,
    weekendAvg,
    weekendDiffPct,
    maxDay: maxDay && maxDay.netSpent > 0 ? maxDay : null,
  }
}

export function computeTicketDistribution(
  transactions: Transaction[],
  benchmarkMonths: TrendMonthRow[],
  lookup: Lookup
): TicketDistribution {
  const spends = transactions.filter((t) => isSpend(t, lookup))
  const buckets: TicketBucket[] = [
    {
      id: "micro",
      label: "Micro",
      rangeLabel: "< ₹300",
      count: 0,
      total: 0,
      share: 0,
    },
    {
      id: "everyday",
      label: "Everyday",
      rangeLabel: "₹300 – ₹1.5K",
      count: 0,
      total: 0,
      share: 0,
    },
    {
      id: "mid",
      label: "Mid-ticket",
      rangeLabel: "₹1.5K – ₹5K",
      count: 0,
      total: 0,
      share: 0,
    },
    {
      id: "big",
      label: "Big-ticket",
      rangeLabel: "₹5K+",
      count: 0,
      total: 0,
      share: 0,
    },
  ]

  let grandTotal = 0
  const amounts: number[] = []
  for (const t of spends) {
    amounts.push(t.amount)
    grandTotal += t.amount
    const idx =
      t.amount < 300 ? 0 : t.amount < 1500 ? 1 : t.amount < 5000 ? 2 : 3
    buckets[idx].count++
    buckets[idx].total += t.amount
  }

  for (const b of buckets) {
    b.total = r2(b.total)
    b.share = grandTotal > 0 ? b.total / grandTotal : 0
  }

  let earlierAvgTicket: number | null = null
  let recentAvgTicket: number | null = null
  let avgTicketChangePct: number | null = null
  if (benchmarkMonths.length >= 2) {
    const mid = Math.floor(benchmarkMonths.length / 2)
    const earlier = benchmarkMonths.slice(0, mid)
    const recent = benchmarkMonths.slice(mid)
    const eTxns = earlier.reduce((a, r) => a + r.txCount, 0)
    const rTxns = recent.reduce((a, r) => a + r.txCount, 0)
    if (eTxns > 0 && rTxns > 0) {
      earlierAvgTicket = r2(earlier.reduce((a, r) => a + r.netSpent, 0) / eTxns)
      recentAvgTicket = r2(recent.reduce((a, r) => a + r.netSpent, 0) / rTxns)
      avgTicketChangePct =
        earlierAvgTicket > 0
          ? (recentAvgTicket - earlierAvgTicket) / earlierAvgTicket
          : null
    }
  }

  return {
    buckets,
    avgTicket: spends.length ? r2(grandTotal / spends.length) : 0,
    medianTicket: r2(median(amounts)),
    earlierAvgTicket,
    recentAvgTicket,
    avgTicketChangePct,
    totalTxns: spends.length,
  }
}

export function computeBudgetHistory(
  budgets: Budget[],
  transactions: Transaction[],
  months: string[],
  lookup: Lookup
): BudgetHistoryResult {
  const perMonthStatuses = months.map((m) =>
    budgetStatuses(budgets, transactions, m, lookup)
  )
  const monthlyTotals = months.map((m, i) => {
    const t = budgetTotals(perMonthStatuses[i])
    const state: "ok" | "warning" | "over" =
      t.ratio > 1 ? "over" : t.ratio >= 0.8 ? "warning" : "ok"
    return {
      month: m,
      limit: r2(t.limit),
      spent: r2(t.spent),
      remaining: r2(t.remaining),
      ratio: t.ratio,
      state,
    }
  })

  const rows: BudgetHistoryRow[] = budgets
    .map((b, bIdx) => {
      const cells = perMonthStatuses.map((ms) => ms[bIdx])
      const activeCells = cells.filter((c) => c.limit > 0 || c.spent > 0)
      const finiteRatios = activeCells.filter((c) => Number.isFinite(c.ratio))
      const avgRatio = finiteRatios.length
        ? finiteRatios.reduce((a, c) => a + c.ratio, 0) / finiteRatios.length
        : 0
      const avgSpent = activeCells.length
        ? r2(activeCells.reduce((a, c) => a + c.spent, 0) / activeCells.length)
        : 0
      const label = b.subcategoryId
        ? `${categoryName(b.categoryId, lookup)} › ${subcategoryName(b.subcategoryId, lookup)}`
        : categoryName(b.categoryId, lookup)
      return {
        budget: b,
        label,
        cells,
        avgRatio,
        avgSpent,
        monthsUnder: activeCells.filter((c) => c.state !== "over").length,
        monthsOver: activeCells.filter((c) => c.state === "over").length,
        activeMonths: activeCells.length,
      }
    })
    .sort((a, b) => b.avgRatio - a.avgRatio)

  const activeTotals = monthlyTotals.filter((m) => m.spent > 0 && m.limit > 0)
  const monthsOnTrack = activeTotals.filter((m) => m.state !== "over").length
  const avgUtilization = activeTotals.length
    ? activeTotals.reduce((a, m) => a + m.ratio, 0) / activeTotals.length
    : 0
  const totalSavedUnder = r2(activeTotals.reduce((a, m) => a + m.remaining, 0))

  return {
    months,
    monthlyTotals,
    rows,
    monthsOnTrack,
    activeBudgetMonths: activeTotals.length,
    avgUtilization,
    totalSavedUnder,
  }
}

export function computeDimensionTrends(
  transactions: Transaction[],
  months: string[],
  benchmarkMonths: TrendMonthRow[],
  dimension: DimensionTrendKey,
  lookup: Lookup
): DimensionTrendRow[] {
  const benchSet = new Set(benchmarkMonths.map((r) => r.month))
  const benchMonthsList = months.filter((m) => benchSet.has(m))
  const denom = benchMonthsList.length || months.length || 1

  type Acc = {
    key: string
    label: string
    total: number
    count: number
    byMonth: Map<string, number>
  }
  const map = new Map<string, Acc>()

  const add = (
    key: string,
    label: string,
    m: string,
    delta: number,
    isSpendTxn: boolean
  ) => {
    const acc = map.get(key) ?? {
      key,
      label,
      total: 0,
      count: 0,
      byMonth: new Map(),
    }
    acc.total += delta
    if (isSpendTxn) acc.count++
    acc.byMonth.set(m, (acc.byMonth.get(m) ?? 0) + delta)
    map.set(key, acc)
  }

  for (const t of transactions) {
    const spend = isSpend(t, lookup)
    const refund = isCategorizedRefund(t, lookup)
    if (!spend && !refund) continue
    const delta = spend ? t.amount : -t.amount
    const m = monthOf(t.date)

    if (dimension === "merchants") {
      if (!t.merchantId) continue
      add(
        t.merchantId,
        lookup.merchants.get(t.merchantId)?.name ?? t.merchantId,
        m,
        delta,
        spend
      )
    } else if (dimension === "sources") {
      add(t.sourceId, sourceName(t.sourceId, lookup), m, delta, spend)
    } else if (dimension === "locations") {
      const k = t.locationId ?? "__none__"
      add(
        k,
        k === "__none__" ? "No place" : (lookup.locations.get(k) ?? k),
        m,
        delta,
        spend
      )
    } else {
      const tags = t.tags?.length ? t.tags : ["__untagged__"]
      for (const tg of tags) {
        add(
          tg,
          tg === "__untagged__" ? "Untagged" : `#${lookup.tags.get(tg) ?? tg}`,
          m,
          delta,
          spend
        )
      }
    }
  }

  const grand = [...map.values()].reduce((a, x) => a + Math.max(0, x.total), 0)

  return [...map.values()]
    .filter((x) => x.total > 0 || x.count > 0)
    .map((x) => {
      const monthly = months.map((m) => r2(Math.max(0, x.byMonth.get(m) ?? 0)))
      const benchSeries = (
        benchMonthsList.length ? benchMonthsList : months
      ).map((m) => Math.max(0, x.byMonth.get(m) ?? 0))
      const benchTotal = benchSeries.reduce((a, v) => a + v, 0)
      const { pct } = splitHalfMomentum(benchSeries)
      return {
        key: x.key,
        label: x.label,
        total: r2(x.total),
        avg: r2(benchTotal / denom),
        share: grand > 0 ? Math.max(0, x.total) / grand : 0,
        count: x.count,
        activeMonthCount: monthly.filter((v) => v > 0).length,
        monthly,
        momentumPct: pct,
      }
    })
    .sort((a, b) => b.total - a.total)
}

function generateTrendInsights(
  a: Omit<TrendsAnalysis, "insights">,
  lookup: Lookup
): TrendInsight[] {
  const out: TrendInsight[] = []

  // 1. Month-to-date pace comparison
  const comp = a.pace.comparison
  if (
    comp &&
    comp.typicalAmount > 0 &&
    a.hasCurrentMonth &&
    comp.latestMonth === a.curMonth &&
    comp.cutoffDay >= 2
  ) {
    const pct = comp.diffPct ?? 0
    const faster = comp.diffAmount >= 0
    out.push({
      id: "pace",
      tone: Math.abs(pct) < 0.08 ? "info" : faster ? "warning" : "positive",
      title:
        Math.abs(pct) < 0.08
          ? `On steady day-${comp.cutoffDay} pace`
          : `${faster ? "+" : "−"}${formatPercent(Math.abs(pct))} ${faster ? "ahead of" : "below"} typical day-${comp.cutoffDay} pace`,
      detail: `${formatMoney(comp.latestAmount)} so far vs ${formatMoney(comp.typicalAmount)} avg${comp.projectedMonthEnd ? ` · Proj ${formatCompact(comp.projectedMonthEnd)}` : ""}`,
      action: { type: "txns-month", month: comp.latestMonth },
    })
  }

  // 2. Overall trajectory direction
  if (a.benchmarkMonths.length >= 3 && a.trendChangePct !== null) {
    const dirLabel =
      a.trendDirection === "cooling"
        ? `Spending cooling (−${formatPercent(Math.abs(a.trendChangePct))})`
        : a.trendDirection === "rising"
          ? `Spending rising (+${formatPercent(a.trendChangePct)})`
          : "Monthly spend holding steady"
    out.push({
      id: "trajectory",
      tone:
        a.trendDirection === "cooling"
          ? "positive"
          : a.trendDirection === "rising"
            ? "warning"
            : "info",
      title: dirLabel,
      detail: `Median ${formatMoney(a.medianSpend)}/mo · Consistency ${a.consistencyLabel.toLowerCase()} (${formatPercent(a.volatilityCv)} CV)`,
    })
  }

  // 3. Fastest rising & most cooling category
  const movers = a.categories.filter(
    (c) => c.momentumPct !== null && c.avg >= 500
  )
  const fastestUp = movers
    .filter((c) => (c.momentumPct ?? 0) > 0.12)
    .sort((x, y) => y.momentumDelta - x.momentumDelta)[0]
  if (fastestUp) {
    const pct = fastestUp.momentumPct!
    out.push({
      id: "cat-up",
      tone: "warning",
      title:
        pct > 3
          ? `${fastestUp.name} surged +${formatCompact(fastestUp.momentumDelta)}/mo`
          : `${fastestUp.name} up +${formatPercent(pct)}`,
      detail: `+${formatMoney(fastestUp.momentumDelta)}/mo vs earlier half · avg ${formatMoney(fastestUp.avg)}/mo`,
      action: { type: "focus-category", categoryId: fastestUp.categoryId },
    })
  }

  const fastestDown = movers
    .filter((c) => (c.momentumPct ?? 0) < -0.12)
    .sort((x, y) => x.momentumDelta - y.momentumDelta)[0]
  if (fastestDown) {
    out.push({
      id: "cat-down",
      tone: "positive",
      title: `${fastestDown.name} down ${formatPercent(Math.abs(fastestDown.momentumPct!))}`,
      detail: `−${formatMoney(Math.abs(fastestDown.momentumDelta))}/mo vs earlier half · avg ${formatMoney(fastestDown.avg)}/mo`,
      action: { type: "focus-category", categoryId: fastestDown.categoryId },
    })
  }

  // 4. Peak month driver
  if (a.maxMonth && a.benchmarkMonths.length >= 2 && a.maxMonth.topCategory) {
    const tc = a.maxMonth.topCategory
    const share = a.maxMonth.netSpent > 0 ? tc.amount / a.maxMonth.netSpent : 0
    out.push({
      id: "peak-month",
      tone: "info",
      title: `${formatShortMonth(a.maxMonth.month)} peaked at ${formatCompact(a.maxMonth.netSpent)}`,
      detail: `${categoryName(tc.categoryId, lookup)} led at ${formatCompact(tc.amount)} (${formatPercent(share)})`,
      action: { type: "txns-month", month: a.maxMonth.month },
    })
  }

  // 5. Budget adherence or Weekend/Recurring insight
  if (a.budgetHistory && a.budgetHistory.activeBudgetMonths >= 2) {
    const bh = a.budgetHistory
    out.push({
      id: "budget-streak",
      tone:
        bh.monthsOnTrack === bh.activeBudgetMonths
          ? "positive"
          : bh.monthsOnTrack >= bh.activeBudgetMonths / 2
            ? "info"
            : "warning",
      title: `Within total budget ${bh.monthsOnTrack}/${bh.activeBudgetMonths} months`,
      detail: `Avg utilization ${formatPercent(bh.avgUtilization)} · ${bh.totalSavedUnder >= 0 ? `${formatMoney(bh.totalSavedUnder)} net buffer` : `${formatMoney(-bh.totalSavedUnder)} net over`}`,
    })
  } else if (
    a.heatmap.weekendDiffPct !== null &&
    Math.abs(a.heatmap.weekendDiffPct) >= 0.15
  ) {
    const wkndHigher = a.heatmap.weekendDiffPct > 0
    out.push({
      id: "weekend-habit",
      tone: "info",
      title: wkndHigher
        ? `Weekends +${formatPercent(a.heatmap.weekendDiffPct)} higher/day`
        : `Weekdays +${formatPercent(-a.heatmap.weekendDiffPct)} higher/day`,
      detail: `Weekend ${formatMoney(a.heatmap.weekendAvg)}/day vs weekday ${formatMoney(a.heatmap.weekdayAvg)}/day · ${a.heatmap.noSpendDays} zero-spend days`,
    })
  }

  return out.slice(0, 6)
}
