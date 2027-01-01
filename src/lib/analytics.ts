import { daysInMonth, monthOf, monthsBetween, type MonthRange } from "./dates"
import { isCategorizedRefund, isForOthers, isNonReimbursable, isRefund, isReimbursable, isSpend, kindOf, reimbursementKindOf, type Lookup } from "./taxonomy"
import type { PaymentSource, Transaction } from "./types"

/** Investment subcategories deducted at payroll before in-hand salary enters a bank account. */
export const PAYROLL_DEDUCTED_SUBCATEGORIES = new Set(["epf", "corporate-nps"])

/**
 * True when an investment is deducted at payroll before in-hand salary reaches liquid accounts
 * (explicit `payroll` source, or inherently pre-salary EPF / Corporate NPS subcategories).
 */
export function isPayrollInvestment(t: Transaction, lookup: Lookup): boolean {
  if (kindOf(t, lookup) !== "investment") return false
  if (lookup.sources.get(t.sourceId)?.kind === "payroll") return true
  return !!t.subcategoryId && PAYROLL_DEDUCTED_SUBCATEGORIES.has(t.subcategoryId)
}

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
  /** Total investments (bank/wallet + payroll retirement). */
  invested: number
  /** Investments funded out of liquid bank/wallet accounts (excludes payroll-deducted EPF/NPS). */
  bankInvested: number
  /** Investments deducted at payroll (e.g. EPF, Corporate NPS). */
  payrollInvested: number
  /** Payroll-deducted EPF contributions. */
  epfInvested: number
  /** Payroll-deducted NPS contributions. */
  npsInvested: number
  transferred: number
  income: number
  /** Net cash surplus from bank/wallet inflows after net spending and bank-funded investments. */
  netCashflow: number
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
    bankInvested: 0,
    payrollInvested: 0,
    epfInvested: 0,
    npsInvested: 0,
    transferred: 0,
    income: 0,
    netCashflow: 0,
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
        if (isPayrollInvestment(t, lookup)) {
          s.payrollInvested += t.amount
          if (t.subcategoryId === "epf") s.epfInvested += t.amount
          else if (t.subcategoryId === "corporate-nps" || t.subcategoryId === "nps-voluntary") s.npsInvested += t.amount
        } else {
          s.bankInvested += t.amount
        }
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
  s.netCashflow = s.income - s.netSpent - s.bankInvested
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

export type MonthRow = {
  month: string
  total: number
  income: number
  invested: number
  bankInvested: number
  payrollInvested: number
  epfInvested: number
  npsInvested: number
  netCashflow: number
  byCategory: Record<string, number>
  byInvestment: Record<string, number>
}

/** Month-by-month net spend, income, investments, and net cashflow for trend & cashflow charts. */
export function monthlySeries(txns: Transaction[], range: MonthRange, lookup: Lookup): MonthRow[] {
  const rows = new Map(
    monthsBetween(range.from, range.to).map((m) => [
      m,
      {
        month: m,
        total: 0,
        income: 0,
        invested: 0,
        bankInvested: 0,
        payrollInvested: 0,
        epfInvested: 0,
        npsInvested: 0,
        netCashflow: 0,
        byCategory: {} as Record<string, number>,
        byInvestment: {} as Record<string, number>,
      },
    ])
  )
  for (const t of txns) {
    const row = rows.get(monthOf(t.date))
    if (!row) continue
    if (isSpend(t, lookup)) {
      row.total += t.amount
      row.byCategory[t.categoryId] = (row.byCategory[t.categoryId] ?? 0) + t.amount
    } else if (isRefund(t, lookup)) {
      row.total -= t.amount
      if (isCategorizedRefund(t, lookup)) row.byCategory[t.categoryId] = (row.byCategory[t.categoryId] ?? 0) - t.amount
    } else if (kindOf(t, lookup) === "investment") {
      row.invested += t.amount
      if (isPayrollInvestment(t, lookup)) {
        row.payrollInvested += t.amount
        if (t.subcategoryId === "epf") row.epfInvested += t.amount
        else if (t.subcategoryId === "corporate-nps" || t.subcategoryId === "nps-voluntary") row.npsInvested += t.amount
      } else {
        row.bankInvested += t.amount
      }
      row.byInvestment[t.categoryId] = (row.byInvestment[t.categoryId] ?? 0) + t.amount
    } else if (kindOf(t, lookup) === "income") {
      row.income += t.amount
    }
  }
  for (const r of rows.values()) {
    r.netCashflow = r.income - r.total - r.bankInvested
  }
  return [...rows.values()]
}

