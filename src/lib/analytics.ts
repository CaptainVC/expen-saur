import { daysInMonth, monthOf, monthsBetween, type MonthRange } from "./dates"
import { isRefund, isSpend, kindOf, type Lookup } from "./taxonomy"
import type { Transaction } from "./types"

export type Summary = {
  /** Gross expense-kind spending. */
  spent: number
  refunds: number
  /** Spending minus refunds. */
  netSpent: number
  invested: number
  transferred: number
  income: number
  pendingReimbursement: number
  count: number
  spendCount: number
}

export function summarize(txns: Transaction[], lookup: Lookup): Summary {
  const s: Summary = { spent: 0, refunds: 0, netSpent: 0, invested: 0, transferred: 0, income: 0, pendingReimbursement: 0, count: txns.length, spendCount: 0 }
  for (const t of txns) {
    if (isRefund(t, lookup)) {
      s.refunds += t.amount
      continue
    }
    switch (kindOf(t, lookup)) {
      case "expense":
        s.spent += t.amount
        s.spendCount++
        if (lookup.categories.get(t.categoryId)?.reimbursable && !t.reimbursed) s.pendingReimbursement += t.amount
        break
      case "investment":
        s.invested += t.amount
        break
      case "transfer":
        s.transferred += t.amount
        break
      case "income":
        s.income += t.amount
        break
    }
  }
  s.netSpent = s.spent - s.refunds
  return s
}

export type Group = { key: string; amount: number; count: number }

export function groupSum(txns: Transaction[], keyOf: (t: Transaction) => string | undefined): Group[] {
  const map = new Map<string, Group>()
  for (const t of txns) {
    const key = keyOf(t) ?? ""
    const g = map.get(key) ?? { key, amount: 0, count: 0 }
    g.amount += t.amount
    g.count++
    map.set(key, g)
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount)
}

export const spendOnly = (txns: Transaction[], lookup: Lookup) => txns.filter((t) => isSpend(t, lookup))

export const inRange = (txns: Transaction[], range: MonthRange) =>
  txns.filter((t) => {
    const m = monthOf(t.date)
    return m >= range.from && m <= range.to
  })

/** Per-day spending for one month (index 0 = day 1). */
export function dailySpend(txns: Transaction[], month: string, lookup: Lookup): { day: number; amount: number }[] {
  const days = Array.from({ length: daysInMonth(month) }, (_, i) => ({ day: i + 1, amount: 0 }))
  for (const t of spendOnly(txns, lookup)) {
    if (monthOf(t.date) !== month) continue
    days[Number(t.date.slice(8, 10)) - 1].amount += t.amount
  }
  return days
}

export type MonthRow = { month: string; total: number; invested: number; byCategory: Record<string, number> }

/** Month-by-month spend split by category, plus investments, for trend charts. */
export function monthlySeries(txns: Transaction[], range: MonthRange, lookup: Lookup): MonthRow[] {
  const rows = new Map(monthsBetween(range.from, range.to).map((m) => [m, { month: m, total: 0, invested: 0, byCategory: {} as Record<string, number> }]))
  for (const t of txns) {
    const row = rows.get(monthOf(t.date))
    if (!row) continue
    if (isSpend(t, lookup)) {
      row.total += t.amount
      row.byCategory[t.categoryId] = (row.byCategory[t.categoryId] ?? 0) + t.amount
    } else if (kindOf(t, lookup) === "investment") row.invested += t.amount
  }
  return [...rows.values()]
}

export type TransactionFilter = {
  search?: string
  typeId?: string
  categoryId?: string
  subcategoryId?: string
  sourceId?: string
  merchantId?: string
  tag?: string
}

export function filterTransactions(txns: Transaction[], f: TransactionFilter, lookup: Lookup): Transaction[] {
  const q = f.search?.trim().toLowerCase()
  return txns.filter((t) => {
    if (f.typeId && t.typeId !== f.typeId) return false
    if (f.categoryId && t.categoryId !== f.categoryId) return false
    if (f.subcategoryId && t.subcategoryId !== f.subcategoryId) return false
    if (f.sourceId && t.sourceId !== f.sourceId && t.toSourceId !== f.sourceId) return false
    if (f.merchantId && t.merchantId !== f.merchantId) return false
    if (f.tag && !t.tags?.includes(f.tag)) return false
    if (q) {
      const hay = [
        t.description,
        t.notes,
        t.merchantId && lookup.merchants.get(t.merchantId)?.name,
        lookup.categories.get(t.categoryId)?.name,
        t.subcategoryId && lookup.subcategories.get(t.subcategoryId)?.name,
        String(t.amount),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
}

export const sortByDateDesc = (txns: Transaction[]) =>
  [...txns].sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date)))
