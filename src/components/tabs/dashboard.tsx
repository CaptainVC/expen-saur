import * as React from "react"
import { ArrowLeftRightIcon, CalendarIcon, HandCoinsIcon, PiggyBankIcon, ReceiptIcon, Undo2Icon, WalletIcon } from "lucide-react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"

import { defaultRangeState, EmptyState, Kpi, Money, ProgressBar, RangePicker, SubTabs, type RangeState } from "@/components/common"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import { useAppData, useTransactions } from "@/hooks/use-data"
import { useNavigate, type Route } from "@/hooks/use-route"
import { dailySpend, groupSum, monthlySeries, spendOnly, summarize, type Group } from "@/lib/analytics"
import { budgetStatuses, budgetTotals } from "@/lib/budgets"
import { currentMonth, daysInMonth, monthsBetween, presetRange, todayYmd } from "@/lib/dates"
import { formatCompact, formatMoney, formatPercent, formatShortMonth } from "@/lib/format"
import { categoryName, sourceName, subcategoryName } from "@/lib/taxonomy"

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
function BarList({ groups, label, total, onSelect, limit = 8 }: { groups: Group[]; label: (key: string) => string; total: number; onSelect?: (key: string) => void; limit?: number }) {
  const [all, setAll] = React.useState(false)
  const shown = all ? groups : groups.slice(0, limit)
  if (!groups.length) return <p className="py-6 text-center text-sm text-muted-foreground">No spending in this period.</p>
  return (
    <div className="flex flex-col gap-2.5">
      {shown.map((g, i) => (
        <button key={g.key} className="flex flex-col gap-1 rounded-md text-left hover:opacity-80" onClick={() => onSelect?.(g.key)}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <span className="size-2 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
              <span className="truncate">{label(g.key)}</span>
              <span className="shrink-0 text-xs text-muted-foreground">×{g.count}</span>
            </span>
            <span className="shrink-0 tabular-nums">
              {formatMoney(g.amount)} <span className="text-xs text-muted-foreground">{total ? formatPercent(g.amount / total) : ""}</span>
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full" style={{ width: `${total ? (g.amount / total) * 100 : 0}%`, background: PALETTE[i % PALETTE.length] }} />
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

function Overview({ range }: { range: RangeState }) {
  const { lookup, budgets } = useAppData()
  const navigate = useNavigate()
  const { transactions, loading } = useTransactions(range.range)
  const s = summarize(transactions, lookup)
  const spend = spendOnly(transactions, lookup)
  const months = monthsBetween(range.range.from, range.range.to)
  const single = months.length === 1 ? months[0] : null
  const elapsedDays = single ? (single === currentMonth() ? Number(todayYmd().slice(8)) : daysInMonth(single)) : months.reduce((a, m) => a + (m === currentMonth() ? Number(todayYmd().slice(8)) : daysInMonth(m)), 0)
  const rangeParams = { from: range.range.from, to: range.range.to }
  const toTxns = (params: Record<string, string>) => navigate("transactions", "list", { ...rangeParams, ...params })

  const byCategory = groupSum(spend, (t) => t.categoryId)
  const byMerchant = groupSum(
    spend.filter((t) => t.merchantId),
    (t) => t.merchantId
  )
  const bySource = groupSum(spend, (t) => t.sourceId)
  const budget = single && budgets.length ? budgetTotals(budgetStatuses(budgets, transactions, single, lookup)) : null

  const chartData: { x: string | number; amount: number }[] = single
    ? dailySpend(transactions, single, lookup).map((d) => ({ x: d.day, amount: d.amount }))
    : monthlySeries(transactions, range.range, lookup).map((m) => ({ x: m.month, amount: m.total }))
  const chartConfig = { amount: { label: "Spent", color: PALETTE[0] } } satisfies ChartConfig

  if (loading && !transactions.length) return <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Spent" icon={ReceiptIcon} value={formatMoney(s.netSpent)} hint={s.refunds ? `after ${formatMoney(s.refunds)} refunds` : `${s.spendCount} expenses`} />
        <Kpi label="Avg per day" icon={CalendarIcon} value={formatMoney(elapsedDays ? s.netSpent / elapsedDays : 0)} hint={`${elapsedDays} days`} />
        <Kpi label="Invested" icon={PiggyBankIcon} value={formatMoney(s.invested)} />
        <Kpi label="Transfers" icon={ArrowLeftRightIcon} value={formatMoney(s.transferred)} tone="muted" />
        <Kpi label="Refunds" icon={Undo2Icon} value={formatMoney(s.refunds)} tone={s.refunds ? "positive" : "muted"} />
        <Kpi label="Awaiting reimbursement" icon={HandCoinsIcon} value={formatMoney(s.pendingReimbursement)} tone={s.pendingReimbursement ? "negative" : "muted"} />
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
            <BarList groups={byCategory} total={s.spent} label={(k) => categoryName(k, lookup)} onSelect={(k) => toTxns({ category: k })} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Top merchants</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList groups={byMerchant} total={s.spent} label={(k) => lookup.merchants.get(k)?.name ?? k} onSelect={(k) => toTxns({ merchant: k })} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>By payment source</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList groups={bySource} total={s.spent} label={(k) => sourceName(k, lookup)} onSelect={(k) => toTxns({ source: k })} />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function Trends() {
  const { lookup } = useAppData()
  const [range, setRange] = React.useState<RangeState>(() => ({ preset: "last-6", range: presetRange("last-6") }))
  const { transactions, loading } = useTransactions(range.range)
  const series = monthlySeries(transactions, range.range, lookup)
  const top = groupSum(spendOnly(transactions, lookup), (t) => t.categoryId)
  const keys = top.slice(0, 8).map((g) => g.key)
  const data = series.map((r) => {
    const row: Record<string, number | string> = { month: r.month, invested: r.invested }
    let other = r.total
    for (const k of keys) {
      row[k] = r.byCategory[k] ?? 0
      other -= r.byCategory[k] ?? 0
    }
    row.other = other
    return row
  })
  const config: ChartConfig = Object.fromEntries([...keys.map((k, i) => [k, { label: categoryName(k, lookup), color: PALETTE[i % PALETTE.length] }]), ["other", { label: "Other", color: PALETTE[8] }]])
  // Months before you started tracking would drag the average down, so only months with spending count.
  const active = series.filter((r) => r.total > 0)
  const avg = active.length ? active.reduce((a, r) => a + r.total, 0) / active.length : 0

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
                  {[...keys, "other"].map((k) => (
                    <Bar key={k} dataKey={k} name={String(config[k].label)} stackId="spend" fill={`var(--color-${k})`} />
                  ))}
                </BarChart>
              </ChartContainer>
              <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {[...keys, "other"].map((k) => (
                  <span key={k} className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ background: `var(--color-${k})` }} />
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
                    <th className="py-1.5 font-medium">Month</th>
                    <th className="py-1.5 text-right font-medium">Spent</th>
                    <th className="py-1.5 text-right font-medium">vs avg</th>
                    <th className="py-1.5 text-right font-medium">Invested</th>
                  </tr>
                </thead>
                <tbody>
                  {[...series].reverse().map((r) => (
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

function Breakdown({ range }: { range: RangeState }) {
  const { lookup, config } = useAppData()
  const navigate = useNavigate()
  const { transactions } = useTransactions(range.range)
  const rangeParams = { from: range.range.from, to: range.range.to }

  const tree = config.types
    .map((type) => {
      const txns = transactions.filter((t) => t.typeId === type.id)
      const cats = groupSum(txns, (t) => t.categoryId).map((c) => ({
        ...c,
        subs: groupSum(
          txns.filter((t) => t.categoryId === c.key),
          (t) => t.subcategoryId
        ),
      }))
      return { type, total: txns.reduce((a, t) => a + t.amount, 0), count: txns.length, cats }
    })
    .filter((x) => x.count > 0)

  if (!tree.length) return <EmptyState title="No transactions in this period" />

  return (
    <div className="flex flex-col gap-4">
      {tree.map(({ type, total, count, cats }) => (
        <Card key={type.id} size="sm">
          <CardHeader>
            <CardTitle className="flex items-baseline justify-between gap-2">
              <span>{type.name}</span>
              <Money value={total} />
            </CardTitle>
            <CardDescription>
              {count} transactions · {type.kind}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col divide-y">
            {cats.map((c) => (
              <div key={c.key} className="py-2">
                <button className="flex w-full items-baseline justify-between gap-2 text-left font-medium hover:underline" onClick={() => navigate("transactions", "list", { ...rangeParams, category: c.key })}>
                  <span className="truncate">
                    {categoryName(c.key, lookup)} <span className="text-xs font-normal text-muted-foreground">×{c.count}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {formatMoney(c.amount)} <span className="text-xs font-normal text-muted-foreground">{formatPercent(c.amount / total)}</span>
                  </span>
                </button>
                {c.subs.length > 1 || c.subs[0]?.key ? (
                  <div className="mt-1 flex flex-col gap-0.5 pl-3">
                    {c.subs.map((sc) => (
                      <button key={sc.key} className="flex items-baseline justify-between gap-2 text-left text-sm text-muted-foreground hover:text-foreground" onClick={() => sc.key && navigate("transactions", "list", { ...rangeParams, category: c.key, subcategory: sc.key })}>
                        <span className="truncate">
                          {sc.key ? subcategoryName(sc.key, lookup) : "No subcategory"} ×{sc.count}
                        </span>
                        <span className="shrink-0 tabular-nums">{formatMoney(sc.amount)}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

export function DashboardTab({ route }: { route: Route }) {
  const navigate = useNavigate()
  const [range, setRange] = React.useState<RangeState>(defaultRangeState)
  const sub = route.sub === "trends" || route.sub === "breakdown" ? route.sub : "overview"
  return (
    <div className="flex flex-col gap-4">
      <SubTabs
        tabs={[
          { value: "overview", label: "Overview" },
          { value: "trends", label: "Trends" },
          { value: "breakdown", label: "Breakdown" },
        ]}
        value={sub}
        onChange={(v) => navigate("dashboard", v)}
      />
      {sub !== "trends" && <RangePicker value={range} onChange={setRange} />}
      {sub === "overview" && <Overview range={range} />}
      {sub === "trends" && <Trends />}
      {sub === "breakdown" && <Breakdown range={range} />}
    </div>
  )
}