export type AccountBalance = {
  source: PaymentSource
  opening: number
  openingDate?: string
  inflows: number
  outflows: number
  transfersIn: number
  transfersOut: number
  balance: number
}

export type AccountBalancesSummary = {
  accounts: AccountBalance[]
  /** Banks + wallets + cash (excludes app wallets and payroll). */
  banksAndWallets: number
  /** Prepaid & brokerage app wallets. */
  appWallets: number
  /** Positive figure representing net amount currently owed on credit cards (when CC balances are negative). */
  creditCardDues: number
  /** Net liquid position = banksAndWallets + appWallets - creditCardDues. */
  netLiquidCash: number
}

const r2 = (n: number) => Math.round(n * 100) / 100

/**
 * Pure cashflow running balance per payment source starting from each source's `openingBalance`
 * on `openingBalanceDate` (if set). Credit card balances are negative when money is owed.
 */
export function accountBalances(sources: PaymentSource[], txns: Transaction[], lookup: Lookup): AccountBalancesSummary {
  const map = new Map<string, AccountBalance>()
  for (const source of sources) {
    if (source.archived) continue
    const opening = source.openingBalance ?? 0
    map.set(source.id, {
      source,
      opening,
      openingDate: source.openingBalanceDate,
      inflows: 0,
      outflows: 0,
      transfersIn: 0,
      transfersOut: 0,
      balance: opening,
    })
  }

  const apply = (sourceId: string, date: string, fn: (acc: AccountBalance) => void) => {
    const acc = map.get(sourceId)
    if (!acc) return
    if (acc.openingDate && date < acc.openingDate) return
    fn(acc)
  }

  for (const t of txns) {
    const k = kindOf(t, lookup)
    const ref = isRefund(t, lookup)
    if (k === "income") {
      apply(t.sourceId, t.date, (a) => {
        a.inflows += t.amount
      })
    } else if (k === "expense") {
      apply(t.sourceId, t.date, (a) => {
        if (ref) a.inflows += t.amount
        else a.outflows += t.amount
      })
    } else if (k === "investment") {
      if (!isPayrollInvestment(t, lookup)) {
        apply(t.sourceId, t.date, (a) => {
          a.outflows += t.amount
        })
      }
    } else if (k === "transfer") {
      if (ref) {
        apply(t.sourceId, t.date, (a) => {
          a.inflows += t.amount
        })
      } else if (t.toSourceId) {
        apply(t.sourceId, t.date, (a) => {
          a.transfersOut += t.amount
        })
        apply(t.toSourceId, t.date, (a) => {
          a.transfersIn += t.amount
        })
      } else if (t.direction === "in") {
        apply(t.sourceId, t.date, (a) => {
          a.transfersIn += t.amount
        })
      } else {
        apply(t.sourceId, t.date, (a) => {
          a.transfersOut += t.amount
        })
      }
    }
  }

  let banksAndWallets = 0
  let appWallets = 0
  let ccNet = 0
  const accounts: AccountBalance[] = []

  for (const acc of map.values()) {
    acc.inflows = r2(acc.inflows)
    acc.outflows = r2(acc.outflows)
    acc.transfersIn = r2(acc.transfersIn)
    acc.transfersOut = r2(acc.transfersOut)
    acc.balance = r2(acc.opening + acc.inflows + acc.transfersIn - acc.outflows - acc.transfersOut)
    accounts.push(acc)
    if (acc.source.kind === "bank" || acc.source.kind === "wallet" || acc.source.kind === "cash") {
      banksAndWallets += acc.balance
    } else if (acc.source.kind === "app_wallet") {
      appWallets += acc.balance
    } else if (acc.source.kind === "credit_card") {
      ccNet += acc.balance
    }
  }

  const creditCardDues = r2(Math.max(0, -ccNet))
  return {
    accounts,
    banksAndWallets: r2(banksAndWallets),
    appWallets: r2(appWallets),
    creditCardDues,
    netLiquidCash: r2(banksAndWallets + appWallets + ccNet),
  }
}

export type ReimbursementFilter = "personal" | "for-others" | "reimbursable" | "pending" | "reimbursed" | "non-reimbursable" | "refunds"

/** Sentinel merchant/location filter value matching transactions without that field set. */
export const NO_MERCHANT = "__none__"
export const NO_LOCATION = "__none__"

export type TransactionFilter = {
  id?: string
  search?: string
  typeId?: string
  typeIds?: string[]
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
  needsReview?: boolean
  minAmount?: number
  maxAmount?: number
  months?: string[]
  dates?: string[]
}

