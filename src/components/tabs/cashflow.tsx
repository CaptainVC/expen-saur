import * as React from "react"
import { cn } from "cn"
import {
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  CreditCardIcon,
  LandmarkIcon,
  PiggyBankIcon,
  ReceiptIcon,
  ScaleIcon,
  WalletIcon,
} from "lucide-react"
import { Bar, BarChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from "recharts"

import { Kpi, type RangeState } from "@/components/common"
import { SortableHead } from "@/components/sortable-table"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import { useAllMonths, useAppData, useTransactions } from "@/hooks/use-data"
import { useNavigate } from "@/hooks/use-route"
import { accountBalances, groupSum, monthlySeries, summarize, type AccountBalance } from "@/lib/analytics"
import { currentMonth } from "@/lib/dates"
import { formatCompact, formatDay, formatMoney, formatPercent, formatShortMonth } from "@/lib/format"
import { sortRows, toggleSort, type SortState } from "@/lib/table-sort"
import { categoryName, kindOf, subcategoryName } from "@/lib/taxonomy"

const CASHFLOW_COLORS = {
  income: "oklch(0.72 0.15 155)",
  spent: "oklch(0.68 0.18 25)",
  invested: "oklch(0.70 0.16 250)",
  saved: "oklch(0.76 0.14 175)",
  epf: "oklch(0.72 0.16 300)",
  nps: "oklch(0.70 0.16 210)",
}

const KIND_LABELS: Record<string, string> = {
  bank: "Bank",
  wallet: "Wallet",
  cash: "Cash",
  credit_card: "Credit Card",
  app_wallet: "App Wallet",
}

const CashflowTip = ({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: { name?: string; value?: number; color?: string; payload?: { income: number; spent: number; bankInvested: number; epfInvested: number; npsInvested: number; netCashflow: number } }[]
  label?: string
}) => {
  if (!active || !payload?.length) return null
  const row = payload[0]?.payload
  if (!row) return null
  return (
    <div className="min-w-48 rounded-lg bg-popover px-3 py-2 text-xs shadow-lg ring-1 ring-foreground/10">
      <div className="mb-1.5 font-medium">{formatShortMonth(String(label ?? ""))}</div>
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="size-2 rounded-full" style={{ background: CASHFLOW_COLORS.income }} /> Inflow
          </span>
          <span className="font-medium tabular-nums">{formatMoney(row.income)}</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="size-2 rounded-full" style={{ background: CASHFLOW_COLORS.spent }} /> Net spent
          </span>
          <span className="tabular-nums">{formatMoney(row.spent)}</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="size-2 rounded-full" style={{ background: CASHFLOW_COLORS.invested }} /> Invested (bank)
          </span>
          <span className="tabular-nums">{formatMoney(row.bankInvested)}</span>
        </div>
        {row.epfInvested > 0 && (
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="size-2 rounded-full" style={{ background: CASHFLOW_COLORS.epf }} /> EPF (payroll)
            </span>
            <span className="tabular-nums">{formatMoney(row.epfInvested)}</span>
          </div>
        )}
        {row.npsInvested > 0 && (
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="size-2 rounded-full" style={{ background: CASHFLOW_COLORS.nps }} /> NPS (payroll)
            </span>
            <span className="tabular-nums">{formatMoney(row.npsInvested)}</span>
          </div>
        )}
        <div className="mt-1 flex items-center justify-between gap-3 border-t pt-1 font-medium">
          <span className="text-muted-foreground">Net cashflow</span>
          <span className={cn("tabular-nums", row.netCashflow >= 0 ? "text-positive" : "text-destructive")}>
            {row.netCashflow >= 0 ? "+" : "−"}
            {formatMoney(Math.abs(row.netCashflow))}
          </span>
        </div>
      </div>
    </div>
  )
}

function AccountCard({ acc, onSelect }: { acc: AccountBalance; onSelect: () => void }) {
  const isCard = acc.source.kind === "credit_card"
  const delta = acc.balance - acc.opening
  const owed = isCard && acc.balance < 0
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex flex-col gap-1.5 rounded-xl border bg-card p-3.5 text-left transition-colors hover:bg-muted/40"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium">{acc.source.name}</span>
        <Badge variant="outline" className="shrink-0 text-[10px]">
          {KIND_LABELS[acc.source.kind] ?? acc.source.kind}
        </Badge>
      </div>
      <div className={cn("text-xl font-semibold tracking-tight tabular-nums", owed && "text-destructive")}>
        {owed ? `${formatMoney(-acc.balance)} due` : formatMoney(acc.balance)}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-2 text-[11px] text-muted-foreground">
        <span>
          {acc.openingDate ? `From ${formatDay(acc.openingDate).replace(/^\w+, /, "")}: ` : "Opening: "}
          <span className="tabular-nums">{formatMoney(acc.opening)}</span>
        </span>
        <span className={cn("tabular-nums", delta > 0 ? "text-positive" : delta < 0 ? "text-muted-foreground" : "")}>
          {delta >= 0 ? "+" : "−"}
          {formatMoney(Math.abs(delta))}
        </span>
      </div>
    </button>
  )
}

