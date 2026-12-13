import * as React from "react"
import { cn } from "cn"
import { ArrowDownLeftIcon, ArrowLeftRightIcon, CalendarIcon, HandCoinsIcon, PiggyBankIcon, ReceiptIcon, WalletIcon } from "lucide-react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"

import { defaultRangeState, Kpi, Money, ProgressBar, RangePicker, SubTabs, type RangeState } from "@/components/common"
import { MerchantAvatar } from "@/components/merchant-avatar"
import { SortableHead } from "@/components/sortable-table"
import { BreakdownView } from "@/components/tabs/breakdown"
import { CashflowView } from "@/components/tabs/cashflow"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import { useAppData, useTransactions } from "@/hooks/use-data"
import { usePersistedRange, usePersistedState } from "@/hooks/use-persisted"
import { useNavigate, type Route } from "@/hooks/use-route"
import { dailySpend, monthlySeries, netGroupSum, summarize, type Group } from "@/lib/analytics"
import { budgetStatuses, budgetTotals } from "@/lib/budgets"
import { currentMonth, daysInMonth, monthsBetween, presetRange, todayYmd } from "@/lib/dates"
import { formatCompact, formatMoney, formatPercent, formatShortMonth } from "@/lib/format"
import { sortRows, toggleSort, type SortState } from "@/lib/table-sort"
import { categoryName, isForOthers, sourceName } from "@/lib/taxonomy"

/** Distinct hues that read well in both themes. */
export const PALETTE = ["oklch(0.72 0.15 160)", "oklch(0.7 0.16 250)", "oklch(0.75 0.15 70)", "oklch(0.68 0.19 20)", "oklch(0.7 0.17 300)", "oklch(0.76 0.13 200)", "oklch(0.72 0.16 120)", "oklch(0.7 0.14 340)", "oklch(0.65 0.05 260)"]

