import { daysInMonth, monthOf, monthsBetween, type MonthRange } from "./dates"
import { isCategorizedRefund, isForOthers, isNonReimbursable, isRefund, isReimbursable, isSpend, kindOf, reimbursementKindOf, type Lookup } from "./taxonomy"
import type { Transaction } from "./types"

export type Summary = {
  /** Gross expense-kind spending. */
  spent: number
  /** Expense-kind spending excluding reimbursable / non-reimbursable (for others). */
  personalSpent: number
  reimbursableSpent: number
  nonReimbursableSpent: number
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
  const s: Summary = {
    spent: 0,
    personalSpent: 0,
    reimbursableSpent: 0,
    nonReimbursableSpent: 0,
    refunds: 0,
    netSpent: 0,
    invested: 0,
    transferred: 0,
    income: 0,
    pendingReimbursement: 0,
    count: txns.length,
    spendCount: 0,
  }
  for (const t of txns) {
    if (isRefund(t, lookup)) {
      s.refunds += t.amount
      if (isCategorizedRefund(t, lookup)) {
        const rk = reimbursementKindOf(t, lookup)
        if (rk === "reimbursable") s.reimbursableSpent -= t.amount
        else if (rk === "non-reimbursable") s.nonReimbursableSpent -= t.amount
        else s.personalSpent -= t.amount
      }
      continue
    }
    switch (kindOf(t, lookup)) {
      case "expense": {
        s.spent += t.amount
        s.spendCount++
        const rk = reimbursementKindOf(t, lookup)
        if (rk === "reimbursable") {
          s.reimbursableSpent += t.amount
          if (!t.reimbursed) s.pendingReimbursement += t.amount
        } else if (rk === "non-reimbursable") {
          s.nonReimbursableSpent += t.amount
        } else {
          s.personalSpent += t.amount
        }
        break
      }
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

/** Net spend grouped by key: adds expenses and subtracts categorized refunds in the same bucket. */
export function netGroupSum(txns: Transaction[], keyOf: (t: Transaction) => string | undefined, lookup: Lookup): Group[] {
  const map = new Map<string, Group>()
  for (const t of txns) {
    const spend = isSpend(t, lookup)
    const refund = isCategorizedRefund(t, lookup)
    if (!spend && !refund) continue
    const key = keyOf(t) ?? ""
    const g = map.get(key) ?? { key, amount: 0, count: 0 }
    if (spend) {
      g.amount += t.amount
      g.count++
    } else {
      g.amount -= t.amount
    }
    map.set(key, g)
  }
  return [...map.values()]
    .map((g) => ({ ...g, amount: Math.round(g.amount * 100) / 100 }))
    .filter((g) => g.amount > 0 || g.count > 0)
    .sort((a, b) => b.amount - a.amount)
}

export const spendOnly = (txns: Transaction[], lookup: Lookup) => txns.filter((t) => isSpend(t, lookup))

export const inRange = (txns: Transaction[], range: MonthRange) =>
  txns.filter((t) => {
    const m = monthOf(t.date)
    return m >= range.from && m <= range.to
  })

/** Per-day net spending for one month (index 0 = day 1). */
export function dailySpend(txns: Transaction[], month: string, lookup: Lookup): { day: number; amount: number }[] {
  const days = Array.from({ length: daysInMonth(month) }, (_, i) => ({ day: i + 1, amount: 0 }))
  for (const t of txns) {
    if (monthOf(t.date) !== month) continue
    const idx = Number(t.date.slice(8, 10)) - 1
    if (isSpend(t, lookup)) days[idx].amount += t.amount
    else if (isCategorizedRefund(t, lookup)) days[idx].amount -= t.amount
  }
  for (const d of days) d.amount = Math.max(0, Math.round(d.amount * 100) / 100)
  return days
}

export type MonthRow = { month: string; total: number; invested: number; byCategory: Record<string, number> }

/** Month-by-month net spend split by category, plus investments, for trend charts. */
export function monthlySeries(txns: Transaction[], range: MonthRange, lookup: Lookup): MonthRow[] {
  const rows = new Map(monthsBetween(range.from, range.to).map((m) => [m, { month: m, total: 0, invested: 0, byCategory: {} as Record<string, number> }]))
  for (const t of txns) {
    const row = rows.get(monthOf(t.date))
    if (!row) continue
    if (isSpend(t, lookup)) {
      row.total += t.amount
      row.byCategory[t.categoryId] = (row.byCategory[t.categoryId] ?? 0) + t.amount
    } else if (isRefund(t, lookup)) {
      row.total -= t.amount
      if (isCategorizedRefund(t, lookup)) row.byCategory[t.categoryId] = (row.byCategory[t.categoryId] ?? 0) - t.amount
    } else if (kindOf(t, lookup) === "investment") row.invested += t.amount
  }
  return [...rows.values()]
}

export type ReimbursementFilter = "personal" | "for-others" | "reimbursable" | "pending" | "reimbursed" | "non-reimbursable" | "refunds"

/** Sentinel merchant/location filter value matching transactions without that field set. */
export const NO_MERCHANT = "__none__"
export const NO_LOCATION = "__none__"

export type TransactionFilter = {
  search?: string
  typeId?: string
  categoryId?: string
  categoryIds?: string[]
  subcategoryId?: string
  subcategoryIds?: string[]
  sourceId?: string
  sourceIds?: string[]
  merchantId?: string
  merchantIds?: string[]
  tag?: string
  tags?: string[]
  locationId?: string
  locationIds?: string[]
  personId?: string
  personIds?: string[]
  reimbursement?: ReimbursementFilter
  reimbursementSubcategoryId?: string
  reimbursementSubcategoryIds?: string[]
  minAmount?: number
  maxAmount?: number
}

const toSet = (many?: string[], one?: string) => (many?.length ? new Set(many) : one ? new Set([one]) : null)

export function filterTransactions(txns: Transaction[], f: TransactionFilter, lookup: Lookup): Transaction[] {
  const q = f.search?.trim().toLowerCase()
  const catSet = toSet(f.categoryIds, f.categoryId)
  const subSet = toSet(f.subcategoryIds, f.subcategoryId)
  const srcSet = toSet(f.sourceIds, f.sourceId)
  const merchantSet = toSet(f.merchantIds, f.merchantId)
  const tagSet = toSet(f.tags, f.tag)
  const locSet = toSet(f.locationIds, f.locationId)
  const personSet = toSet(f.personIds, f.personId)
  const reimbSubSet = toSet(f.reimbursementSubcategoryIds, f.reimbursementSubcategoryId)

  return txns.filter((t) => {
    if (f.typeId && t.typeId !== f.typeId) return false
    if (catSet && !catSet.has(t.categoryId)) return false
    if (subSet && !subSet.has(t.subcategoryId ?? NO_LOCATION)) return false
    if (srcSet && !srcSet.has(t.sourceId) && (!t.toSourceId || !srcSet.has(t.toSourceId))) return false
    if (merchantSet) {
      const key = t.merchantId ?? NO_MERCHANT
      if (!merchantSet.has(key)) return false
      // Inter-account / pass-through transfers and money transfers don't have merchants; keep them out of "No merchant" unless explicitly narrowed.
      if (key === NO_MERCHANT) {
        if (!f.typeId && kindOf(t, lookup) === "transfer" && !isRefund(t, lookup)) return false
        if (!catSet && !subSet && t.subcategoryId === "money-transfer") return false
      }
    }
    if (tagSet && !t.tags?.some((tg) => tagSet.has(tg))) return false
    if (locSet && !locSet.has(t.locationId ?? NO_LOCATION)) return false
    if (personSet && !personSet.has(t.personId ?? "")) return false
    if (reimbSubSet && !reimbSubSet.has(t.reimbursementSubcategoryId ?? "")) return false
    if (f.minAmount !== undefined && t.amount < f.minAmount) return false
    if (f.maxAmount !== undefined && t.amount > f.maxAmount) return false
    if (f.reimbursement) {
      switch (f.reimbursement) {
        case "personal":
          if (isForOthers(t, lookup)) return false
          break
        case "for-others":
          if (!isForOthers(t, lookup)) return false
          break
        case "reimbursable":
          if (!isReimbursable(t, lookup)) return false
          break
        case "pending":
          if (!isReimbursable(t, lookup) || t.reimbursed) return false
          break
        case "reimbursed":
          if (!isReimbursable(t, lookup) || !t.reimbursed) return false
          break
        case "non-reimbursable":
          if (!isNonReimbursable(t, lookup)) return false
          break
        case "refunds":
          if (!isRefund(t, lookup)) return false
          break
      }
    }
    if (q) {
      const hay = [
        t.payee,
        t.description,
        t.notes,
        t.merchantId && lookup.merchants.get(t.merchantId)?.name,
        lookup.categories.get(t.categoryId)?.name,
        t.subcategoryId && lookup.subcategories.get(t.subcategoryId)?.name,
        t.reimbursementSubcategoryId && lookup.reimbursementSubcategories.get(t.reimbursementSubcategoryId)?.name,
        t.locationId && lookup.locations.get(t.locationId),
        t.personId && lookup.people.get(t.personId),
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
