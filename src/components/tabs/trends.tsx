import * as React from "react"
import { cn } from "cn"
import {
  ActivityIcon,
  ArrowUpRightIcon,
  CalendarIcon,
  CheckCircle2Icon,
  CheckIcon,
  FlameIcon,
  LayersIcon,
  PiggyBankIcon,
  ReceiptIcon,
  RepeatIcon,
  RotateCcwIcon,
  ScaleIcon,
  SparklesIcon,
  TrendingDownIcon,
  TrendingUpIcon,
  WalletIcon,
} from "lucide-react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts"

import {
  EmptyState,
  Kpi,
  Money,
  NativeSelect,
  RangePicker,
} from "@/components/common"
import { MerchantAvatar } from "@/components/merchant-avatar"
import {
  MultiSelectFilter,
  type MultiSelectOption,
} from "@/components/multi-select-filter"
import { SortableHead } from "@/components/sortable-table"
import { useTxnEditor } from "@/components/txn-editor"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  ChartContainer,
  ChartTooltip,
  type ChartConfig,
} from "@/components/ui/chart"
import { useAppData, useTransactions } from "@/hooks/use-data"
import { usePersistedRange, usePersistedState } from "@/hooks/use-persisted"
import { useNavigate } from "@/hooks/use-route"
import { monthOf, presetRange } from "@/lib/dates"
import {
  formatCompact,
  formatDay,
  formatMoney,
  formatPercent,
  formatShortMonth,
} from "@/lib/format"
import { sortRows, toggleSort, type SortState } from "@/lib/table-sort"
import {
  categoryName,
  isCategorizedRefund,
  isForOthers,
  isSpend,
  txnTitle,
} from "@/lib/taxonomy"
import {
  computeCategoryDeepDive,
  computeDimensionTrends,
  computeTrendsAnalysis,
  NO_SUBCATEGORY,
  scopeTransactions,
  type CategoryTrend,
  type DimensionTrendKey,
  type HeatmapDay,
  type TrendInsight,
  type TrendMonthRow,
  type TrendScope,
} from "@/lib/trends"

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

const FLOW_COLORS = {
  income: "oklch(0.72 0.15 155)",
  spent: "oklch(0.68 0.18 25)",
  invested: "oklch(0.70 0.16 250)",
  cashflow: "oklch(0.78 0.14 175)",
  rolling: "oklch(0.75 0.15 70)",
}

const PACE_COLORS = [
  "oklch(0.72 0.15 160)",
  "oklch(0.7 0.16 250)",
  "oklch(0.75 0.15 70)",
  "oklch(0.7 0.17 300)",
  "oklch(0.68 0.19 20)",
  "oklch(0.65 0.05 260)",
]

const REST_KEY = "__rest__"
const HEATMAP_LEVEL_CLASSES = [
  "bg-muted/70 dark:bg-muted/40",
  "bg-emerald-500/25 dark:bg-emerald-400/25",
  "bg-emerald-500/45 dark:bg-emerald-400/45",
  "bg-emerald-500/70 dark:bg-emerald-400/70",
  "bg-emerald-600 dark:bg-emerald-400",
] as const

type ChartMode = "stack" | "flow" | "rolling" | "mix" | "pace"
type DimTab = DimensionTrendKey | "tickets"
type TrendsSortKey =
  | "month"
  | "txCount"
  | "spent"
  | "vsAvg"
  | "mom"
  | "rolling3"
  | "income"
  | "invested"
  | "savingsRate"

function Sparkline({
  values,
  color = PALETTE[0],
  width = 76,
  height = 24,
}: {
  values: readonly number[]
  color?: string
  width?: number
  height?: number
}) {
  if (!values.length) return null
  const max = Math.max(...values, 0)
  const min = Math.min(...values, 0)
  const span = max - min
  const padX = 3
  const padY = 3
  const innerW = width - padX * 2
  const innerH = height - padY * 2
  const step = values.length > 1 ? innerW / (values.length - 1) : 0
  const pts = values.map((v, i) => {
    const x = values.length > 1 ? padX + i * step : width / 2
    const y =
      span > 0 ? padY + innerH - ((v - min) / span) * innerH : height / 2
    return [x, y] as const
  })
  const pointsAttr = pts
    .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ")
  const [lastX, lastY] = pts[pts.length - 1]
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      aria-hidden
    >
      {pts.length > 1 && (
        <polyline
          fill="none"
          stroke={color}
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          points={pointsAttr}
        />
      )}
      <circle cx={lastX} cy={lastY} r={2.25} fill={color} />
    </svg>
  )
}

function MomentumPill({ pct }: { pct: number | null }) {
  if (pct === null)
    return <span className="text-[11px] text-muted-foreground">—</span>
  const rounded = Math.round(pct * 100)
  if (Math.abs(rounded) < 3) {
    return (
      <Badge
        variant="secondary"
        className="h-5 px-1.5 text-[10px] font-normal tabular-nums"
      >
        Steady
      </Badge>
    )
  }
  const up = rounded > 0
  const label = up
    ? rounded > 300
      ? ">+300%"
      : `+${rounded}%`
    : `−${Math.abs(rounded)}%`
  return (
    <Badge
      variant="outline"
      title={`${up ? "+" : "−"}${Math.abs(rounded)}% vs earlier half`}
      className={cn(
        "h-5 gap-0.5 px-1.5 text-[10px] tabular-nums",
        up
          ? "border-deduction/40 text-deduction"
          : "border-positive/40 text-positive"
      )}
    >
      {up ? (
        <TrendingUpIcon className="size-2.5" />
      ) : (
        <TrendingDownIcon className="size-2.5" />
      )}
      {label}
    </Badge>
  )
}

const Tip = ({
  active,
  payload,
  label,
  labelFormat,
  isPercent,
}: {
  active?: boolean
  payload?: { name?: string; value?: number; color?: string }[]
  label?: string | number
  labelFormat?: (l: string | number) => string
  isPercent?: boolean
}) =>
  active && payload?.length ? (
    <div className="min-w-40 rounded-lg bg-popover px-3 py-2 text-xs shadow-lg ring-1 ring-foreground/10">
      <div className="mb-1.5 font-medium">
        {labelFormat && label !== undefined ? labelFormat(label) : label}
      </div>
      {payload
        .filter(
          (p) => p.value !== undefined && p.value !== null && p.value !== 0
        )
        .map((p, i) => (
          <div
            key={`${p.name}-${i}`}
            className="flex items-center justify-between gap-3 py-0.5"
          >
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ background: p.color }}
              />
              <span className="truncate">{p.name}</span>
            </span>
            <span className="font-medium tabular-nums">
              {isPercent
                ? `${Math.round(Number(p.value ?? 0))}%`
                : formatMoney(Number(p.value ?? 0))}
            </span>
          </div>
        ))}
    </div>
  ) : null

function InsightIcon({ tone }: { tone: TrendInsight["tone"] }) {
  if (tone === "positive")
    return <TrendingDownIcon className="mt-0.5 size-4 shrink-0 text-positive" />
  if (tone === "warning")
    return <FlameIcon className="mt-0.5 size-4 shrink-0 text-tax" />
  if (tone === "negative")
    return <TrendingUpIcon className="mt-0.5 size-4 shrink-0 text-deduction" />
  return <SparklesIcon className="mt-0.5 size-4 shrink-0 text-primary" />
}