function BreakdownBarCard({
  title,
  description,
  rows,
  total,
  color,
  onSelect,
}: {
  title: string
  description: string
  rows: { key: string; label: string; amount: number; count: number }[]
  total: number
  color: string
  onSelect: (key: string) => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length ? (
          <div className="flex flex-col gap-2.5">
            {rows.map((r) => (
              <button key={r.key} type="button" onClick={() => onSelect(r.key)} className="flex flex-col gap-1 rounded-md text-left hover:opacity-80">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate font-medium">
                    {r.label} <span className="text-xs font-normal text-muted-foreground">×{r.count}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {formatMoney(r.amount)} <span className="text-xs text-muted-foreground">{total > 0 ? formatPercent(r.amount / total) : ""}</span>
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full" style={{ width: `${total > 0 ? Math.min(100, (r.amount / total) * 100) : 0}%`, background: color }} />
                </div>
              </button>
            ))}
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">No entries in this period.</p>
        )}
      </CardContent>
    </Card>
  )
}

type CashflowSortKey = "month" | "income" | "spent" | "invested" | "epf" | "nps" | "netCashflow" | "savingsRate"

export function CashflowView({ range }: { range: RangeState }) {
  const { config, lookup } = useAppData()
  const navigate = useNavigate()
  const allMonths = useAllMonths()
  const allRange = React.useMemo(
    () => (allMonths.length ? { from: allMonths[0], to: allMonths[allMonths.length - 1] } : { from: currentMonth(), to: currentMonth() }),
    [allMonths]
  )
  const { transactions: allTxns, loading: allLoading } = useTransactions(allRange)
  const { transactions: rangeTxns, loading: rangeLoading } = useTransactions(range.range)
  const [chartMode, setChartMode] = React.useState<"compare" | "allocation">("compare")
  const [sort, setSort] = React.useState<SortState<CashflowSortKey>>({ key: "month", direction: "asc" })
  const handleSort = (key: CashflowSortKey) => setSort((prev) => toggleSort(prev, key, key === "month" ? "asc" : "desc"))

  const balances = React.useMemo(() => accountBalances(config.sources, allTxns, lookup), [config.sources, allTxns, lookup])
  const liquidAccounts = React.useMemo(
    () => balances.accounts.filter((a) => a.source.kind === "bank" || a.source.kind === "wallet" || a.source.kind === "cash"),
    [balances.accounts]
  )
  const appWalletAccounts = React.useMemo(() => balances.accounts.filter((a) => a.source.kind === "app_wallet"), [balances.accounts])
  const cardAccounts = React.useMemo(() => balances.accounts.filter((a) => a.source.kind === "credit_card"), [balances.accounts])

  const s = React.useMemo(() => summarize(rangeTxns, lookup), [rangeTxns, lookup])
  const series = React.useMemo(() => monthlySeries(rangeTxns, range.range, lookup), [rangeTxns, range.range, lookup])
  const hasEpf = s.epfInvested > 0
  const hasNps = s.npsInvested > 0
  const hasPayroll = s.payrollInvested > 0

  const cashflowRows = React.useMemo(
    () =>
      series.map((r) => {
        const rawSr = r.income >= 1000 ? (r.income - r.total) / r.income : null
        const rowSavingsRate = rawSr !== null && rawSr >= -2 ? rawSr : null
        return { ...r, savingsRate: rowSavingsRate }
      }),
    [series]
  )

  const sortedCashflowRows = React.useMemo(
    () =>
      sortRows(cashflowRows, sort, {
        month: (r) => r.month,
        income: (r) => r.income,
        spent: (r) => r.total,
        invested: (r) => r.bankInvested,
        epf: (r) => r.epfInvested,
        nps: (r) => r.npsInvested,
        netCashflow: (r) => r.netCashflow,
        savingsRate: (r) => r.savingsRate,
      }),
    [cashflowRows, sort]
  )

  const chartData = React.useMemo(
    () =>
      series.map((r) => ({
        month: r.month,
        income: Math.round(r.income),
        spent: Math.round(Math.max(0, r.total)),
        bankInvested: Math.round(r.bankInvested),
        epfInvested: Math.round(r.epfInvested),
        npsInvested: Math.round(r.npsInvested),
        unspent: Math.round(Math.max(0, r.income - r.total - r.bankInvested)),
        netCashflow: Math.round(r.netCashflow),
      })),
    [series]
  )

  const chartConfig: ChartConfig = {
    income: { label: "Inflow", color: CASHFLOW_COLORS.income },
    spent: { label: "Net spent", color: CASHFLOW_COLORS.spent },
    bankInvested: { label: "Invested (bank)", color: CASHFLOW_COLORS.invested },
    unspent: { label: "Unspent cash", color: CASHFLOW_COLORS.saved },
  }

  const incomeRows = React.useMemo(
    () =>
      groupSum(
        rangeTxns.filter((t) => kindOf(t, lookup) === "income"),
        (t) => t.categoryId
      ).map((g) => ({ key: g.key, label: categoryName(g.key, lookup), amount: g.amount, count: g.count })),
    [rangeTxns, lookup]
  )

  const investRows = React.useMemo(
    () =>
      groupSum(
        rangeTxns.filter((t) => kindOf(t, lookup) === "investment"),
        (t) => (t.subcategoryId ? `${t.categoryId}:${t.subcategoryId}` : t.categoryId)
      ).map((g) => {
        const [catId, subId] = g.key.split(":")
        const label = subId ? `${categoryName(catId, lookup)} › ${subcategoryName(subId, lookup)}` : categoryName(catId, lookup)
        return { key: g.key, label, amount: g.amount, count: g.count }
      }),
    [rangeTxns, lookup]
  )

  const rangeParams = range.preset !== "custom" ? { preset: range.preset } : { from: range.range.from, to: range.range.to }
  const toTxns = (params: Record<string, string | undefined>) => navigate("transactions", "list", { ...rangeParams, ...params })

  const savingsRate = s.income > 0 ? (s.income - s.netSpent) / s.income : null
  const investRate = s.income > 0 ? s.bankInvested / s.income : null

  if ((rangeLoading && !rangeTxns.length) || (allLoading && !allTxns.length)) {
    return <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Live Account Balances across all loaded months */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <LandmarkIcon className="size-4" /> Account balances
          </CardTitle>
          <CardDescription>Running balances from opening balance through all recorded inflows, outflows, and transfers.</CardDescription>
          <CardAction>
            <Button variant="ghost" size="xs" onClick={() => navigate("configuration", "sources")}>
              Edit opening balances <ArrowUpRightIcon className="size-3.5" />
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Net liquid cash" icon={ScaleIcon} value={formatMoney(balances.netLiquidCash)} hint="Banks + wallets − CC dues" tone={balances.netLiquidCash >= 0 ? "positive" : "negative"} />
            <Kpi label="Banks, wallets & cash" icon={LandmarkIcon} value={formatMoney(balances.banksAndWallets)} />
            <Kpi label="App wallets" icon={WalletIcon} value={formatMoney(balances.appWallets)} hint="Prepaid & investment wallets" />
            <Kpi
              label="Credit card dues"
              icon={CreditCardIcon}
              value={formatMoney(balances.creditCardDues)}
              tone={balances.creditCardDues > 0 ? "negative" : "muted"}
              hint="Current unpaid balance"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[...liquidAccounts, ...appWalletAccounts, ...cardAccounts].map((acc) => (
              <AccountCard key={acc.source.id} acc={acc} onSelect={() => navigate("transactions", "list", { source: acc.source.id, preset: "this-fy" })} />
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Period Cashflow KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Inflow (Income)" icon={ArrowDownLeftIcon} value={formatMoney(s.income)} tone={s.income > 0 ? "positive" : "muted"} hint={`${incomeRows.reduce((a, r) => a + r.count, 0)} credits`} />
        <Kpi
          label="Net spent"
          icon={ReceiptIcon}
          value={formatMoney(s.netSpent)}
          hint={s.income > 0 ? `${formatPercent(s.netSpent / s.income)} of inflow` : `${s.spendCount} expenses`}
        />
        <Kpi
          label="Invested"
          icon={PiggyBankIcon}
          value={formatMoney(s.invested)}
          hint={
            hasPayroll
              ? [
                  `Bank ${formatCompact(s.bankInvested)}`,
                  ...(hasEpf ? [`EPF ${formatCompact(s.epfInvested)}`] : []),
                  ...(hasNps ? [`NPS ${formatCompact(s.npsInvested)}`] : []),
                  ...(!hasEpf && !hasNps ? [`Payroll ${formatCompact(s.payrollInvested)}`] : []),
                ].join(" · ")
              : investRate !== null
                ? `${formatPercent(investRate)} of inflow`
                : undefined
          }
        />
        <Kpi
          label="Net cashflow"
          icon={ScaleIcon}
          value={`${s.netCashflow >= 0 ? "+" : "−"}${formatMoney(Math.abs(s.netCashflow))}`}
          tone={s.netCashflow >= 0 ? "positive" : "negative"}
          hint={
            savingsRate !== null
              ? hasPayroll
                ? `${formatPercent(savingsRate)} saved · excl. payroll EPF/NPS`
                : `${formatPercent(savingsRate)} saved before investments`
              : hasPayroll
                ? "Inflow − spent − bank invested (excl. EPF/NPS)"
                : "Inflow − spent − bank invested"
          }
        />
      </div>

      {/* Monthly Cashflow Chart */}
      <Card>
        <CardHeader>
          <CardTitle>{chartMode === "compare" ? "Monthly inflow vs outflow" : "Where each month’s inflow goes"}</CardTitle>
          <CardDescription>
            {chartMode === "compare"
              ? "Bank inflows compared against net expenses and bank-funded investments (MF SIP, LIC, US stocks)."
              : "Stacked view of net spending, bank-funded investments, and unspent cash left in accounts."}
          </CardDescription>
          <CardAction>
            <div className="flex gap-1">
              <Button size="xs" variant={chartMode === "compare" ? "default" : "outline"} onClick={() => setChartMode("compare")}>
                Inflow vs Outflow
              </Button>
              <Button size="xs" variant={chartMode === "allocation" ? "default" : "outline"} onClick={() => setChartMode("allocation")}>
                Allocation
              </Button>
            </div>
          </CardAction>
        </CardHeader>
        <CardContent>
          <ChartContainer config={chartConfig} className="aspect-auto h-72 w-full">
            <BarChart data={chartData} margin={{ left: 0, right: 0, top: 6 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="month" tickLine={false} axisLine={false} tickFormatter={(v) => formatShortMonth(String(v))} />
              <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={(v: number) => formatCompact(v)} />
              <ReferenceLine y={0} stroke="var(--border)" />
              <ChartTooltip cursor={{ fillOpacity: 0.25 }} content={<CashflowTip />} />
              {chartMode === "compare" ? (
                <>
                  <Bar dataKey="income" name="Inflow" fill={CASHFLOW_COLORS.income} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="spent" name="Net spent" stackId="out" fill={CASHFLOW_COLORS.spent} />
                  <Bar dataKey="bankInvested" name="Invested (bank)" stackId="out" fill={CASHFLOW_COLORS.invested} radius={[4, 4, 0, 0]} />
                </>
              ) : (
                <>
                  <Bar dataKey="spent" name="Net spent" stackId="alloc" fill={CASHFLOW_COLORS.spent} />
                  <Bar dataKey="bankInvested" name="Invested (bank)" stackId="alloc" fill={CASHFLOW_COLORS.invested} />
                  <Bar dataKey="unspent" name="Unspent cash" stackId="alloc" fill={CASHFLOW_COLORS.saved} radius={[4, 4, 0, 0]} />
                </>
              )}
            </BarChart>
          </ChartContainer>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {chartMode === "compare" && (
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full" style={{ background: CASHFLOW_COLORS.income }} /> Inflow
              </span>
            )}
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-full" style={{ background: CASHFLOW_COLORS.spent }} /> Net spent
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-full" style={{ background: CASHFLOW_COLORS.invested }} /> Invested (bank)
            </span>
            {chartMode === "allocation" && (
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full" style={{ background: CASHFLOW_COLORS.saved }} /> Unspent cash
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Monthly Cashflow Table (calcu-saur style) */}
      <Card>
        <CardHeader>
          <CardTitle>Monthly cashflow</CardTitle>
          <CardDescription>
            Click any month to inspect its transactions{hasPayroll ? " · Net cashflow excludes payroll-deducted EPF & NPS" : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <SortableHead label="Month" sortKey="month" sort={sort} onSort={handleSort} />
                <SortableHead label="Inflow" sortKey="income" sort={sort} onSort={handleSort} align="right" />
                <SortableHead label="Spent" sortKey="spent" sort={sort} onSort={handleSort} align="right" />
                <SortableHead label="Invested" sortKey="invested" sort={sort} onSort={handleSort} align="right" />
                {hasEpf && <SortableHead label="EPF" sortKey="epf" sort={sort} onSort={handleSort} align="right" />}
                {hasNps && <SortableHead label="NPS" sortKey="nps" sort={sort} onSort={handleSort} align="right" />}
                <SortableHead label="Net cashflow" sortKey="netCashflow" sort={sort} onSort={handleSort} align="right" />
                <SortableHead label="Savings %" sortKey="savingsRate" sort={sort} onSort={handleSort} align="right" />
              </tr>
            </thead>
            <tbody>
              {sortedCashflowRows.map((r) => (
                <tr
                  key={r.month}
                  onClick={() => navigate("transactions", "list", { from: r.month, to: r.month })}
                  className="cursor-pointer border-t hover:bg-muted/40"
                >
                  <td className="py-2 font-medium">{formatShortMonth(r.month)}</td>
                  <td className="py-2 text-right text-positive tabular-nums">{r.income ? formatMoney(r.income) : "—"}</td>
                  <td className="py-2 text-right tabular-nums">{formatMoney(r.total)}</td>
                  <td className="py-2 text-right text-bonus tabular-nums">{r.bankInvested ? formatMoney(r.bankInvested) : "—"}</td>
                  {hasEpf && <td className="py-2 text-right text-muted-foreground tabular-nums">{r.epfInvested ? formatMoney(r.epfInvested) : "—"}</td>}
                  {hasNps && <td className="py-2 text-right text-muted-foreground tabular-nums">{r.npsInvested ? formatMoney(r.npsInvested) : "—"}</td>}
                  <td className={cn("py-2 text-right font-medium tabular-nums", r.netCashflow >= 0 ? "text-positive" : "text-destructive")}>
                    {r.netCashflow >= 0 ? "+" : "−"}
                    {formatMoney(Math.abs(r.netCashflow))}
                  </td>
                  <td className="py-2 text-right text-xs text-muted-foreground tabular-nums">{r.savingsRate !== null ? formatPercent(r.savingsRate) : "—"}</td>
                </tr>
              ))}
              <tr className="border-t-2 font-semibold">
                <td className="py-2.5">Total</td>
                <td className="py-2.5 text-right text-positive tabular-nums">{formatMoney(s.income)}</td>
                <td className="py-2.5 text-right tabular-nums">{formatMoney(s.netSpent)}</td>
                <td className="py-2.5 text-right text-bonus tabular-nums">{formatMoney(s.bankInvested)}</td>
                {hasEpf && <td className="py-2.5 text-right text-muted-foreground tabular-nums">{formatMoney(s.epfInvested)}</td>}
                {hasNps && <td className="py-2.5 text-right text-muted-foreground tabular-nums">{formatMoney(s.npsInvested)}</td>}
                <td className={cn("py-2.5 text-right tabular-nums", s.netCashflow >= 0 ? "text-positive" : "text-destructive")}>
                  {s.netCashflow >= 0 ? "+" : "−"}
                  {formatMoney(Math.abs(s.netCashflow))}
                </td>
                <td className="py-2.5 text-right text-xs text-muted-foreground tabular-nums">{savingsRate !== null ? formatPercent(savingsRate) : "—"}</td>
              </tr>
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Income & Investment Breakdown */}
      <div className="grid gap-4 lg:grid-cols-2">
        <BreakdownBarCard
          title="Inflow breakdown"
          description="Income sources during this period"
          rows={incomeRows}
          total={s.income}
          color={CASHFLOW_COLORS.income}
          onSelect={(catId) => toTxns({ type: "income", category: catId })}
        />
        <BreakdownBarCard
          title="Investment outflow breakdown"
          description="Pure contributions by instrument (no market gains)"
          rows={investRows}
          total={s.invested}
          color={CASHFLOW_COLORS.invested}
          onSelect={(key) => {
            const [catId, subId] = key.split(":")
            toTxns({ type: "investment", category: catId, subcategory: subId })
          }}
        />
      </div>

      {/* Quick net cashflow summary note */}
      <p className="text-center text-xs text-muted-foreground">
        Pure cashflow view — tracks actual inflows, spending, transfers, and investment contributions only (no portfolio returns or market valuations).
      </p>
    </div>
  )
}
