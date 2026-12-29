import * as React from "react"
import { cn } from "cn"
import {
  ArrowDownLeftIcon,
  ArrowLeftRightIcon,
  ArrowUpRightIcon,
  CalendarIcon,
  HandCoinsIcon,
  PiggyBankIcon,
  ReceiptIcon,
  WalletIcon,
  XIcon,
} from "lucide-react"
import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts"

import {
  defaultRangeState,
  Kpi,
  ProgressBar,
  RangePicker,
  SubTabs,
  type RangeState,
} from "@/components/common"
import { MerchantAvatar } from "@/components/merchant-avatar"
import { BreakdownView } from "@/components/tabs/breakdown"
import { CashflowView } from "@/components/tabs/cashflow"
import { TrendsView } from "@/components/tabs/trends"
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
import { useNavigate, type Route } from "@/hooks/use-route"
import { summarize, type Group } from "@/lib/analytics"
import { budgetStatuses, budgetTotals } from "@/lib/budgets"
import {
  elapsedDaysForPeriods,
  filterBySelectedPeriods,
  OVERVIEW_KPI_LABELS,
  overviewDrillParams,
  overviewGroupSum,
  overviewKpiTotal,
  overviewPeriodSeries,
  toggleSelection,
  type OverviewKpiId,
} from "@/lib/dashboard-filters"
import { monthsBetween } from "@/lib/dates"
import {
  formatCompact,
  formatDay,
  formatMoney,
  formatPercent,
  formatShortMonth,
} from "@/lib/format"
import { categoryName, isForOthers, sourceName } from "@/lib/taxonomy"

/** Distinct hues that read well in both themes. */
export const PALETTE = [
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

const Tip = ({
  active,
  payload,
  label,
  labelFormat,
}: {
  active?: boolean
  payload?: { name?: string; value?: number; color?: string }[]
  label?: string | number
  labelFormat?: (l: string | number) => string
}) =>
  active && payload?.length ? (
    <div className="rounded-lg bg-popover px-3 py-2 text-xs shadow-lg ring-1 ring-foreground/10">
      <div className="mb-1 font-medium">
        {labelFormat && label !== undefined ? labelFormat(label) : label}
      </div>
      {payload
        .filter((p) => p.value)
        .map((p) => (
          <div key={p.name} className="flex items-center gap-2">
            <span
              className="size-2 rounded-full"
              style={{ background: p.color }}
            />
            <span className="flex-1 text-muted-foreground">{p.name}</span>
            <span className="tabular-nums">{formatMoney(p.value ?? 0)}</span>
          </div>
        ))}
    </div>
  ) : null

/** Ranked bars; each row links to the matching transactions. */
function BarList({
  groups,
  label,
  total,
  onSelect,
  renderLeading,
  emptyLabel = "No spending in this period.",
  limit = 8,
}: {
  groups: Group[]
  label: (key: string) => string
  total: number
  onSelect?: (key: string) => void
  renderLeading?: (key: string) => React.ReactNode
  emptyLabel?: string
  limit?: number
}) {
  const [all, setAll] = React.useState(false)
  const shown = all ? groups : groups.slice(0, limit)
  if (!groups.length)
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        {emptyLabel}
      </p>
    )
  return (
    <div className="flex flex-col gap-2.5">
      {shown.map((g, i) => (
        <button
          key={g.key}
          className="flex flex-col gap-1 rounded-md text-left hover:opacity-80"
          onClick={() => onSelect?.(g.key)}
        >
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              {renderLeading ? (
                renderLeading(g.key)
              ) : (
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ background: PALETTE[i % PALETTE.length] }}
                />
              )}
              <span className="truncate">{label(g.key)}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                ×{g.count}
              </span>
            </span>
            <span className="shrink-0 tabular-nums">
              {formatMoney(g.amount)}{" "}
              <span className="text-xs text-muted-foreground">
                {total > 0 && g.amount > 0
                  ? formatPercent(g.amount / total)
                  : ""}
              </span>
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full"
              style={{
                width: `${total > 0 ? Math.min(100, Math.max(0, (g.amount / total) * 100)) : 0}%`,
                background: PALETTE[i % PALETTE.length],
              }}
            />
          </div>
        </button>
      ))}
      {groups.length > limit && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => setAll(!all)}
        >
          {all ? "Show less" : `Show all ${groups.length}`}
        </Button>
      )}
    </div>
  )
}