export function TrendsView() {
  const { budgets, lookup } = useAppData()
  const navigate = useNavigate()
  const editor = useTxnEditor()

  const [range, setRange] = usePersistedRange("trends-range", () => ({
    preset: "last-6",
    range: presetRange("last-6"),
  }))
  const [scope, setScope] = usePersistedState<TrendScope>(
    "trends-scope",
    () => "all"
  )
  const [excludePartial, setExcludePartial] = usePersistedState<boolean>(
    "trends-exclude-mtd",
    () => true
  )
  const [chartMode, setChartMode] = usePersistedState<ChartMode>(
    "trends-chart-mode",
    () => "stack"
  )
  const [dimTab, setDimTab] = usePersistedState<DimTab>(
    "trends-dim-tab",
    () => "merchants"
  )
  const [sort, setSort] = React.useState<SortState<TrendsSortKey>>({
    key: "month",
    direction: "asc",
  })
  const [hiddenCats, setHiddenCats] = React.useState<string[]>([])
  const [catSortBy, setCatSortBy] = React.useState<"total" | "momentum">(
    "total"
  )
  const [selectedCatId, setSelectedCatId] = React.useState<string>("")
  const [subFilterState, setSubFilterState] = React.useState<{
    categoryId: string
    selectedIds: string[]
  } | null>(null)
  const [showAllDeepDiveSubs, setShowAllDeepDiveSubs] = React.useState(false)
  const [hoveredDay, setHoveredDay] = React.useState<HeatmapDay | null>(null)
  const [selectedDay, setSelectedDay] = React.useState<HeatmapDay | null>(null)
  const [showAllDim, setShowAllDim] = React.useState(false)
  const [showAllRecurring, setShowAllRecurring] = React.useState(false)

  const { transactions, loading } = useTransactions(range.range)

  const hasForOthers = React.useMemo(
    () => transactions.some((t) => isForOthers(t, lookup)),
    [transactions, lookup]
  )
  const effectiveScope: TrendScope = hasForOthers ? scope : "all"

  const scoped = React.useMemo(
    () => scopeTransactions(transactions, effectiveScope, lookup),
    [transactions, effectiveScope, lookup]
  )

  const analysis = React.useMemo(
    () =>
      computeTrendsAnalysis({
        transactions: scoped,
        budgets,
        range: range.range,
        lookup,
        excludeCurrentPartial: excludePartial,
      }),
    [scoped, budgets, range.range, lookup, excludePartial]
  )

  const rangeParams: Record<string, string | undefined> = React.useMemo(
    () => ({
      ...(range.preset !== "custom"
        ? { preset: range.preset }
        : { from: range.range.from, to: range.range.to }),
      ...(effectiveScope !== "all" ? { reimbursement: effectiveScope } : {}),
    }),
    [range, effectiveScope]
  )

  const toTxns = React.useCallback(
    (extra: Record<string, string | undefined>) =>
      navigate("transactions", "list", { ...rangeParams, ...extra }),
    [navigate, rangeParams]
  )

  // Category palette & series keys for stacked charts
  const topCatIds = React.useMemo(
    () => analysis.categories.slice(0, 8).map((c) => c.categoryId),
    [analysis.categories]
  )
  const restCatIds = React.useMemo(
    () => analysis.categories.slice(8).map((c) => c.categoryId),
    [analysis.categories]
  )
  const hasRest = restCatIds.length > 0
  const allSeriesKeys = React.useMemo(
    () => (hasRest ? [...topCatIds, REST_KEY] : topCatIds),
    [hasRest, topCatIds]
  )

  const colorOf = React.useMemo(() => {
    const map = new Map<string, string>(
      topCatIds.map((k, i) => [k, PALETTE[i % PALETTE.length]])
    )
    if (hasRest) map.set(REST_KEY, PALETTE[8])
    return map
  }, [topCatIds, hasRest])

  const hiddenSet = React.useMemo(() => new Set(hiddenCats), [hiddenCats])
  const visibleSeriesKeys = React.useMemo(
    () => allSeriesKeys.filter((k) => !hiddenSet.has(k)),
    [allSeriesKeys, hiddenSet]
  )

  const stackChartData = React.useMemo(
    () =>
      analysis.monthRows.map((r) => {
        const row: Record<string, number | string> = {
          month: r.month,
          label: r.isCurrent
            ? `${formatShortMonth(r.month)}*`
            : formatShortMonth(r.month),
        }
        let visibleTotal = 0
        for (const k of topCatIds) {
          const v = Math.max(0, r.byCategory[k] ?? 0)
          row[k] = v
          if (!hiddenSet.has(k)) visibleTotal += v
        }
        if (hasRest) {
          const restV = Math.max(
            0,
            restCatIds.reduce((a, k) => a + (r.byCategory[k] ?? 0), 0)
          )
          row[REST_KEY] = restV
          if (!hiddenSet.has(REST_KEY)) visibleTotal += restV
        }
        row.__visibleTotal = Math.round(visibleTotal * 100) / 100
        return row
      }),
    [analysis.monthRows, topCatIds, restCatIds, hasRest, hiddenSet]
  )

  const visibleBenchmarkAvg = React.useMemo(() => {
    if (!hiddenCats.length) return analysis.avgSpend
    const benchSet = new Set(analysis.benchmarkMonths.map((b) => b.month))
    const vals = stackChartData
      .filter((r) => benchSet.has(String(r.month)))
      .map((r) => Number(r.__visibleTotal ?? 0))
    return vals.length
      ? Math.round(vals.reduce((a, x) => a + x, 0) / vals.length)
      : 0
  }, [
    hiddenCats.length,
    analysis.avgSpend,
    analysis.benchmarkMonths,
    stackChartData,
  ])

  const mixChartData = React.useMemo(
    () =>
      stackChartData.map((row) => {
        const out: Record<string, number | string> = { month: row.month }
        const denom = visibleSeriesKeys.reduce(
          (a, k) => a + Number(row[k] ?? 0),
          0
        )
        for (const k of visibleSeriesKeys) {
          out[k] =
            denom > 0
              ? Math.round((Number(row[k] ?? 0) / denom) * 1000) / 10
              : 0
        }
        return out
      }),
    [stackChartData, visibleSeriesKeys]
  )

  const flowChartData = React.useMemo(
    () =>
      analysis.monthRows.map((r) => ({
        month: r.month,
        income: Math.round(r.income),
        spent: Math.round(Math.max(0, r.netSpent)),
        invested: Math.round(r.invested),
        netCashflow: Math.round(r.netCashflow),
      })),
    [analysis.monthRows]
  )

  const rollingChartData = React.useMemo(
    () =>
      analysis.monthRows.map((r) => ({
        month: r.month,
        spent: Math.round(Math.max(0, r.netSpent)),
        rolling3: r.rolling3 !== null ? Math.round(r.rolling3) : null,
        isCurrent: r.isCurrent,
      })),
    [analysis.monthRows]
  )

  const chartConfig: ChartConfig = React.useMemo(
    () => ({
      ...Object.fromEntries(
        allSeriesKeys.map((k) => [
          k,
          {
            label:
              k === REST_KEY ? "Other categories" : categoryName(k, lookup),
            color: colorOf.get(k),
          },
        ])
      ),
      income: { label: "Inflow", color: FLOW_COLORS.income },
      spent: { label: "Net spent", color: FLOW_COLORS.spent },
      invested: { label: "Invested (total)", color: FLOW_COLORS.invested },
      netCashflow: { label: "Net cashflow", color: FLOW_COLORS.cashflow },
      rolling3: { label: "3M rolling avg", color: FLOW_COLORS.rolling },
      typical: { label: "Historical avg", color: PALETTE[8] },
    }),
    [allSeriesKeys, colorOf, lookup]
  )

  // Category sorting + active deep-dive selection
  const sortedCategories = React.useMemo(() => {
    if (catSortBy === "total") return analysis.categories
    return analysis.categories
      .slice()
      .sort((a, b) => Math.abs(b.momentumDelta) - Math.abs(a.momentumDelta))
  }, [analysis.categories, catSortBy])

  const activeCategory: CategoryTrend | null = React.useMemo(() => {
    if (!analysis.categories.length) return null
    return (
      analysis.categories.find((c) => c.categoryId === selectedCatId) ??
      analysis.categories[0]
    )
  }, [analysis.categories, selectedCatId])

  const selectCategory = React.useCallback((categoryId: string) => {
    setSelectedCatId(categoryId)
    setSubFilterState(null)
    setShowAllDeepDiveSubs(false)
  }, [])

  const activeSubKeys = React.useMemo(
    () =>
      activeCategory
        ? activeCategory.subcategories.map(
            (sc) => sc.subcategoryId || NO_SUBCATEGORY
          )
        : [],
    [activeCategory]
  )

  const selectedSubKeys = React.useMemo(() => {
    if (!activeCategory) return []
    if (
      !subFilterState ||
      subFilterState.categoryId !== activeCategory.categoryId
    ) {
      return activeSubKeys
    }
    const valid = new Set(activeSubKeys)
    return subFilterState.selectedIds.filter((id) => valid.has(id))
  }, [activeCategory, subFilterState, activeSubKeys])

  const setSelectedSubKeys = React.useCallback(
    (ids: string[]) => {
      if (!activeCategory) return
      const valid = new Set(activeSubKeys)
      const deduped = [...new Set(ids.filter((id) => valid.has(id)))]
      if (deduped.length === activeSubKeys.length) {
        setSubFilterState(null)
      } else {
        setSubFilterState({
          categoryId: activeCategory.categoryId,
          selectedIds: deduped,
        })
      }
    },
    [activeCategory, activeSubKeys]
  )

  const toggleSubcategory = React.useCallback(
    (key: string) => {
      const next = selectedSubKeys.includes(key)
        ? selectedSubKeys.filter((k) => k !== key)
        : [...selectedSubKeys, key]
      setSelectedSubKeys(next)
    },
    [selectedSubKeys, setSelectedSubKeys]
  )

  const soloSubcategory = React.useCallback(
    (key: string) => {
      if (selectedSubKeys.length === 1 && selectedSubKeys[0] === key) {
        setSelectedSubKeys(activeSubKeys)
      } else {
        setSelectedSubKeys([key])
      }
    },
    [selectedSubKeys, activeSubKeys, setSelectedSubKeys]
  )

  const deepDive = React.useMemo(() => {
    if (!activeCategory) return null
    const passIds =
      subFilterState && subFilterState.categoryId === activeCategory.categoryId
        ? selectedSubKeys
        : null
    return computeCategoryDeepDive({
      category: activeCategory,
      selectedSubIds: passIds,
      monthRows: analysis.monthRows,
      benchmarkMonths: analysis.benchmarkMonths,
      transactions: scoped,
      lookup,
    })
  }, [
    activeCategory,
    subFilterState,
    selectedSubKeys,
    analysis.monthRows,
    analysis.benchmarkMonths,
    scoped,
    lookup,
  ])

  const subcategoryOptions: MultiSelectOption[] = React.useMemo(
    () =>
      activeCategory
        ? activeCategory.subcategories.map((sc) => ({
            id: sc.subcategoryId || NO_SUBCATEGORY,
            label: sc.name,
            hint: formatCompact(sc.total),
            italic: !sc.subcategoryId,
          }))
        : [],
    [activeCategory]
  )

  const selectedSubTxnParams: Record<string, string | undefined> =
    React.useMemo(() => {
      if (!deepDive?.isFiltered || selectedSubKeys.length === 0) return {}
      if (selectedSubKeys.length === 1) {
        return { subcategory: selectedSubKeys[0] }
      }
      return { subcategories: selectedSubKeys.join(",") }
    }, [deepDive, selectedSubKeys])

  const activeCategoryColor = React.useMemo(() => {
    if (!activeCategory) return PALETTE[0]
    return colorOf.get(activeCategory.categoryId) ?? PALETTE[0]
  }, [activeCategory, colorOf])

  // Dimension explorer data
  const dimRows = React.useMemo(() => {
    if (dimTab === "tickets") return []
    return computeDimensionTrends(
      scoped,
      analysis.months,
      analysis.benchmarkMonths,
      dimTab,
      lookup
    )
  }, [dimTab, scoped, analysis.months, analysis.benchmarkMonths, lookup])

  const shownDimRows = showAllDim ? dimRows : dimRows.slice(0, 8)
  const shownRecurring = showAllRecurring
    ? analysis.recurring
    : analysis.recurring.slice(0, 7)

  // Selected heatmap day transactions
  const selectedDayTxns = React.useMemo(() => {
    if (!selectedDay) return []
    return scoped
      .filter(
        (t) =>
          t.date === selectedDay.date &&
          (isSpend(t, lookup) || isCategorizedRefund(t, lookup))
      )
      .sort((a, b) => b.amount - a.amount)
  }, [selectedDay, scoped, lookup])

  const handleSort = (key: TrendsSortKey) =>
    setSort((prev) => toggleSort(prev, key, key === "month" ? "asc" : "desc"))

  const sortedTableRows = React.useMemo(
    () =>
      sortRows<TrendMonthRow, TrendsSortKey>(analysis.monthRows, sort, {
        month: (r) => r.month,
        txCount: (r) => r.txCount,
        spent: (r) => r.netSpent,
        vsAvg: (r) => r.vsAvgPct,
        mom: (r) => r.momPct,
        rolling3: (r) => r.rolling3,
        income: (r) => r.income,
        invested: (r) => r.invested,
        savingsRate: (r) => r.savingsRate,
      }),
    [analysis.monthRows, sort]
  )

  const toggleLegendCat = (k: string) =>
    setHiddenCats((prev) => {
      if (prev.includes(k)) return prev.filter((x) => x !== k)
      if (prev.length >= allSeriesKeys.length - 1) return prev
      return [...prev, k]
    })

  const soloLegendCat = (k: string) =>
    setHiddenCats((prev) =>
      prev.length === allSeriesKeys.length - 1 && !prev.includes(k)
        ? []
        : allSeriesKeys.filter((x) => x !== k)
    )

  if (loading && !transactions.length) {
    return (
      <p className="py-10 text-center text-sm text-muted-foreground">
        Loading…
      </p>
    )
  }

  const currentRow = analysis.monthRows.find((r) => r.isCurrent) ?? null
  const totalTxCount = analysis.monthRows.reduce((a, r) => a + r.txCount, 0)
  const avgTxCount = analysis.benchmarkMonths.length
    ? Math.round(
        analysis.benchmarkMonths.reduce((a, r) => a + r.txCount, 0) /
          analysis.benchmarkMonths.length
      )
    : 0
  const hasAnyData =
    analysis.summary.spendCount > 0 ||
    analysis.summary.refunds > 0 ||
    analysis.summary.income > 0

  return (
    <div className="flex flex-col gap-4">
      {/* Control bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <RangePicker
            value={range}
            onChange={(next) => {
              setRange(next)
              setSelectedDay(null)
              setHoveredDay(null)
            }}
          />
          {hasForOthers && (
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ["all", "All expenses"],
                  ["personal", "Personal only"],
                  ["for-others", "For others"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setScope(val)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs transition-colors",
                    effectiveScope === val
                      ? "border-primary bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {analysis.canExcludePartial && (
          <button
            type="button"
            onClick={() => setExcludePartial((v) => !v)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors",
              analysis.excludingPartial
                ? "border-primary/50 bg-primary/10 text-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
            title="Exclude the in-progress current month from averages, medians, and momentum so partial MTD spend doesn't skew benchmarks."
          >
            <CalendarIcon className="size-3.5" />
            <span>
              {analysis.excludingPartial
                ? `Avg excludes ${formatShortMonth(analysis.curMonth)} (Day ${analysis.todayDay}/${currentRow?.totalDays ?? 30})`
                : `Including ${formatShortMonth(analysis.curMonth)} MTD in avg`}
            </span>
          </button>
        )}
      </div>

      {analysis.months.length === 1 && (
        <div className="rounded-lg border border-dashed bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
          Showing a single-month window. Pick <strong>Last 3 months</strong>,{" "}
          <strong>Last 6 months</strong>, or{" "}
          <strong>This financial year</strong> to unlock multi-month momentum
          and comparisons.
        </div>
      )}

      {!hasAnyData ? (
        <EmptyState title="No transactions in this range">
          Try selecting a wider date range or switching back to All expenses.
        </EmptyState>
      ) : (
        <>
          {/* 6-card Executive Longitudinal KPI Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Kpi
              label="Monthly avg spend"
              icon={ReceiptIcon}
              value={formatMoney(analysis.avgSpend)}
              hint={`Median ${formatMoney(analysis.medianSpend)} · ${analysis.benchmarkMonths.length} mo`}
            />
            <Kpi
              label="Spend trend"
              icon={
                analysis.trendDirection === "cooling"
                  ? TrendingDownIcon
                  : TrendingUpIcon
              }
              value={
                analysis.trendChangePct !== null
                  ? `${analysis.trendChangePct >= 0 ? "+" : "−"}${formatPercent(Math.abs(analysis.trendChangePct))}`
                  : "—"
              }
              tone={
                analysis.trendDirection === "cooling"
                  ? "positive"
                  : analysis.trendDirection === "rising"
                    ? "negative"
                    : "muted"
              }
              hint={
                analysis.latestCompleteMom
                  ? `Latest MoM ${analysis.latestCompleteMom.pct >= 0 ? "+" : "−"}${formatPercent(Math.abs(analysis.latestCompleteMom.pct))} (${formatShortMonth(analysis.latestCompleteMom.month)})`
                  : "Recent vs earlier half"
              }
            />
            <Kpi
              label="Spend range"
              icon={ActivityIcon}
              valueClassName="text-base tracking-tight sm:text-2xl sm:tracking-normal"
              value={
                analysis.minMonth && analysis.maxMonth
                  ? `${formatCompact(analysis.minMonth.netSpent)} – ${formatCompact(analysis.maxMonth.netSpent)}`
                  : "—"
              }
              hint={
                analysis.maxMonth
                  ? `Peak ${formatShortMonth(analysis.maxMonth.month)} · ${analysis.consistencyLabel}`
                  : undefined
              }
            />
            <Kpi
              label={
                currentRow
                  ? `${formatShortMonth(currentRow.month)} burn rate`
                  : "Daily burn rate"
              }
              icon={CalendarIcon}
              value={
                currentRow
                  ? `${formatMoney(currentRow.dailyBurn)}/d`
                  : `${formatMoney(analysis.heatmap.elapsedDays ? analysis.summary.netSpent / analysis.heatmap.elapsedDays : 0)}/d`
              }
              hint={
                currentRow
                  ? `Proj ~${formatCompact(currentRow.projectedSpend)} · Day ${currentRow.elapsedDays}/${currentRow.totalDays}`
                  : `${formatPercent(analysis.heatmap.noSpendPct)} zero-spend days`
              }
            />
            <Kpi
              label="Recurring baseline"
              icon={RepeatIcon}
              value={formatMoney(analysis.recurringMonthlyTotal)}
              hint={
                analysis.avgSpend > 0
                  ? `${analysis.recurring.length} items · ${formatPercent(analysis.recurringMonthlyTotal / analysis.avgSpend)} of avg`
                  : `${analysis.recurring.length} detected`
              }
            />
            <Kpi
              label="Avg invested / mo"
              icon={PiggyBankIcon}
              value={formatMoney(analysis.avgInvested)}
              tone={analysis.avgInvested > 0 ? "positive" : "muted"}
              hint={
                analysis.avgSavingsRate !== null
                  ? `${formatPercent(analysis.avgSavingsRate)} savings rate`
                  : analysis.investToSpendRatio !== null
                    ? `${analysis.investToSpendRatio.toFixed(2)}× of spend`
                    : undefined
              }
            />
          </div>

          {/* Smart Narrative Insights Strip */}
          {analysis.insights.length > 0 && (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {analysis.insights.map((ins) => {
                const interactive = !!ins.action
                const handleClick = () => {
                  if (!ins.action) return
                  if (ins.action.type === "focus-category") {
                    selectCategory(ins.action.categoryId)
                  } else if (ins.action.type === "txns-month") {
                    navigate("transactions", "list", {
                      from: ins.action.month,
                      to: ins.action.month,
                      ...(effectiveScope !== "all"
                        ? { reimbursement: effectiveScope }
                        : {}),
                    })
                  }
                }
                return (
                  <button
                    key={ins.id}
                    type="button"
                    disabled={!interactive}
                    onClick={handleClick}
                    className={cn(
                      "flex items-start gap-2.5 rounded-xl border bg-muted/20 px-3.5 py-2.5 text-left transition-colors",
                      interactive && "cursor-pointer hover:bg-muted/50",
                      !interactive && "cursor-default"
                    )}
                  >
                    <InsightIcon tone={ins.tone} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold">
                        {ins.title}
                      </div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        {ins.detail}
                      </div>
                    </div>
                    {interactive && (
                      <ArrowUpRightIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                    )}
                  </button>
                )
              })}
            </div>
          )}

          {/* Primary Multi-Mode Trajectory Chart */}
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>
                {chartMode === "stack"
                  ? "Spending by category, per month"
                  : chartMode === "flow"
                    ? "Inflow, spending & investments over time"
                    : chartMode === "rolling"
                      ? "Monthly spend vs 3-month rolling average"
                      : chartMode === "mix"
                        ? "Category composition shift (%)"
                        : "Month-to-date cumulative pace"}
              </CardTitle>
              <CardDescription>
                {chartMode === "stack" && (
                  <>
                    Benchmark avg {formatMoney(visibleBenchmarkAvg)} / month ·
                    Click any bar for that month’s transactions, or click legend
                    pills to filter categories
                  </>
                )}
                {chartMode === "flow" && (
                  <>
                    Period totals: {formatCompact(analysis.summary.income)}{" "}
                    inflow · {formatCompact(analysis.summary.netSpent)} spent ·{" "}
                    {formatCompact(analysis.summary.invested)} invested
                  </>
                )}
                {chartMode === "rolling" && (
                  <>
                    Smooths one-off spikes to show underlying burn trajectory ·
                    Median {formatMoney(analysis.medianSpend)} / month
                  </>
                )}
                {chartMode === "mix" && (
                  <>
                    100% normalized view of how your category mix shifts month
                    by month
                  </>
                )}
                {chartMode === "pace" &&
                  (analysis.pace.comparison ? (
                    <>
                      By day {analysis.pace.comparison.cutoffDay} of{" "}
                      {formatShortMonth(analysis.pace.comparison.latestMonth)}:{" "}
                      <strong>
                        {formatMoney(analysis.pace.comparison.latestAmount)}
                      </strong>{" "}
                      vs {formatMoney(analysis.pace.comparison.typicalAmount)}{" "}
                      typical
                      {analysis.pace.comparison.projectedMonthEnd
                        ? ` · Projected month-end ~${formatMoney(analysis.pace.comparison.projectedMonthEnd)}`
                        : ""}
                    </>
                  ) : (
                    <>Cumulative spending curve day 1 → day 31</>
                  ))}
              </CardDescription>
              <CardAction>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ["stack", "Categories"],
                      ["flow", "Inflow vs Out"],
                      ["rolling", "Rolling 3M"],
                      ["mix", "Mix %"],
                      ["pace", "MTD Pace"],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setChartMode(mode)}
                      className={cn(
                        "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                        chartMode === mode
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </CardAction>
            </CardHeader>
            <CardContent>
              {chartMode === "stack" && (
                <>
                  <ChartContainer
                    config={chartConfig}
                    className="aspect-auto h-72 w-full"
                  >
                    <BarChart
                      data={stackChartData}
                      margin={{ left: 0, right: 4, top: 6 }}
                      onClick={(state) => {
                        const m = state?.activeLabel
                          ? String(state.activeLabel)
                          : ""
                        if (m) {
                          navigate("transactions", "list", {
                            from: m,
                            to: m,
                            ...(effectiveScope !== "all"
                              ? { reimbursement: effectiveScope }
                              : {}),
                          })
                        }
                      }}
                    >
                      <CartesianGrid vertical={false} />
                      <XAxis
                        dataKey="month"
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v) => formatShortMonth(String(v))}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        width={50}
                        tickFormatter={(v: number) => formatCompact(v)}
                      />
                      {visibleBenchmarkAvg > 0 && (
                        <ReferenceLine
                          y={visibleBenchmarkAvg}
                          stroke="var(--muted-foreground)"
                          strokeDasharray="4 4"
                          strokeOpacity={0.7}
                        />
                      )}
                      <ChartTooltip
                        cursor={{ fillOpacity: 0.25 }}
                        content={
                          <Tip
                            labelFormat={(l) => formatShortMonth(String(l))}
                          />
                        }
                      />
                      {visibleSeriesKeys.map((k, idx) => (
                        <Bar
                          key={k}
                          dataKey={k}
                          name={String(chartConfig[k]?.label ?? k)}
                          stackId="spend"
                          fill={colorOf.get(k)}
                          radius={
                            idx === visibleSeriesKeys.length - 1
                              ? [4, 4, 0, 0]
                              : [0, 0, 0, 0]
                          }
                          className="cursor-pointer"
                        />
                      ))}
                    </BarChart>
                  </ChartContainer>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
                    {allSeriesKeys.map((k) => {
                      const hidden = hiddenSet.has(k)
                      return (
                        <button
                          key={k}
                          type="button"
                          onClick={() => toggleLegendCat(k)}
                          onDoubleClick={() => soloLegendCat(k)}
                          title="Click to toggle · Double-click to solo"
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 transition-opacity",
                            hidden
                              ? "border-dashed opacity-45 hover:opacity-80"
                              : "border-border/80 bg-muted/30 hover:bg-muted/60"
                          )}
                        >
                          <span
                            className="size-2 rounded-full"
                            style={{ background: colorOf.get(k) }}
                          />
                          <span className={cn(hidden && "line-through")}>
                            {chartConfig[k]?.label}
                          </span>
                        </button>
                      )
                    })}
                    {hiddenCats.length > 0 && (
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => setHiddenCats([])}
                        className="h-6 px-2 text-xs"
                      >
                        <RotateCcwIcon className="size-3" /> Show all
                      </Button>
                    )}
                  </div>
                </>
              )}

              {chartMode === "flow" && (
                <>
                  <ChartContainer
                    config={chartConfig}
                    className="aspect-auto h-72 w-full"
                  >
                    <ComposedChart
                      data={flowChartData}
                      margin={{ left: 0, right: 4, top: 6 }}
                    >
                      <CartesianGrid vertical={false} />
                      <XAxis
                        dataKey="month"
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v) => formatShortMonth(String(v))}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        width={52}
                        tickFormatter={(v: number) => formatCompact(v)}
                      />
                      <ReferenceLine y={0} stroke="var(--border)" />
                      <ChartTooltip
                        cursor={{ fillOpacity: 0.2 }}
                        content={
                          <Tip
                            labelFormat={(l) => formatShortMonth(String(l))}
                          />
                        }
                      />
                      <Bar
                        dataKey="income"
                        name="Inflow"
                        fill={FLOW_COLORS.income}
                        radius={[4, 4, 0, 0]}
                      />
                      <Bar
                        dataKey="spent"
                        name="Net spent"
                        fill={FLOW_COLORS.spent}
                        radius={[4, 4, 0, 0]}
                      />
                      <Bar
                        dataKey="invested"
                        name="Invested (total)"
                        fill={FLOW_COLORS.invested}
                        radius={[4, 4, 0, 0]}
                      />
                      <Line
                        type="monotone"
                        dataKey="netCashflow"
                        name="Net cashflow"
                        stroke={FLOW_COLORS.cashflow}
                        strokeWidth={2.25}
                        dot={{ r: 3 }}
                      />
                    </ComposedChart>
                  </ChartContainer>
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <span
                        className="size-2.5 rounded-full"
                        style={{ background: FLOW_COLORS.income }}
                      />{" "}
                      Inflow
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span
                        className="size-2.5 rounded-full"
                        style={{ background: FLOW_COLORS.spent }}
                      />{" "}
                      Net spent
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span
                        className="size-2.5 rounded-full"
                        style={{ background: FLOW_COLORS.invested }}
                      />{" "}
                      Invested (incl. EPF/NPS)
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span
                        className="h-0.5 w-3 rounded"
                        style={{ background: FLOW_COLORS.cashflow }}
                      />{" "}
                      Net cashflow
                    </span>
                  </div>
                </>
              )}

              {chartMode === "rolling" && (
                <>
                  <ChartContainer
                    config={chartConfig}
                    className="aspect-auto h-72 w-full"
                  >
                    <ComposedChart
                      data={rollingChartData}
                      margin={{ left: 0, right: 4, top: 6 }}
                    >
                      <CartesianGrid vertical={false} />
                      <XAxis
                        dataKey="month"
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v) => formatShortMonth(String(v))}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        width={50}
                        tickFormatter={(v: number) => formatCompact(v)}
                      />
                      {analysis.medianSpend > 0 && (
                        <ReferenceLine
                          y={analysis.medianSpend}
                          stroke="var(--muted-foreground)"
                          strokeDasharray="4 4"
                          strokeOpacity={0.75}
                        />
                      )}
                      <ChartTooltip
                        cursor={{ fillOpacity: 0.25 }}
                        content={
                          <Tip
                            labelFormat={(l) => formatShortMonth(String(l))}
                          />
                        }
                      />
                      <Bar
                        dataKey="spent"
                        name="Net spent"
                        radius={[4, 4, 0, 0]}
                      >
                        {rollingChartData.map((r) => (
                          <Cell
                            key={r.month}
                            fill={
                              r.isCurrent
                                ? "oklch(0.75 0.14 70 / 60%)"
                                : "oklch(0.70 0.16 250 / 75%)"
                            }
                          />
                        ))}
                      </Bar>
                      <Line
                        type="monotone"
                        dataKey="rolling3"
                        name="3M rolling avg"
                        stroke={FLOW_COLORS.rolling}
                        strokeWidth={2.5}
                        dot={{ r: 3.5 }}
                        connectNulls
                      />
                    </ComposedChart>
                  </ChartContainer>
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <span
                        className="size-2.5 rounded-full"
                        style={{ background: "oklch(0.70 0.16 250 / 75%)" }}
                      />{" "}
                      Monthly net spent
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span
                        className="h-0.5 w-3 rounded"
                        style={{ background: FLOW_COLORS.rolling }}
                      />{" "}
                      3-month rolling avg
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-0.5 w-3 border-t border-dashed border-muted-foreground" />{" "}
                      Benchmark median ({formatMoney(analysis.medianSpend)})
                    </span>
                  </div>
                </>
              )}

              {chartMode === "mix" && (
                <>
                  <ChartContainer
                    config={chartConfig}
                    className="aspect-auto h-72 w-full"
                  >
                    <BarChart
                      data={mixChartData}
                      margin={{ left: 0, right: 4, top: 6 }}
                    >
                      <CartesianGrid vertical={false} />
                      <XAxis
                        dataKey="month"
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v) => formatShortMonth(String(v))}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tickLine={false}
                        axisLine={false}
                        width={44}
                        tickFormatter={(v: number) => `${v}%`}
                      />
                      <ChartTooltip
                        cursor={{ fillOpacity: 0.25 }}
                        content={
                          <Tip
                            labelFormat={(l) => formatShortMonth(String(l))}
                            isPercent
                          />
                        }
                      />
                      {visibleSeriesKeys.map((k, idx) => (
                        <Bar
                          key={k}
                          dataKey={k}
                          name={String(chartConfig[k]?.label ?? k)}
                          stackId="mix"
                          fill={colorOf.get(k)}
                          radius={
                            idx === visibleSeriesKeys.length - 1
                              ? [4, 4, 0, 0]
                              : [0, 0, 0, 0]
                          }
                        />
                      ))}
                    </BarChart>
                  </ChartContainer>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
                    {allSeriesKeys.map((k) => {
                      const hidden = hiddenSet.has(k)
                      return (
                        <button
                          key={k}
                          type="button"
                          onClick={() => toggleLegendCat(k)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 transition-opacity",
                            hidden
                              ? "border-dashed opacity-45"
                              : "border-border/80 bg-muted/30"
                          )}
                        >
                          <span
                            className="size-2 rounded-full"
                            style={{ background: colorOf.get(k) }}
                          />
                          <span className={cn(hidden && "line-through")}>
                            {chartConfig[k]?.label}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </>
              )}

              {chartMode === "pace" && (
                <>
                  {analysis.pace.series.length === 0 ? (
                    <p className="py-12 text-center text-sm text-muted-foreground">
                      No spending recorded yet to build a pace curve.
                    </p>
                  ) : (
                    <>
                      <ChartContainer
                        config={chartConfig}
                        className="aspect-auto h-72 w-full"
                      >
                        <LineChart
                          data={analysis.pace.series}
                          margin={{ left: 0, right: 8, top: 6 }}
                        >
                          <CartesianGrid vertical={false} />
                          <XAxis
                            dataKey="day"
                            tickLine={false}
                            axisLine={false}
                            tickMargin={6}
                            minTickGap={12}
                          />
                          <YAxis
                            tickLine={false}
                            axisLine={false}
                            width={50}
                            tickFormatter={(v: number) => formatCompact(v)}
                          />
                          <ReferenceLine
                            x={analysis.pace.cutoffDay}
                            stroke="var(--border)"
                            strokeDasharray="3 3"
                          />
                          <ChartTooltip
                            content={
                              <Tip labelFormat={(d) => `Day ${d} of month`} />
                            }
                          />
                          {analysis.pace.months.slice(0, -1).map((m, i) => {
                            const isPrev = m === analysis.pace.prevMonth
                            return (
                              <Line
                                key={m}
                                type="monotone"
                                dataKey={m}
                                name={formatShortMonth(m)}
                                stroke={
                                  PACE_COLORS[(i + 1) % PACE_COLORS.length]
                                }
                                strokeWidth={isPrev ? 2 : 1.25}
                                strokeOpacity={isPrev ? 0.8 : 0.45}
                                strokeDasharray={isPrev ? "4 3" : undefined}
                                dot={false}
                                connectNulls={false}
                              />
                            )
                          })}
                          {analysis.pace.comparison && (
                            <Line
                              type="monotone"
                              dataKey="typical"
                              name="Historical avg"
                              stroke="var(--muted-foreground)"
                              strokeWidth={2}
                              strokeDasharray="2 3"
                              dot={false}
                            />
                          )}
                          {analysis.pace.latestMonth && (
                            <Line
                              type="monotone"
                              dataKey={analysis.pace.latestMonth}
                              name={`${formatShortMonth(analysis.pace.latestMonth)}${analysis.pace.latestMonth === analysis.curMonth ? " (MTD)" : ""}`}
                              stroke={PACE_COLORS[0]}
                              strokeWidth={3}
                              dot={false}
                              connectNulls={false}
                            />
                          )}
                        </LineChart>
                      </ChartContainer>
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        {analysis.pace.latestMonth && (
                          <span className="flex items-center gap-1.5 font-medium text-foreground">
                            <span
                              className="h-0.5 w-3.5 rounded"
                              style={{ background: PACE_COLORS[0] }}
                            />
                            {formatShortMonth(analysis.pace.latestMonth)}
                            {analysis.pace.latestMonth === analysis.curMonth
                              ? " (MTD)"
                              : ""}
                          </span>
                        )}
                        {analysis.pace.comparison && (
                          <span className="flex items-center gap-1.5">
                            <span className="h-0.5 w-3.5 border-t-2 border-dotted border-muted-foreground" />{" "}
                            Historical avg
                          </span>
                        )}
                        {analysis.pace.months.slice(0, -1).map((m, i) => (
                          <span key={m} className="flex items-center gap-1.5">
                            <span
                              className="h-0.5 w-3 rounded"
                              style={{
                                background:
                                  PACE_COLORS[(i + 1) % PACE_COLORS.length],
                              }}
                            />
                            {formatShortMonth(m)}
                          </span>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {/* Category Momentum & Interactive Deep-Dive */}
          {analysis.categories.length > 0 && (
            <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
              <Card className="min-w-0">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <LayersIcon className="size-4" /> Category momentum
                  </CardTitle>
                  <CardDescription>
                    Click any category to inspect its subcategories & monthly
                    curve
                  </CardDescription>
                  <CardAction>
                    <div className="flex gap-1">
                      <Button
                        size="xs"
                        variant={catSortBy === "total" ? "default" : "outline"}
                        onClick={() => setCatSortBy("total")}
                      >
                        By spend
                      </Button>
                      <Button
                        size="xs"
                        variant={
                          catSortBy === "momentum" ? "default" : "outline"
                        }
                        onClick={() => setCatSortBy("momentum")}
                      >
                        Biggest shift
                      </Button>
                    </div>
                  </CardAction>
                </CardHeader>
                <CardContent className="flex flex-col gap-1.5">
                  {sortedCategories.map((cat) => {
                    const selected =
                      activeCategory?.categoryId === cat.categoryId
                    const c = colorOf.get(cat.categoryId) ?? PALETTE[8]
                    return (
                      <button
                        key={cat.categoryId}
                        type="button"
                        onClick={() => selectCategory(cat.categoryId)}
                        className={cn(
                          "flex items-center gap-3 rounded-lg border px-2.5 py-2 text-left transition-colors",
                          selected
                            ? "border-primary/40 bg-muted/60"
                            : "border-transparent hover:bg-muted/40"
                        )}
                      >
                        <span
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ background: c }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-medium">
                              {cat.name}
                            </span>
                            <span className="shrink-0 text-[11px] text-muted-foreground">
                              {cat.activeMonthCount}/{analysis.months.length}m
                            </span>
                          </div>
                          <div className="text-[11px] text-muted-foreground tabular-nums">
                            {formatMoney(cat.avg)}/mo ·{" "}
                            {formatPercent(cat.share)} share · ×{cat.txCount}
                          </div>
                        </div>
                        <Sparkline
                          values={cat.monthly.map((m) => m.amount)}
                          color={c}
                        />
                        <div className="flex w-20 shrink-0 flex-col items-end gap-0.5">
                          <span className="text-xs font-semibold tabular-nums">
                            {formatCompact(cat.total)}
                          </span>
                          <MomentumPill pct={cat.momentumPct} />
                        </div>
                      </button>
                    )
                  })}
                </CardContent>
              </Card>

              {activeCategory && deepDive && (
                <Card className="min-w-0">
                  <CardHeader>
                    <CardTitle className="flex flex-wrap items-center gap-2">
                      <NativeSelect
                        aria-label="Inspect category"
                        className="h-8 w-auto max-w-44 text-sm font-semibold"
                        value={activeCategory.categoryId}
                        onChange={(e) => selectCategory(e.target.value)}
                      >
                        {analysis.categories.map((c) => (
                          <option key={c.categoryId} value={c.categoryId}>
                            {c.name}
                          </option>
                        ))}
                      </NativeSelect>
                      {subcategoryOptions.length > 0 && (
                        <MultiSelectFilter
                          allSelectedByDefault
                          ariaLabel="Subcategories"
                          allLabel="All subcategories"
                          noneLabel="No subcategories"
                          pluralLabel="subcats"
                          placeholder="Filter subcategories…"
                          options={subcategoryOptions}
                          selected={selectedSubKeys}
                          onChange={setSelectedSubKeys}
                          className="min-w-0"
                          triggerClassName="h-8 w-auto max-w-48 text-xs font-medium md:h-8 md:text-xs"
                        />
                      )}
                    </CardTitle>
                    <CardDescription>
                      {deepDive.isFiltered &&
                      deepDive.selectedSubcategoryCount === 0 ? (
                        <>
                          No subcategories selected · 0% of{" "}
                          {activeCategory.name}
                        </>
                      ) : (
                        <>
                          {formatMoney(deepDive.total)} total ·{" "}
                          {formatMoney(deepDive.avg)}/mo avg
                          {deepDive.peak
                            ? ` · Peak ${formatShortMonth(deepDive.peak.month)}`
                            : ""}
                          {deepDive.isFiltered
                            ? ` · ${formatPercent(deepDive.shareOfCategory)} of ${activeCategory.name}`
                            : ""}
                        </>
                      )}
                    </CardDescription>
                    <CardAction>
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={
                          deepDive.isFiltered &&
                          deepDive.selectedSubcategoryCount === 0
                        }
                        onClick={() =>
                          toTxns({
                            category: activeCategory.categoryId,
                            ...selectedSubTxnParams,
                          })
                        }
                      >
                        View txns <ArrowUpRightIcon className="size-3.5" />
                      </Button>
                    </CardAction>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4">
                    {deepDive.isFiltered &&
                    deepDive.selectedSubcategoryCount === 0 ? (
                      <div className="flex h-40 flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-center">
                        <p className="text-xs text-muted-foreground">
                          Select one or more subcategories to view spend &amp;
                          merchants.
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => setSelectedSubKeys(activeSubKeys)}
                        >
                          <RotateCcwIcon className="size-3" /> Select all
                        </Button>
                      </div>
                    ) : (
                      <ChartContainer
                        config={{
                          amount: {
                            label: deepDive.isFiltered
                              ? selectedSubKeys.length === 1
                                ? (deepDive.subcategories.find(
                                    (s) => s.selected
                                  )?.name ?? activeCategory.name)
                                : `${activeCategory.name} (${deepDive.selectedSubcategoryCount} subcats)`
                              : activeCategory.name,
                            color: activeCategoryColor,
                          },
                        }}
                        className="aspect-auto h-40 w-full"
                      >
                        <BarChart
                          data={deepDive.monthly}
                          margin={{ left: 0, right: 4, top: 6 }}
                          onClick={(state) => {
                            const m = state?.activeLabel
                              ? String(state.activeLabel)
                              : ""
                            if (m) {
                              navigate("transactions", "list", {
                                from: m,
                                to: m,
                                category: activeCategory.categoryId,
                                ...selectedSubTxnParams,
                                ...(effectiveScope !== "all"
                                  ? { reimbursement: effectiveScope }
                                  : {}),
                              })
                            }
                          }}
                        >
                          <CartesianGrid vertical={false} />
                          <XAxis
                            dataKey="month"
                            tickLine={false}
                            axisLine={false}
                            tickFormatter={(v) => formatShortMonth(String(v))}
                          />
                          <YAxis
                            tickLine={false}
                            axisLine={false}
                            width={44}
                            tickFormatter={(v: number) => formatCompact(v)}
                          />
                          {deepDive.avg > 0 && (
                            <ReferenceLine
                              y={deepDive.avg}
                              stroke="var(--muted-foreground)"
                              strokeDasharray="4 4"
                              strokeOpacity={0.7}
                            />
                          )}
                          <ChartTooltip
                            cursor={{ fillOpacity: 0.25 }}
                            content={
                              <Tip
                                labelFormat={(l) => formatShortMonth(String(l))}
                              />
                            }
                          />
                          <Bar
                            dataKey="amount"
                            name={
                              deepDive.isFiltered
                                ? selectedSubKeys.length === 1
                                  ? (deepDive.subcategories.find(
                                      (s) => s.selected
                                    )?.name ?? activeCategory.name)
                                  : `${activeCategory.name} (${deepDive.selectedSubcategoryCount}/${deepDive.totalSubcategoryCount})`
                                : activeCategory.name
                            }
                            radius={[4, 4, 0, 0]}
                            className="cursor-pointer"
                          >
                            {deepDive.monthly.map((m) => (
                              <Cell
                                key={m.month}
                                fill={activeCategoryColor}
                                fillOpacity={m.isCurrent ? 0.6 : 1}
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ChartContainer>
                    )}

                    {deepDive.subcategories.length > 0 && (
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-muted-foreground">
                            Subcategories in {activeCategory.name}
                            {deepDive.isFiltered && (
                              <span className="ml-1 font-normal tabular-nums">
                                ({deepDive.selectedSubcategoryCount}/
                                {deepDive.totalSubcategoryCount})
                              </span>
                            )}
                          </span>
                          {deepDive.isFiltered ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => setSelectedSubKeys(activeSubKeys)}
                              className="h-5 px-1.5 text-[11px]"
                            >
                              <RotateCcwIcon className="size-3" /> Select all
                            </Button>
                          ) : (
                            deepDive.subcategories.length > 1 && (
                              <span className="text-[11px] text-muted-foreground">
                                Click to toggle · 2× to solo
                              </span>
                            )
                          )}
                        </div>
                        <div className="flex flex-col gap-1">
                          {(showAllDeepDiveSubs
                            ? deepDive.subcategories
                            : deepDive.subcategories.slice(0, 6)
                          ).map((sc) => (
                            <div
                              key={sc.key}
                              className={cn(
                                "group flex items-center gap-1 rounded-md transition-colors hover:bg-muted/60",
                                !sc.selected && "opacity-45 hover:opacity-75"
                              )}
                            >
                              <button
                                type="button"
                                aria-pressed={sc.selected}
                                title="Click to toggle · Double-click to solo"
                                onClick={() => toggleSubcategory(sc.key)}
                                onDoubleClick={() => soloSubcategory(sc.key)}
                                className="flex min-w-0 flex-1 flex-col gap-1 px-1.5 py-1 text-left"
                              >
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="flex min-w-0 items-center gap-1.5">
                                    <span
                                      className={cn(
                                        "flex size-3.5 shrink-0 items-center justify-center rounded border transition-colors",
                                        sc.selected
                                          ? "border-transparent text-background"
                                          : "border-input bg-transparent"
                                      )}
                                      style={
                                        sc.selected
                                          ? { background: activeCategoryColor }
                                          : undefined
                                      }
                                    >
                                      {sc.selected && (
                                        <CheckIcon className="size-2.5 stroke-[3]" />
                                      )}
                                    </span>
                                    <span
                                      className={cn(
                                        "truncate font-medium",
                                        !sc.selected && "line-through",
                                        !sc.subcategoryId && "italic"
                                      )}
                                    >
                                      {sc.name}
                                    </span>
                                    <span className="shrink-0 font-normal text-muted-foreground tabular-nums">
                                      ×{sc.count} · {formatMoney(sc.avg)}/mo
                                    </span>
                                  </span>
                                  <span className="shrink-0 tabular-nums">
                                    {formatMoney(sc.total)}{" "}
                                    <span className="text-muted-foreground">
                                      {sc.selected
                                        ? formatPercent(sc.filteredShare)
                                        : "off"}
                                    </span>
                                  </span>
                                </div>
                                <div className="h-1 overflow-hidden rounded-full bg-muted">
                                  <div
                                    className="h-full rounded-full transition-all"
                                    style={{
                                      width: sc.selected
                                        ? `${Math.min(100, Math.max(0, sc.filteredShare * 100))}%`
                                        : "0%",
                                      background: activeCategoryColor,
                                    }}
                                  />
                                </div>
                              </button>
                              <button
                                type="button"
                                aria-label={`View transactions for ${sc.name}`}
                                title={`View ${sc.name} transactions`}
                                onClick={() =>
                                  toTxns({
                                    category: activeCategory.categoryId,
                                    subcategory:
                                      sc.subcategoryId || NO_SUBCATEGORY,
                                  })
                                }
                                className="mr-1 shrink-0 rounded p-1 text-muted-foreground opacity-60 transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
                              >
                                <ArrowUpRightIcon className="size-3.5" />
                              </button>
                            </div>
                          ))}
                          {deepDive.subcategories.length > 6 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => setShowAllDeepDiveSubs((v) => !v)}
                              className="self-start text-xs"
                            >
                              {showAllDeepDiveSubs
                                ? "Show less"
                                : `Show all ${deepDive.subcategories.length} subcategories`}
                            </Button>
                          )}
                        </div>
                      </div>
                    )}

                    {(deepDive.topMerchants.length > 0 ||
                      (deepDive.isFiltered &&
                        deepDive.selectedSubcategoryCount > 0 &&
                        activeCategory.topMerchants.length > 0)) && (
                      <div className="flex flex-col gap-2 border-t pt-3">
                        <div className="text-xs font-medium text-muted-foreground">
                          {deepDive.isFiltered
                            ? `Top merchants in selected ${activeCategory.name}`
                            : `Top merchants in ${activeCategory.name}`}
                        </div>
                        {deepDive.topMerchants.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {deepDive.topMerchants.map((m) => (
                              <button
                                key={m.merchantId}
                                type="button"
                                onClick={() =>
                                  toTxns({
                                    category: activeCategory.categoryId,
                                    merchants: m.merchantId,
                                    ...selectedSubTxnParams,
                                  })
                                }
                                className="inline-flex items-center gap-1.5 rounded-full border bg-muted/20 px-2.5 py-1 text-xs transition-colors hover:bg-muted/60"
                              >
                                <MerchantAvatar
                                  merchantId={m.merchantId}
                                  name={m.name}
                                  lookup={lookup}
                                  size="xs"
                                />
                                <span className="font-medium">{m.name}</span>
                                <span className="text-muted-foreground tabular-nums">
                                  {formatCompact(m.total)}
                                </span>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            No tagged merchants in the selected subcategories.
                          </p>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {/* Behavioral Cadence: Daily Heatmap + Multi-Dimension Trajectory */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="min-w-0">
              <CardHeader>
                <CardTitle>Daily spending heatmap & cadence</CardTitle>
                <CardDescription>
                  {analysis.heatmap.noSpendDays} zero-spend days (
                  {formatPercent(analysis.heatmap.noSpendPct)}) · Longest streak{" "}
                  {analysis.heatmap.longestNoSpendStreak}d
                  {analysis.heatmap.weekendDiffPct !== null
                    ? ` · Weekends ${analysis.heatmap.weekendDiffPct >= 0 ? "+" : "−"}${formatPercent(Math.abs(analysis.heatmap.weekendDiffPct))} vs weekdays`
                    : ""}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {analysis.heatmap.weeks.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No days in range.
                  </p>
                ) : (
                  <div className="overflow-x-auto pb-1">
                    <div className="inline-flex min-w-max flex-col gap-1">
                      {/* Month header ticks */}
                      <div className="relative ml-7 h-4 text-[10px] text-muted-foreground">
                        {analysis.heatmap.monthLabels.map((ml) => (
                          <span
                            key={`${ml.weekIndex}-${ml.label}`}
                            className="absolute top-0 whitespace-nowrap"
                            style={{ left: `${ml.weekIndex * 16}px` }}
                          >
                            {ml.label}
                          </span>
                        ))}
                      </div>
                      <div className="flex gap-1">
                        {/* Weekday labels */}
                        <div className="grid w-6 grid-rows-7 gap-1 text-[10px] leading-3 text-muted-foreground">
                          <span>Mon</span>
                          <span />
                          <span>Wed</span>
                          <span />
                          <span>Fri</span>
                          <span />
                          <span>Sun</span>
                        </div>
                        {/* Week columns */}
                        <div className="flex gap-1">
                          {analysis.heatmap.weeks.map((week, wIdx) => (
                            <div key={wIdx} className="grid grid-rows-7 gap-1">
                              {week.map((day, rIdx) => {
                                if (!day)
                                  return <span key={rIdx} className="size-3" />
                                const active = selectedDay?.date === day.date
                                return (
                                  <button
                                    key={day.date}
                                    type="button"
                                    disabled={day.isFuture}
                                    onMouseEnter={() => setHoveredDay(day)}
                                    onMouseLeave={() => setHoveredDay(null)}
                                    onClick={() =>
                                      setSelectedDay((prev) =>
                                        prev?.date === day.date ? null : day
                                      )
                                    }
                                    aria-label={`${day.date}: ${formatMoney(day.netSpent)}`}
                                    title={`${formatDay(day.date)} · ${day.isFuture ? "Future" : `${formatMoney(day.netSpent)} (${day.count} txns)`}`}
                                    className={cn(
                                      "size-3 rounded-[2px] transition-transform",
                                      day.isFuture
                                        ? "bg-muted/25 opacity-40"
                                        : HEATMAP_LEVEL_CLASSES[day.level],
                                      !day.isFuture &&
                                        "hover:scale-125 hover:ring-1 hover:ring-foreground/60",
                                      active && "ring-2 ring-primary"
                                    )}
                                  />
                                )
                              })}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <div className="min-w-0 truncate">
                    {hoveredDay ? (
                      <>
                        <span className="font-medium text-foreground">
                          {formatDay(hoveredDay.date)}
                        </span>{" "}
                        ·{" "}
                        {hoveredDay.isFuture
                          ? "Future"
                          : hoveredDay.netSpent > 0
                            ? `${formatMoney(hoveredDay.netSpent)} (${hoveredDay.count} txns${hoveredDay.topTitle ? ` · Top: ${hoveredDay.topTitle}` : ""})`
                            : "Zero-spend day"}
                      </>
                    ) : analysis.heatmap.maxDay ? (
                      <>
                        Peak day:{" "}
                        <span className="font-medium text-foreground">
                          {formatDay(analysis.heatmap.maxDay.date)}
                        </span>{" "}
                        · {formatMoney(analysis.heatmap.maxDay.netSpent)}
                      </>
                    ) : (
                      "Tap any day to inspect its expenses"
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <span>Less</span>
                    {HEATMAP_LEVEL_CLASSES.map((cls, idx) => (
                      <span
                        key={idx}
                        className={cn("size-2.5 rounded-[2px]", cls)}
                      />
                    ))}
                    <span>More</span>
                  </div>
                </div>

                {/* Weekday vs Weekend mini bar */}
                <div className="grid grid-cols-2 gap-2 border-t pt-2.5 text-xs">
                  <div className="rounded-lg bg-muted/30 px-2.5 py-1.5">
                    <div className="text-[11px] text-muted-foreground">
                      Weekday avg
                    </div>
                    <div className="font-semibold tabular-nums">
                      {formatMoney(analysis.heatmap.weekdayAvg)}/day
                    </div>
                  </div>
                  <div className="rounded-lg bg-muted/30 px-2.5 py-1.5">
                    <div className="text-[11px] text-muted-foreground">
                      Weekend avg
                    </div>
                    <div className="font-semibold tabular-nums">
                      {formatMoney(analysis.heatmap.weekendAvg)}/day
                    </div>
                  </div>
                </div>

                {selectedDay && (
                  <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/20 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-medium">
                        {formatDay(selectedDay.date)} ·{" "}
                        <Money value={selectedDay.netSpent} />
                      </div>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() =>
                          navigate("transactions", "list", {
                            from: monthOf(selectedDay.date),
                            to: monthOf(selectedDay.date),
                            ...(effectiveScope !== "all"
                              ? { reimbursement: effectiveScope }
                              : {}),
                          })
                        }
                      >
                        Open month <ArrowUpRightIcon className="size-3" />
                      </Button>
                    </div>
                    {selectedDayTxns.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No expenses on this day.
                      </p>
                    ) : (
                      <div className="flex max-h-40 flex-col divide-y overflow-y-auto">
                        {selectedDayTxns.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => editor.open(t)}
                            className="flex items-center justify-between gap-2 py-1.5 text-left text-xs hover:bg-muted/50"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <MerchantAvatar
                                merchantId={t.merchantId}
                                name={txnTitle(t, lookup)}
                                lookup={lookup}
                                size="xs"
                              />
                              <span className="truncate font-medium">
                                {txnTitle(t, lookup)}
                              </span>
                              <span className="truncate text-muted-foreground">
                                {categoryName(t.categoryId, lookup)}
                              </span>
                            </span>
                            <Money
                              value={t.amount}
                              className={cn(
                                "shrink-0 font-semibold",
                                isCategorizedRefund(t, lookup) &&
                                  "text-positive"
                              )}
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Dimension Trajectory Explorer */}
            <Card className="min-w-0">
              <CardHeader>
                <CardTitle>Where habits shift</CardTitle>
                <CardDescription>
                  {dimTab === "tickets"
                    ? `Avg expense ${formatMoney(analysis.tickets.avgTicket)} · Median ${formatMoney(analysis.tickets.medianTicket)}`
                    : "Sparklines & momentum across your selected window"}
                </CardDescription>
                <div className="flex flex-wrap gap-1 pt-1">
                  {(
                    [
                      ["merchants", "Merchants"],
                      ["sources", "Sources"],
                      ["tags", "Tags"],
                      ["locations", "Places"],
                      ["tickets", "Ticket sizes"],
                    ] as const
                  ).map(([tab, label]) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => {
                        setDimTab(tab)
                        setShowAllDim(false)
                      }}
                      className={cn(
                        "rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                        dimTab === tab
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </CardHeader>
              <CardContent>
                {dimTab === "tickets" ? (
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-col gap-2.5">
                      {analysis.tickets.buckets.map((b, idx) => (
                        <div key={b.id} className="flex flex-col gap-1">
                          <div className="flex items-baseline justify-between gap-2 text-xs">
                            <span className="flex items-center gap-2 font-medium">
                              <span
                                className="size-2 rounded-full"
                                style={{
                                  background: PALETTE[idx % PALETTE.length],
                                }}
                              />
                              {b.label}{" "}
                              <span className="font-normal text-muted-foreground">
                                ({b.rangeLabel})
                              </span>
                            </span>
                            <span className="tabular-nums">
                              {formatMoney(b.total)}{" "}
                              <span className="text-muted-foreground">
                                · ×{b.count} · {formatPercent(b.share)}
                              </span>
                            </span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.min(100, Math.max(0, b.share * 100))}%`,
                                background: PALETTE[idx % PALETTE.length],
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                    {analysis.tickets.earlierAvgTicket !== null &&
                      analysis.tickets.recentAvgTicket !== null && (
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/25 px-3 py-2 text-xs">
                          <span className="text-muted-foreground">
                            Avg ticket shift (earlier vs recent)
                          </span>
                          <span className="flex items-center gap-2 font-medium tabular-nums">
                            {formatMoney(analysis.tickets.earlierAvgTicket)} →{" "}
                            {formatMoney(analysis.tickets.recentAvgTicket)}
                            <MomentumPill
                              pct={analysis.tickets.avgTicketChangePct}
                            />
                          </span>
                        </div>
                      )}
                  </div>
                ) : dimRows.length === 0 ? (
                  <p className="py-8 text-center text-xs text-muted-foreground">
                    No entries in this dimension.
                  </p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {shownDimRows.map((row, idx) => (
                      <button
                        key={row.key}
                        type="button"
                        onClick={() => {
                          if (dimTab === "merchants")
                            toTxns({ merchants: row.key })
                          else if (dimTab === "sources")
                            toTxns({ source: row.key })
                          else if (dimTab === "locations")
                            toTxns({
                              location:
                                row.key === "__none__" ? "__none__" : row.key,
                            })
                          else if (
                            dimTab === "tags" &&
                            row.key !== "__untagged__"
                          )
                            toTxns({ tag: row.key })
                        }}
                        className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted/50"
                      >
                        {dimTab === "merchants" ? (
                          <MerchantAvatar
                            merchantId={row.key}
                            name={row.label}
                            lookup={lookup}
                            size="xs"
                          />
                        ) : (
                          <span
                            className="size-2 shrink-0 rounded-full"
                            style={{
                              background: PALETTE[idx % PALETTE.length],
                            }}
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium">
                            {row.label}
                          </div>
                          <div className="text-[11px] text-muted-foreground tabular-nums">
                            {formatMoney(row.avg)}/mo ·{" "}
                            {formatPercent(row.share)} · ×{row.count}
                          </div>
                        </div>
                        <Sparkline
                          values={row.monthly}
                          color={PALETTE[idx % PALETTE.length]}
                          width={64}
                          height={22}
                        />
                        <div className="flex w-18 shrink-0 flex-col items-end gap-0.5">
                          <span className="text-xs font-semibold tabular-nums">
                            {formatCompact(row.total)}
                          </span>
                          <MomentumPill pct={row.momentumPct} />
                        </div>
                      </button>
                    ))}
                    {dimRows.length > 8 && (
                      <Button
                        variant="ghost"
                        size="xs"
                        className="self-start"
                        onClick={() => setShowAllDim((v) => !v)}
                      >
                        {showAllDim
                          ? "Show top 8"
                          : `Show all ${dimRows.length}`}
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Recurring Baseline & Budget Adherence History */}
          {(analysis.recurring.length > 0 || analysis.budgetHistory) && (
            <div
              className={cn(
                "grid gap-4",
                analysis.recurring.length > 0 &&
                  analysis.budgetHistory &&
                  "lg:grid-cols-2"
              )}
            >
              {analysis.recurring.length > 0 && (
                <Card className="min-w-0">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <RepeatIcon className="size-4" /> Recurring & repeat
                      commitments
                    </CardTitle>
                    <CardDescription>
                      Fixed baseline ~
                      {formatMoney(analysis.recurringMonthlyTotal)}/mo ·
                      Variable ~{formatMoney(analysis.variableMonthlyAvg)}/mo
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3">
                    {analysis.avgSpend > 0 && (
                      <div className="flex flex-col gap-1">
                        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full"
                            style={{
                              width: `${Math.min(100, (analysis.recurringMonthlyTotal / analysis.avgSpend) * 100)}%`,
                              background: PALETTE[1],
                            }}
                            title={`Recurring ${formatMoney(analysis.recurringMonthlyTotal)}`}
                          />
                          <div
                            className="h-full"
                            style={{
                              width: `${Math.min(100, (analysis.variableMonthlyAvg / analysis.avgSpend) * 100)}%`,
                              background: PALETTE[2],
                            }}
                            title={`Variable ${formatMoney(analysis.variableMonthlyAvg)}`}
                          />
                        </div>
                        <div className="flex justify-between text-[11px] text-muted-foreground">
                          <span className="flex items-center gap-1.5">
                            <span
                              className="size-2 rounded-full"
                              style={{ background: PALETTE[1] }}
                            />
                            Recurring (
                            {formatPercent(
                              Math.min(
                                1,
                                analysis.recurringMonthlyTotal /
                                  analysis.avgSpend
                              )
                            )}
                            )
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span
                              className="size-2 rounded-full"
                              style={{ background: PALETTE[2] }}
                            />
                            Variable (
                            {formatPercent(
                              Math.max(
                                0,
                                1 -
                                  analysis.recurringMonthlyTotal /
                                    analysis.avgSpend
                              )
                            )}
                            )
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-col divide-y">
                      {shownRecurring.map((item) => {
                        const hasDrift =
                          item.prevAmount !== null &&
                          Math.abs(item.driftAmount) >= 10
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() =>
                              item.merchantId
                                ? toTxns({
                                    merchants: item.merchantId,
                                    category: item.categoryId,
                                    subcategory: item.subcategoryId,
                                  })
                                : toTxns({
                                    category: item.categoryId,
                                    subcategory: item.subcategoryId,
                                  })
                            }
                            className="flex items-center justify-between gap-2.5 py-2 text-left hover:bg-muted/40"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                              {item.merchantId ? (
                                <MerchantAvatar
                                  merchantId={item.merchantId}
                                  name={item.label}
                                  lookup={lookup}
                                  size="xs"
                                />
                              ) : (
                                <RepeatIcon className="size-3.5 shrink-0 text-muted-foreground" />
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-xs font-medium">
                                    {item.label}
                                  </span>
                                  <span className="shrink-0 text-[10px] text-muted-foreground">
                                    {item.monthsSeen}/{item.totalMonths}m
                                  </span>
                                  {analysis.hasCurrentMonth && (
                                    <span
                                      className={cn(
                                        "size-1.5 shrink-0 rounded-full",
                                        item.seenInCurrentMonth
                                          ? "bg-positive"
                                          : "bg-muted-foreground/40"
                                      )}
                                      title={
                                        item.seenInCurrentMonth
                                          ? "Seen this month"
                                          : "Not yet seen this month"
                                      }
                                    />
                                  )}
                                </div>
                                <div className="truncate text-[11px] text-muted-foreground">
                                  {categoryName(item.categoryId, lookup)}
                                  {hasDrift && (
                                    <span
                                      className={cn(
                                        "ml-1.5",
                                        item.driftAmount > 0
                                          ? "text-deduction"
                                          : "text-positive"
                                      )}
                                    >
                                      {item.driftAmount > 0 ? "+" : "−"}
                                      {formatMoney(
                                        Math.abs(item.driftAmount)
                                      )}{" "}
                                      vs prior
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="shrink-0 text-right">
                              <div className="text-xs font-semibold tabular-nums">
                                {formatMoney(item.typicalAmount)}/mo
                              </div>
                              <div className="text-[11px] text-muted-foreground tabular-nums">
                                {formatCompact(item.totalAmount)} total
                              </div>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                    {analysis.recurring.length > 7 && (
                      <Button
                        variant="ghost"
                        size="xs"
                        className="self-start"
                        onClick={() => setShowAllRecurring((v) => !v)}
                      >
                        {showAllRecurring
                          ? "Show top 7"
                          : `Show all ${analysis.recurring.length}`}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              )}

              {analysis.budgetHistory && (
                <Card className="min-w-0">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <WalletIcon className="size-4" /> Budget adherence history
                    </CardTitle>
                    <CardDescription>
                      On track {analysis.budgetHistory.monthsOnTrack}/
                      {analysis.budgetHistory.activeBudgetMonths} months · Avg
                      utilization{" "}
                      {formatPercent(analysis.budgetHistory.avgUtilization)}
                    </CardDescription>
                    <CardAction>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => navigate("budget", "overview")}
                      >
                        Budgets <ArrowUpRightIcon className="size-3.5" />
                      </Button>
                    </CardAction>
                  </CardHeader>
                  <CardContent className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="text-left text-[11px] text-muted-foreground">
                        <tr>
                          <th className="py-1.5 pr-2 font-medium">Budget</th>
                          {analysis.budgetHistory.months.map((m) => (
                            <th
                              key={m}
                              className="px-0.5 py-1.5 text-center font-medium whitespace-nowrap"
                            >
                              {formatShortMonth(m).replace(" ", "’")}
                              {m === analysis.curMonth && (
                                <span className="ml-0.5 text-[9px] text-primary">
                                  *
                                </span>
                              )}
                            </th>
                          ))}
                          <th className="py-1.5 pl-1.5 text-right font-medium">
                            Hit
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {analysis.budgetHistory.rows.map((row) => (
                          <tr key={row.budget.id} className="border-t">
                            <td
                              className="max-w-28 truncate py-1.5 pr-2 font-medium sm:max-w-36"
                              title={row.label}
                            >
                              {row.label}
                            </td>
                            {row.cells.map((cell, i) => {
                              const m = analysis.budgetHistory!.months[i]
                              const pct = Number.isFinite(cell.ratio)
                                ? Math.round(cell.ratio * 100)
                                : null
                              return (
                                <td key={m} className="px-0.5 py-1 text-center">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      navigate("budget", "overview", {
                                        month: m,
                                      })
                                    }
                                    title={`${row.label} (${formatShortMonth(m)}): ${formatMoney(cell.spent)} / ${formatMoney(cell.limit)}`}
                                    className={cn(
                                      "inline-block min-w-8 rounded px-1 py-0.5 text-[10px] font-medium tabular-nums transition-opacity hover:opacity-80",
                                      cell.spent === 0 && cell.limit === 0
                                        ? "text-muted-foreground"
                                        : cell.state === "over"
                                          ? "bg-deduction/15 text-deduction"
                                          : cell.state === "warning"
                                            ? "bg-tax/15 text-tax"
                                            : "bg-positive/15 text-positive"
                                    )}
                                  >
                                    {pct !== null ? `${pct}%` : "—"}
                                  </button>
                                </td>
                              )
                            })}
                            <td className="py-1.5 pl-1.5 text-right text-muted-foreground tabular-nums">
                              {row.monthsUnder}/{row.activeMonths}
                            </td>
                          </tr>
                        ))}
                        <tr className="border-t-2 font-semibold">
                          <td className="py-2 pr-2">Total budget</td>
                          {analysis.budgetHistory.monthlyTotals.map((tot) => (
                            <td
                              key={tot.month}
                              className="px-0.5 py-2 text-center"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  navigate("budget", "overview", {
                                    month: tot.month,
                                  })
                                }
                                title={`${formatShortMonth(tot.month)}: ${formatMoney(tot.spent)} / ${formatMoney(tot.limit)}`}
                                className={cn(
                                  "inline-block min-w-8 rounded px-1 py-0.5 text-[10px] tabular-nums",
                                  tot.spent === 0
                                    ? "text-muted-foreground"
                                    : tot.state === "over"
                                      ? "bg-deduction/20 text-deduction"
                                      : tot.state === "warning"
                                        ? "bg-tax/20 text-tax"
                                        : "bg-positive/20 text-positive"
                                )}
                              >
                                {tot.limit > 0 && tot.spent > 0
                                  ? `${Math.round(tot.ratio * 100)}%`
                                  : "—"}
                              </button>
                            </td>
                          ))}
                          <td className="py-2 pl-1.5 text-right tabular-nums">
                            {analysis.budgetHistory.monthsOnTrack}/
                            {analysis.budgetHistory.activeBudgetMonths}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {/* Upgraded Month-by-Month Scorecard */}
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ScaleIcon className="size-4" /> Month-by-month scorecard
              </CardTitle>
              <CardDescription>
                Click any month row to inspect its transactions · MTD marks the
                in-progress month
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <SortableHead
                      className="pr-2"
                      label="Month"
                      sortKey="month"
                      sort={sort}
                      onSort={handleSort}
                    />
                    <SortableHead
                      className="px-1.5"
                      label="Txns"
                      sortKey="txCount"
                      sort={sort}
                      onSort={handleSort}
                      align="right"
                    />
                    <SortableHead
                      className="px-1.5"
                      label="Spent"
                      sortKey="spent"
                      sort={sort}
                      onSort={handleSort}
                      align="right"
                    />
                    <SortableHead
                      className="px-1.5"
                      label="vs avg"
                      sortKey="vsAvg"
                      sort={sort}
                      onSort={handleSort}
                      align="right"
                    />
                    <SortableHead
                      className="px-1.5"
                      label="MoM"
                      sortKey="mom"
                      sort={sort}
                      onSort={handleSort}
                      align="right"
                    />
                    <SortableHead
                      className="px-1.5"
                      label="3M avg"
                      sortKey="rolling3"
                      sort={sort}
                      onSort={handleSort}
                      align="right"
                    />
                    <SortableHead
                      className="px-1.5"
                      label="Inflow"
                      sortKey="income"
                      sort={sort}
                      onSort={handleSort}
                      align="right"
                    />
                    <SortableHead
                      className="px-1.5"
                      label="Invested"
                      sortKey="invested"
                      sort={sort}
                      onSort={handleSort}
                      align="right"
                    />
                    <SortableHead
                      className="px-1.5"
                      label="Saved"
                      sortKey="savingsRate"
                      sort={sort}
                      onSort={handleSort}
                      align="right"
                    />
                    <th className="py-2 pl-2 text-left font-medium whitespace-nowrap">
                      Top category
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedTableRows.map((r) => (
                    <tr
                      key={r.month}
                      onClick={() =>
                        navigate("transactions", "list", {
                          from: r.month,
                          to: r.month,
                          ...(effectiveScope !== "all"
                            ? { reimbursement: effectiveScope }
                            : {}),
                        })
                      }
                      className="cursor-pointer border-t hover:bg-muted/40"
                    >
                      <td className="py-2 pr-2 font-medium whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          {formatShortMonth(r.month)}
                          {r.isCurrent && (
                            <Badge
                              variant="outline"
                              className="h-4 px-1 text-[9px]"
                            >
                              MTD
                            </Badge>
                          )}
                        </span>
                      </td>
                      <td
                        className="px-1.5 py-2 text-right text-xs text-muted-foreground tabular-nums"
                        title={
                          r.txCount
                            ? `Avg ticket ${formatMoney(r.avgTicket)}`
                            : undefined
                        }
                      >
                        {r.txCount || "—"}
                      </td>
                      <td className="px-1.5 py-2 text-right font-medium whitespace-nowrap">
                        <Money value={r.netSpent} />
                      </td>
                      <td
                        className={cn(
                          "px-1.5 py-2 text-right text-xs whitespace-nowrap tabular-nums",
                          r.vsAvgPct === null
                            ? "text-muted-foreground"
                            : r.vsAvgPct > 0
                              ? "text-deduction"
                              : "text-positive"
                        )}
                      >
                        {r.vsAvgPct !== null
                          ? `${r.vsAvgPct >= 0 ? "+" : "−"}${formatPercent(Math.abs(r.vsAvgPct))}`
                          : "—"}
                      </td>
                      <td
                        className={cn(
                          "px-1.5 py-2 text-right text-xs whitespace-nowrap tabular-nums",
                          r.momPct === null
                            ? "text-muted-foreground"
                            : r.momPct > 0
                              ? "text-deduction"
                              : "text-positive"
                        )}
                      >
                        {r.momPct !== null
                          ? `${r.momPct >= 0 ? "+" : "−"}${formatPercent(Math.abs(r.momPct))}`
                          : "—"}
                      </td>
                      <td className="px-1.5 py-2 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                        {r.rolling3 !== null ? formatMoney(r.rolling3) : "—"}
                      </td>
                      <td className="px-1.5 py-2 text-right whitespace-nowrap text-positive tabular-nums">
                        {r.income ? formatMoney(r.income) : "—"}
                      </td>
                      <td className="px-1.5 py-2 text-right whitespace-nowrap text-bonus tabular-nums">
                        {r.invested ? formatMoney(r.invested) : "—"}
                      </td>
                      <td className="px-1.5 py-2 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                        {r.savingsRate !== null
                          ? formatPercent(r.savingsRate)
                          : "—"}
                      </td>
                      <td className="py-2 pl-2 text-xs whitespace-nowrap">
                        {r.topCategory ? (
                          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                            <span
                              className="size-2 shrink-0 rounded-full"
                              style={{
                                background:
                                  colorOf.get(r.topCategory.categoryId) ??
                                  PALETTE[8],
                              }}
                            />
                            <span className="text-foreground">
                              {categoryName(r.topCategory.categoryId, lookup)}
                            </span>
                            <span className="tabular-nums">
                              ({formatCompact(r.topCategory.amount)})
                            </span>
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t-2 font-semibold">
                    <td className="py-2 pr-2 whitespace-nowrap">
                      Period total
                    </td>
                    <td className="px-1.5 py-2 text-right text-xs text-muted-foreground tabular-nums">
                      {totalTxCount}
                    </td>
                    <td className="px-1.5 py-2 text-right whitespace-nowrap">
                      <Money value={analysis.summary.netSpent} />
                    </td>
                    <td className="px-1.5 py-2 text-right text-xs text-muted-foreground">
                      —
                    </td>
                    <td className="px-1.5 py-2 text-right text-xs text-muted-foreground">
                      —
                    </td>
                    <td className="px-1.5 py-2 text-right text-xs text-muted-foreground">
                      —
                    </td>
                    <td className="px-1.5 py-2 text-right whitespace-nowrap text-positive tabular-nums">
                      {analysis.summary.income
                        ? formatMoney(analysis.summary.income)
                        : "—"}
                    </td>
                    <td className="px-1.5 py-2 text-right whitespace-nowrap text-bonus tabular-nums">
                      {analysis.summary.invested
                        ? formatMoney(analysis.summary.invested)
                        : "—"}
                    </td>
                    <td className="px-1.5 py-2 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                      {analysis.avgSavingsRate !== null
                        ? formatPercent(analysis.avgSavingsRate)
                        : "—"}
                    </td>
                    <td className="py-2 pl-2 text-xs whitespace-nowrap text-muted-foreground">
                      {analysis.categories[0]
                        ? `${analysis.categories[0].name} (${formatPercent(analysis.categories[0].share)})`
                        : "—"}
                    </td>
                  </tr>
                  <tr className="border-t text-xs text-muted-foreground">
                    <td className="py-2 pr-2 whitespace-nowrap">
                      Monthly avg ({analysis.benchmarkMonths.length} mo)
                    </td>
                    <td className="px-1.5 py-2 text-right tabular-nums">
                      {avgTxCount || "—"}
                    </td>
                    <td className="px-1.5 py-2 text-right font-medium whitespace-nowrap text-foreground">
                      <Money value={analysis.avgSpend} />
                    </td>
                    <td className="px-1.5 py-2 text-right">—</td>
                    <td className="px-1.5 py-2 text-right">—</td>
                    <td className="px-1.5 py-2 text-right">—</td>
                    <td className="px-1.5 py-2 text-right whitespace-nowrap tabular-nums">
                      {analysis.avgIncome
                        ? formatMoney(analysis.avgIncome)
                        : "—"}
                    </td>
                    <td className="px-1.5 py-2 text-right whitespace-nowrap tabular-nums">
                      {analysis.avgInvested
                        ? formatMoney(analysis.avgInvested)
                        : "—"}
                    </td>
                    <td className="px-1.5 py-2 text-right whitespace-nowrap tabular-nums">
                      {analysis.avgSavingsRate !== null
                        ? formatPercent(analysis.avgSavingsRate)
                        : "—"}
                    </td>
                    <td className="py-2 pl-2 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2Icon className="size-3 text-positive" />{" "}
                        Median {formatMoney(analysis.medianSpend)}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