const Tip = ({ active, payload, label, labelFormat }: { active?: boolean; payload?: { name?: string; value?: number; color?: string }[]; label?: string | number; labelFormat?: (l: string | number) => string }) =>
  active && payload?.length ? (
    <div className="rounded-lg bg-popover px-3 py-2 text-xs shadow-lg ring-1 ring-foreground/10">
      <div className="mb-1 font-medium">{labelFormat && label !== undefined ? labelFormat(label) : label}</div>
      {payload
        .filter((p) => p.value)
        .map((p) => (
          <div key={p.name} className="flex items-center gap-2">
            <span className="size-2 rounded-full" style={{ background: p.color }} />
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
  limit = 8,
}: {
  groups: Group[]
  label: (key: string) => string
  total: number
  onSelect?: (key: string) => void
  renderLeading?: (key: string) => React.ReactNode
  limit?: number
}) {
  const [all, setAll] = React.useState(false)
  const shown = all ? groups : groups.slice(0, limit)
  if (!groups.length) return <p className="py-6 text-center text-sm text-muted-foreground">No spending in this period.</p>
  return (
    <div className="flex flex-col gap-2.5">
      {shown.map((g, i) => (
        <button key={g.key} className="flex flex-col gap-1 rounded-md text-left hover:opacity-80" onClick={() => onSelect?.(g.key)}>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              {renderLeading ? renderLeading(g.key) : <span className="size-2 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />}
              <span className="truncate">{label(g.key)}</span>
              <span className="shrink-0 text-xs text-muted-foreground">×{g.count}</span>
            </span>
            <span className="shrink-0 tabular-nums">
              {formatMoney(g.amount)} <span className="text-xs text-muted-foreground">{total > 0 && g.amount > 0 ? formatPercent(g.amount / total) : ""}</span>
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full" style={{ width: `${total > 0 ? Math.min(100, Math.max(0, (g.amount / total) * 100)) : 0}%`, background: PALETTE[i % PALETTE.length] }} />
          </div>
        </button>
      ))}
      {groups.length > limit && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setAll(!all)}>
          {all ? "Show less" : `Show all ${groups.length}`}
        </Button>
      )}
    </div>
  )
}

type Scope = "all" | "personal" | "for-others"

function Overview({ range }: { range: RangeState }) {
  const { lookup, budgets } = useAppData()
  const navigate = useNavigate()
  const { transactions, loading } = useTransactions(range.range)
  const [scope, setScope] = usePersistedState<Scope>("dashboard-scope", () => "all")
  const scoped = React.useMemo(
    () =>
      scope === "all"
        ? transactions
        : scope === "personal"
          ? transactions.filter((t) => !isForOthers(t, lookup))
          : transactions.filter((t) => isForOthers(t, lookup)),
    [transactions, scope, lookup]
  )
  const s = summarize(scoped, lookup)
  const months = monthsBetween(range.range.from, range.range.to)
  const single = months.length === 1 ? months[0] : null
  const elapsedDays = single ? (single === currentMonth() ? Number(todayYmd().slice(8)) : daysInMonth(single)) : months.reduce((a, m) => a + (m === currentMonth() ? Number(todayYmd().slice(8)) : daysInMonth(m)), 0)
  const rangeParams = {
    ...(range.preset !== "custom" ? { preset: range.preset } : { from: range.range.from, to: range.range.to }),
    ...(scope !== "all" ? { reimbursement: scope } : {}),
  }
  const toTxns = (params: Record<string, string>) => navigate("transactions", "list", { ...rangeParams, ...params })

  const byCategory = netGroupSum(scoped, (t) => t.categoryId, lookup)
  const byMerchant = netGroupSum(
    scoped.filter((t) => t.merchantId),
    (t) => t.merchantId,
    lookup
  )
  const bySource = netGroupSum(scoped, (t) => t.sourceId, lookup)
  const budget = single && budgets.length ? budgetTotals(budgetStatuses(budgets, transactions, single, lookup)) : null

  const chartData: { x: string | number; amount: number }[] = single
    ? dailySpend(scoped, single, lookup).map((d) => ({ x: d.day, amount: d.amount }))
    : monthlySeries(scoped, range.range, lookup).map((m) => ({ x: m.month, amount: m.total }))
  const chartConfig = { amount: { label: "Spent", color: PALETTE[0] } } satisfies ChartConfig

  if (loading && !transactions.length) return <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>

  const hasForOthers = transactions.some((t) => isForOthers(t, lookup))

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
                scope === val ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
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
          hint={s.income >= 1000 && (s.income - s.netSpent) / s.income >= -2 ? `${formatPercent((s.income - s.netSpent) / s.income)} saved` : undefined}
        />
        <Kpi label="Spent" icon={ReceiptIcon} value={formatMoney(s.netSpent)} hint={s.refunds ? `after ${formatMoney(s.refunds)} refunds` : `${s.spendCount} expenses`} />
        <Kpi label="Avg per day" icon={CalendarIcon} value={formatMoney(elapsedDays ? s.netSpent / elapsedDays : 0)} hint={`${elapsedDays} days`} />
        <Kpi
          label="Invested"
          icon={PiggyBankIcon}
          value={formatMoney(s.invested)}
          hint={
            s.payrollInvested
              ? [
                  `Bank ${formatCompact(s.bankInvested)}`,
                  ...(s.epfInvested > 0 ? [`EPF ${formatCompact(s.epfInvested)}`] : []),
                  ...(s.npsInvested > 0 ? [`NPS ${formatCompact(s.npsInvested)}`] : []),
                  ...(s.epfInvested === 0 && s.npsInvested === 0 ? [`Payroll ${formatCompact(s.payrollInvested)}`] : []),
                ].join(" · ")
              : undefined
          }
        />
        <Kpi label="Transfers" icon={ArrowLeftRightIcon} value={formatMoney(s.transferred)} tone="muted" />
        <Kpi label="Awaiting reimbursement" icon={HandCoinsIcon} value={formatMoney(s.pendingReimbursement)} tone={s.pendingReimbursement ? "negative" : "muted"} hint={s.refunds ? `${formatMoney(s.refunds)} refunds` : undefined} />
      </div>

      {budget && (
        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <WalletIcon className="size-4" /> Budget this month
            </CardTitle>
            <CardDescription>
              {formatMoney(budget.spent)} of {formatMoney(budget.limit)} · {budget.remaining >= 0 ? `${formatMoney(budget.remaining)} left` : `${formatMoney(-budget.remaining)} over`}
            </CardDescription>
            <CardAction>
              <Button variant="ghost" size="sm" onClick={() => navigate("budget", "overview", { month: single! })}>
                Details
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            <ProgressBar ratio={budget.ratio} state={budget.ratio > 1 ? "over" : budget.ratio >= 0.8 ? "warning" : "ok"} />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{single ? "Daily spending" : "Monthly spending"}</CardTitle>
        </CardHeader>
        <CardContent>
          <ChartContainer config={chartConfig} className="aspect-auto h-52 w-full">
            <BarChart data={chartData} margin={{ left: 0, right: 0, top: 4 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="x" tickLine={false} axisLine={false} tickMargin={6} minTickGap={8} tickFormatter={(v) => (single ? String(v) : formatShortMonth(String(v)))} />
              <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => formatCompact(v)} />
              <ChartTooltip cursor={{ fillOpacity: 0.3 }} content={<Tip labelFormat={(l) => (single ? `${l} ${formatShortMonth(single)}` : formatShortMonth(String(l)))} />} />
              <Bar dataKey="amount" name="Spent" fill="var(--color-amount)" radius={[4, 4, 0, 0]} />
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
            <BarList groups={byCategory} total={s.netSpent} label={(k) => categoryName(k, lookup)} onSelect={(k) => toTxns({ category: k })} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Top merchants</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList
              groups={byMerchant}
              total={s.netSpent}
              label={(k) => lookup.merchants.get(k)?.name ?? k}
              renderLeading={(k) => <MerchantAvatar merchantId={k} lookup={lookup} size="xs" />}
              onSelect={(k) => toTxns({ merchant: k })}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>By payment source</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList groups={bySource} total={s.netSpent} label={(k) => sourceName(k, lookup)} onSelect={(k) => toTxns({ source: k })} />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

const REST_KEY = "__rest__"

type TrendsSortKey = "month" | "spent" | "vsAvg" | "invested"

function Trends() {
  const { lookup } = useAppData()
  const [range, setRange] = usePersistedRange("trends-range", () => ({ preset: "last-6", range: presetRange("last-6") }))
  const [sort, setSort] = React.useState<SortState<TrendsSortKey>>({ key: "month", direction: "asc" })
  const handleSort = (key: TrendsSortKey) => setSort((prev) => toggleSort(prev, key, key === "month" ? "asc" : "desc"))
  const { transactions, loading } = useTransactions(range.range)
  const series = monthlySeries(transactions, range.range, lookup)
  const top = netGroupSum(transactions, (t) => t.categoryId, lookup)
  const keys = top.slice(0, 8).map((g) => g.key)
  const restKeys = top.slice(8).map((g) => g.key)
  const hasRest = restKeys.length > 0
  const seriesKeys = hasRest ? [...keys, REST_KEY] : keys
  const data = series.map((r) => {
    const row: Record<string, number | string> = { month: r.month, invested: r.invested }
    for (const k of keys) row[k] = Math.max(0, r.byCategory[k] ?? 0)
    if (hasRest) row[REST_KEY] = Math.max(0, restKeys.reduce((a, k) => a + (r.byCategory[k] ?? 0), 0))
    return row
  })
  const colorOf = new Map<string, string>(keys.map((k, i) => [k, PALETTE[i % PALETTE.length]]))
  if (hasRest) colorOf.set(REST_KEY, PALETTE[8])
  const config: ChartConfig = Object.fromEntries(
    seriesKeys.map((k) => [k, { label: k === REST_KEY ? "Other categories" : categoryName(k, lookup), color: colorOf.get(k) }])
  )
  // Months before you started tracking would drag the average down, so only months with spending count.
  const active = series.filter((r) => r.total > 0)
  const avg = active.length ? active.reduce((a, r) => a + r.total, 0) / active.length : 0
  const sortedSeries = sortRows(series, sort, {
    month: (r) => r.month,
    spent: (r) => r.total,
    vsAvg: (r) => (avg && r.total ? (r.total - avg) / avg : null),
    invested: (r) => r.invested,
  })

  return (
    <div className="flex flex-col gap-4">
      <RangePicker value={range} onChange={setRange} />
      {loading && !transactions.length ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Spending by category, per month</CardTitle>
              <CardDescription>Average {formatMoney(avg)} / month</CardDescription>
            </CardHeader>
            <CardContent>
              <ChartContainer config={config} className="aspect-auto h-72 w-full">
                <BarChart data={data} margin={{ left: 0, right: 0, top: 4 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="month" tickLine={false} axisLine={false} tickFormatter={(v) => formatShortMonth(String(v))} />
                  <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => formatCompact(v)} />
                  <ChartTooltip cursor={{ fillOpacity: 0.3 }} content={<Tip labelFormat={(l) => formatShortMonth(String(l))} />} />
                  {seriesKeys.map((k) => (
                    <Bar key={k} dataKey={k} name={String(config[k].label)} stackId="spend" fill={colorOf.get(k)} />
                  ))}
                </BarChart>
              </ChartContainer>
              <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {seriesKeys.map((k) => (
                  <span key={k} className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ background: colorOf.get(k) }} />
                    {config[k].label}
                  </span>
                ))}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Month by month</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <SortableHead className="py-1.5" label="Month" sortKey="month" sort={sort} onSort={handleSort} />
                    <SortableHead className="py-1.5" label="Spent" sortKey="spent" sort={sort} onSort={handleSort} align="right" />
                    <SortableHead className="py-1.5" label="vs avg" sortKey="vsAvg" sort={sort} onSort={handleSort} align="right" />
                    <SortableHead className="py-1.5" label="Invested" sortKey="invested" sort={sort} onSort={handleSort} align="right" />
                  </tr>
                </thead>
                <tbody>
                  {sortedSeries.map((r) => (
                    <tr key={r.month} className="border-t">
                      <td className="py-2">{formatShortMonth(r.month)}</td>
                      <td className="py-2 text-right">
                        <Money value={r.total} />
                      </td>
                      <td className={`py-2 text-right text-xs ${r.total > avg ? "text-deduction" : "text-positive"}`}>{avg && r.total ? `${r.total >= avg ? "+" : ""}${formatPercent((r.total - avg) / avg)}` : "—"}</td>
                      <td className="py-2 text-right">
                        <Money value={r.invested} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}

export function DashboardTab({ route }: { route: Route }) {
  const navigate = useNavigate()
  const [range, setRange] = usePersistedRange("dashboard-range", defaultRangeState)
  const sub = route.sub === "cashflow" || route.sub === "trends" || route.sub === "breakdown" ? route.sub : "overview"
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
      {sub === "trends" && <Trends />}
      {sub === "breakdown" && <BreakdownView range={range} />}
    </div>
  )
}