type Scope = "all" | "personal" | "for-others"

const KPI_BAR_COLORS: Record<OverviewKpiId, string> = {
  inflow: "oklch(0.72 0.15 155)",
  spent: PALETTE[0],
  "avg-per-day": PALETTE[0],
  invested: PALETTE[1],
  transfers: PALETTE[8],
  pending: PALETTE[3],
}

function chartMeta(
  selectedKpis: readonly OverviewKpiId[],
  single: string | null
): { title: string; seriesLabel: string; color: string } {
  const prefix = single ? "Daily" : "Monthly"
  if (selectedKpis.length === 0) {
    return {
      title: `${prefix} spending`,
      seriesLabel: "Spent",
      color: PALETTE[0],
    }
  }
  if (selectedKpis.length === 1) {
    const kpi = selectedKpis[0]
    switch (kpi) {
      case "inflow":
        return { title: `${prefix} inflow`, seriesLabel: "Inflow", color: KPI_BAR_COLORS.inflow }
      case "spent":
        return { title: `${prefix} spending`, seriesLabel: "Spent", color: KPI_BAR_COLORS.spent }
      case "avg-per-day":
        return {
          title: single ? "Daily spending" : "Monthly avg per day",
          seriesLabel: single ? "Spent" : "Avg / day",
          color: KPI_BAR_COLORS["avg-per-day"],
        }
      case "invested":
        return { title: `${prefix} invested`, seriesLabel: "Invested", color: KPI_BAR_COLORS.invested }
      case "transfers":
        return { title: `${prefix} transfers`, seriesLabel: "Transfers", color: KPI_BAR_COLORS.transfers }
      case "pending":
        return {
          title: `${prefix} awaiting reimbursement`,
          seriesLabel: "Awaiting reimbursement",
          color: KPI_BAR_COLORS.pending,
        }
    }
  }
  return {
    title: `${prefix} · ${selectedKpis.map((k) => OVERVIEW_KPI_LABELS[k]).join(" + ")}`,
    seriesLabel: "Filtered total",
    color: KPI_BAR_COLORS[selectedKpis[0]],
  }
}