const toSet = (many?: string[], one?: string) => (many?.length ? new Set(many) : one ? new Set([one]) : null)

export function filterTransactions(txns: Transaction[], f: TransactionFilter, lookup: Lookup): Transaction[] {
  const q = f.search?.trim().toLowerCase()
  const typeSet = toSet(f.typeIds, f.typeId)
  const catSet = toSet(f.categoryIds, f.categoryId)
  const subSet = toSet(f.subcategoryIds, f.subcategoryId)
  const srcSet = toSet(f.sourceIds, f.sourceId)
  const merchantSet = toSet(f.merchantIds, f.merchantId)
  const tagSet = toSet(f.tags, f.tag)
  const locSet = toSet(f.locationIds, f.locationId)
  const personSet = toSet(f.personIds, f.personId)
  const reimbSubSet = toSet(f.reimbursementSubcategoryIds, f.reimbursementSubcategoryId)
  const monthSet = f.months?.length ? new Set(f.months) : null
  const dateSet = f.dates?.length ? new Set(f.dates) : null

  return txns.filter((t) => {
    if (f.id && t.id !== f.id) return false
    if (monthSet && !monthSet.has(monthOf(t.date))) return false
    if (dateSet && !dateSet.has(t.date)) return false
    if (typeSet && !typeSet.has(t.typeId)) return false
    if (catSet && !catSet.has(t.categoryId)) return false
    if (subSet && !subSet.has(t.subcategoryId || NO_LOCATION)) return false
    if (srcSet && !srcSet.has(t.sourceId) && (!t.toSourceId || !srcSet.has(t.toSourceId))) return false
    if (merchantSet) {
      const key = t.merchantId ?? NO_MERCHANT
      if (!merchantSet.has(key)) return false
      // Inter-account / pass-through transfers and money transfers don't have merchants; keep them out of "No merchant" unless explicitly narrowed.
      if (key === NO_MERCHANT) {
        if (!typeSet && kindOf(t, lookup) === "transfer" && !isRefund(t, lookup)) return false
        if (!catSet && !subSet && t.subcategoryId === "money-transfer") return false
      }
    }
    if (tagSet && !t.tags?.some((tg) => tagSet.has(tg))) return false
    if (locSet && !locSet.has(t.locationId ?? NO_LOCATION)) return false
    if (personSet && !personSet.has(t.personId ?? "")) return false
    if (reimbSubSet) {
      const key = t.reimbursementSubcategoryId || NO_LOCATION
      if (key === NO_LOCATION && !isForOthers(t, lookup)) return false
      if (!reimbSubSet.has(key)) return false
    }
    if (f.needsReview !== undefined && !!t.needsReview !== f.needsReview) return false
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
        t.reviewReason,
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

export type ReviewBuckets = {
  needsReview: Transaction[]
  pendingReimbursement: Transaction[]
  missingSubcategory: Transaction[]
  brokenReferences: Transaction[]
}

/** Collect transactions requiring manual attention in the Review tab. */
export function collectReviewBuckets(txns: Transaction[], lookup: Lookup): ReviewBuckets {
  const needsReview: Transaction[] = []
  const pendingReimbursement: Transaction[] = []
  const missingSubcategory: Transaction[] = []
  const brokenReferences: Transaction[] = []

  const categoriesWithActiveSubs = new Set<string>()
  for (const s of lookup.subcategories.values()) {
    if (!s.archived) categoriesWithActiveSubs.add(s.categoryId)
  }

  for (const t of txns) {
    if (t.needsReview) needsReview.push(t)
    if (isReimbursable(t, lookup) && !t.reimbursed) pendingReimbursement.push(t)
    if (!lookup.categories.has(t.categoryId) || !lookup.sources.has(t.sourceId) || !lookup.types.has(t.typeId)) {
      brokenReferences.push(t)
    }
    const hasSub =
      !!t.subcategoryId ||
      (!!t.reimbursementSubcategoryId && (t.categoryId === "non-reimbursable" || !!lookup.categories.get(t.categoryId)?.reimbursable))
    if (!hasSub && categoriesWithActiveSubs.has(t.categoryId)) {
      missingSubcategory.push(t)
    }
  }
  return { needsReview, pendingReimbursement, missingSubcategory, brokenReferences }
}

/** Return a copy of `t` with review flags removed cleanly (no stray undefined keys). */
export function clearReview(t: Transaction, now = new Date().toISOString()): Transaction {
  const next: Transaction = { ...t, updatedAt: now }
  delete next.needsReview
  delete next.reviewReason
  return next
}

export const sortByDateDesc = (txns: Transaction[]) =>
  [...txns].sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date)))