function Overview({ range }: { range: RangeState }) {
  const { config, lookup, budgets } = useAppData()
  const navigate = useNavigate()
  const { transactions, loading } = useTransactions(range.range)
  const [scope, setScope] = usePersistedState<Scope>(
    "dashboard-scope",
    () => "all"
  )
  const [selectedKpis, setSelectedKpis] = React.useState<OverviewKpiId[]>([])
  const rangeKey = `${range.range.from}..${range.range.to}`
  const [periodState, setPeriodState] = React.useState<{
    rangeKey: string
    keys: string[]
  }>({ rangeKey, keys: [] })
  const selectedPeriods = React.useMemo(
    () => (periodState.rangeKey === rangeKey ? periodState.keys : []),
    [periodState, rangeKey]
  )
  const setSelectedPeriods = React.useCallback(
    (updater: (prev: string[]) => string[]) =>
      setPeriodState((prev) => ({
        rangeKey,
        keys: updater(prev.rangeKey === rangeKey ? prev.keys : []),
      })),
    [rangeKey]
  )
  const togglePeriod = React.useCallback(
    (key: string) => setSelectedPeriods((prev) => toggleSelection(prev, key)),
    [setSelectedPeriods]
  )
  const toggleKpi = React.useCallback(
    (kpi: OverviewKpiId) => setSelectedKpis((prev) => toggleSelection(prev, kpi)),
    []
  )

  const scoped = React.useMemo(
    () =>
      scope === "all"
        ? transactions
        : scope === "personal"
          ? transactions.filter((t) => !isForOthers(t, lookup))
          : transactions.filter((t) => isForOthers(t, lookup)),
    [transactions, scope, lookup]
  )
  const months = monthsBetween(range.range.from, range.range.to)
  const single = months.length === 1 ? months[0] : null
  const periodMode = single ? "day" : "month"

  const periodScoped = React.useMemo(
    () => filterBySelectedPeriods(scoped, selectedPeriods, periodMode),
    [scoped, selectedPeriods, periodMode]
  )

  const s = React.useMemo(() => summarize(periodScoped, lookup), [periodScoped, lookup])
  const elapsedDays = elapsedDaysForPeriods(months, selectedPeriods, periodMode)

  const drillParams = React.useMemo(
    () => overviewDrillParams(range, scope, selectedPeriods, single, selectedKpis, config),
    [range, scope, selectedPeriods, single, selectedKpis, config]
  )
  const toTxns = (params: Record<string, string | undefined> = {}) =>
    navigate("transactions", "list", { ...drillParams, ...params })

  const byCategory = React.useMemo(
    () => overviewGroupSum(periodScoped, (t) => t.categoryId, selectedKpis, lookup),
    [periodScoped, selectedKpis, lookup]
  )
  const byMerchant = React.useMemo(
    () =>
      overviewGroupSum(
        periodScoped.filter((t) => t.merchantId),
        (t) => t.merchantId,
        selectedKpis,
        lookup
      ),
    [periodScoped, selectedKpis, lookup]
  )
  const bySource = React.useMemo(
    () => overviewGroupSum(periodScoped, (t) => t.sourceId, selectedKpis, lookup),
    [periodScoped, selectedKpis, lookup]
  )
  const listTotal = React.useMemo(
    () =>
      selectedKpis.length === 0
        ? s.netSpent
        : overviewKpiTotal(periodScoped, selectedKpis, lookup),
    [selectedKpis, s.netSpent, periodScoped, lookup]
  )
  const budget =
    single && budgets.length
      ? budgetTotals(budgetStatuses(budgets, transactions, single, lookup))
      : null

  const chartData = React.useMemo(
    () => overviewPeriodSeries(scoped, range.range, single, selectedKpis, lookup),
    [scoped, range.range, single, selectedKpis, lookup]
  )
  const meta = chartMeta(selectedKpis, single)
  const chartConfig = {
    amount: { label: meta.seriesLabel, color: meta.color },
  } satisfies ChartConfig

  const selectedPeriodSet = React.useMemo(() => new Set(selectedPeriods), [selectedPeriods])
  const selectedKpiSet = React.useMemo(() => new Set(selectedKpis), [selectedKpis])
  const hasKpiFilter = selectedKpis.length > 0
  const hasAnyFilter = hasKpiFilter || selectedPeriods.length > 0

  const sortedSelectedPeriods = React.useMemo(
    () => [...selectedPeriods].sort(),
    [selectedPeriods]
  )

  if (loading && !transactions.length)
    return (
      <p className="py-10 text-center text-sm text-muted-foreground">
        Loading…
      </p>
    )

  const hasForOthers = transactions.some((t) => isForOthers(t, lookup))
  const emptyListLabel = hasKpiFilter
    ? "No matching transactions in this period."
    : "No spending in this period."

  return (
    <div className="flex flex-col gap-4">
      {hasForOthers && (
        <div className="flex flex-wrap items-center gap-1.5">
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
                "rounded-full border px-3 py-1 text-xs",
                scope === val
                  ? "border-primary bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi
          label="Inflow"
          icon={ArrowDownLeftIcon}
          value={formatMoney(s.income)}
          tone={s.income ? "positive" : "muted"}
          active={selectedKpiSet.has("inflow")}
          dimmed={hasKpiFilter && !selectedKpiSet.has("inflow")}
          onClick={() => toggleKpi("inflow")}
          hint={
            s.income >= 1000 && (s.income - s.netSpent) / s.income >= -2
              ? `${formatPercent((s.income - s.netSpent) / s.income)} saved`
              : undefined
          }
        />
        <Kpi
          label="Spent"
          icon={ReceiptIcon}
          value={formatMoney(s.netSpent)}
          active={selectedKpiSet.has("spent")}
          dimmed={hasKpiFilter && !selectedKpiSet.has("spent")}
          onClick={() => toggleKpi("spent")}
          hint={
            s.refunds
              ? `after ${formatMoney(s.refunds)} refunds`
              : `${s.spendCount} expenses`
          }
        />
        <Kpi
          label="Avg per day"
          icon={CalendarIcon}
          value={formatMoney(elapsedDays ? s.netSpent / elapsedDays : 0)}
          active={selectedKpiSet.has("avg-per-day")}
          dimmed={hasKpiFilter && !selectedKpiSet.has("avg-per-day")}
          onClick={() => toggleKpi("avg-per-day")}
          hint={`${elapsedDays} ${elapsedDays === 1 ? "day" : "days"}`}
        />
        <Kpi
          label="Invested"
          icon={PiggyBankIcon}
          value={formatMoney(s.invested)}
          active={selectedKpiSet.has("invested")}
          dimmed={hasKpiFilter && !selectedKpiSet.has("invested")}
          onClick={() => toggleKpi("invested")}
          hint={
            s.payrollInvested
              ? [
                  `Bank ${formatCompact(s.bankInvested)}`,
                  ...(s.epfInvested > 0
                    ? [`EPF ${formatCompact(s.epfInvested)}`]
                    : []),
                  ...(s.npsInvested > 0
                    ? [`NPS ${formatCompact(s.npsInvested)}`]
                    : []),
                  ...(s.epfInvested === 0 && s.npsInvested === 0
                    ? [`Payroll ${formatCompact(s.payrollInvested)}`]
                    : []),
                ].join(" · ")
              : undefined
          }
        />
        <Kpi
          label="Transfers"
          icon={ArrowLeftRightIcon}
          value={formatMoney(s.transferred)}
          tone="muted"
          active={selectedKpiSet.has("transfers")}
          dimmed={hasKpiFilter && !selectedKpiSet.has("transfers")}
          onClick={() => toggleKpi("transfers")}
        />
        <Kpi
          label="Awaiting reimbursement"
          icon={HandCoinsIcon}
          value={formatMoney(s.pendingReimbursement)}
          tone={s.pendingReimbursement ? "negative" : "muted"}
          active={selectedKpiSet.has("pending")}
          dimmed={hasKpiFilter && !selectedKpiSet.has("pending")}
          onClick={() => toggleKpi("pending")}
          hint={s.refunds ? `${formatMoney(s.refunds)} refunds` : undefined}
        />
      </div>

      {hasAnyFilter && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-muted/30 px-3 py-2 text-xs">
          <span className="mr-1 font-medium text-muted-foreground">Filtered by:</span>
          {selectedKpis.map((kpi) => (
            <Badge key={kpi} variant="secondary" className="gap-1">
              {OVERVIEW_KPI_LABELS[kpi]}
              <button
                type="button"
                aria-label={`Remove ${OVERVIEW_KPI_LABELS[kpi]} filter`}
                onClick={() => toggleKpi(kpi)}
              >
                <XIcon className="size-3" />
              </button>
            </Badge>
          ))}
          {sortedSelectedPeriods.map((p) => {
            const label = single ? formatDay(p) : formatShortMonth(p)
            return (
              <Badge key={p} variant="secondary" className="gap-1">
                {label}
                <button
                  type="button"
                  aria-label={`Remove ${label} filter`}
                  onClick={() => togglePeriod(p)}
                >
                  <XIcon className="size-3" />
                </button>
              </Badge>
            )
          })}
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="xs" onClick={() => toTxns()}>
              View transactions <ArrowUpRightIcon className="size-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                setSelectedKpis([])
                setSelectedPeriods(() => [])
              }}
            >
              <XIcon className="size-3.5" /> Clear
            </Button>
          </div>
        </div>
      )}

      {budget && (
        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <WalletIcon className="size-4" /> Budget this month
            </CardTitle>
            <CardDescription>
              {formatMoney(budget.spent)} of {formatMoney(budget.limit)} ·{" "}
              {budget.remaining >= 0
                ? `${formatMoney(budget.remaining)} left`
                : `${formatMoney(-budget.remaining)} over`}
            </CardDescription>
            <CardAction>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  navigate("budget", "overview", { month: single! })
                }
              >
                Details
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            <ProgressBar
              ratio={budget.ratio}
              state={
                budget.ratio > 1
                  ? "over"
                  : budget.ratio >= 0.8
                    ? "warning"
                    : "ok"
              }
            />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{meta.title}</CardTitle>
          <CardDescription>
            {selectedPeriods.length > 0
              ? `${selectedPeriods.length} ${single ? "day" : "month"}${selectedPeriods.length === 1 ? "" : "s"} selected · Click bars to toggle`
              : "Click bars to filter (multi-select)"}
          </CardDescription>
          {selectedPeriods.length > 0 && (
            <CardAction>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => setSelectedPeriods(() => [])}
              >
                <XIcon className="size-3.5" /> Clear
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent>
          <ChartContainer
            config={chartConfig}
            className="aspect-auto h-52 w-full"
          >
            <BarChart
              data={chartData}
              margin={{ left: 0, right: 0, top: 4 }}
            >
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="x"
                tickLine={false}
                axisLine={false}
                tickMargin={6}
                minTickGap={8}
                tickFormatter={(v) =>
                  single ? String(v) : formatShortMonth(String(v))
                }
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={48}
                tickFormatter={(v: number) => formatCompact(v)}
              />
              <ChartTooltip
                cursor={{ fillOpacity: 0.3 }}
                content={
                  <Tip
                    labelFormat={(l) =>
                      single
                        ? `${l} ${formatShortMonth(single)}`
                        : formatShortMonth(String(l))
                    }
                  />
                }
              />
              <Bar
                dataKey="amount"
                name={meta.seriesLabel}
                fill="var(--color-amount)"
                radius={[4, 4, 0, 0]}
                className="cursor-pointer"
                background={(bgProps) => {
                  const key = chartData[bgProps.index]?.key
                  return (
                    <rect
                      x={bgProps.x}
                      y={bgProps.y}
                      width={bgProps.width}
                      height={bgProps.height}
                      fill="transparent"
                      className="cursor-pointer"
                      onClick={() => key && togglePeriod(key)}
                    />
                  )
                }}
                onClick={(_data, idx) => {
                  const key = chartData[idx]?.key
                  if (key) togglePeriod(key)
                }}
              >
                {chartData.map((d) => {
                  const selected = selectedPeriodSet.has(d.key)
                  const dimmed = selectedPeriods.length > 0 && !selected
                  return (
                    <Cell
                      key={d.key}
                      fill="var(--color-amount)"
                      fillOpacity={dimmed ? 0.25 : 1}
                      stroke={selected ? "var(--foreground)" : "none"}
                      strokeWidth={selected ? 1.5 : 0}
                    />
                  )
                })}
              </Bar>
            </BarChart>
          </ChartContainer>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>By category</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList
              groups={byCategory}
              total={listTotal}
              label={(k) => categoryName(k, lookup)}
              emptyLabel={emptyListLabel}
              onSelect={(k) => toTxns({ category: k })}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Top merchants</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList
              groups={byMerchant}
              total={listTotal}
              label={(k) => lookup.merchants.get(k)?.name ?? k}
              emptyLabel={emptyListLabel}
              renderLeading={(k) => (
                <MerchantAvatar merchantId={k} lookup={lookup} size="xs" />
              )}
              onSelect={(k) => toTxns({ merchant: k })}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>By payment source</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList
              groups={bySource}
              total={listTotal}
              label={(k) => sourceName(k, lookup)}
              emptyLabel={emptyListLabel}
              onSelect={(k) => toTxns({ source: k })}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

export function DashboardTab({ route }: { route: Route }) {
  const navigate = useNavigate()
  const [range, setRange] = usePersistedRange(
    "dashboard-range",
    defaultRangeState
  )
  const sub =
    route.sub === "cashflow" ||
    route.sub === "trends" ||
    route.sub === "breakdown"
      ? route.sub
      : "overview"
  return (
    <div className="flex flex-col gap-4">
      <SubTabs
        tabs={[
          { value: "overview", label: "Overview" },
          { value: "cashflow", label: "Cashflow" },
          { value: "trends", label: "Trends" },
          { value: "breakdown", label: "Breakdown" },
        ]}
        value={sub}
        onChange={(v) => navigate("dashboard", v)}
      />
      {sub !== "trends" && <RangePicker value={range} onChange={setRange} />}
      {sub === "overview" && <Overview range={range} />}
      {sub === "cashflow" && <CashflowView range={range} />}
      {sub === "trends" && <TrendsView />}
      {sub === "breakdown" && <BreakdownView range={range} />}
    </div>
  )
}
