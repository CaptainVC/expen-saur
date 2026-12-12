import { isSpend, type Lookup } from "./taxonomy"
import type { Budget, Transaction } from "./types"
import { monthOf } from "./dates"

export const budgetAmountFor = (b: Budget, month: string) => b.overrides?.[month] ?? b.amount

export const budgetMatches = (b: Budget, t: Transaction) =>
  t.categoryId === b.categoryId && (!b.subcategoryId || t.subcategoryId === b.subcategoryId)

export type BudgetStatus = {
  budget: Budget
  limit: number
  spent: number
  remaining: number
  /** spent / limit (0 when limit is 0). */
  ratio: number
  state: "ok" | "warning" | "over"
}

/** Spending against each budget for one month. Refunds and non-expense types never count. */
export function budgetStatuses(budgets: Budget[], txns: Transaction[], month: string, lookup: Lookup): BudgetStatus[] {
  const monthSpend = txns.filter((t) => monthOf(t.date) === month && isSpend(t, lookup))
  return budgets.map((budget) => {
    const limit = budgetAmountFor(budget, month)
    const spent = monthSpend.filter((t) => budgetMatches(budget, t)).reduce((s, t) => s + t.amount, 0)
    const ratio = limit > 0 ? spent / limit : spent > 0 ? Infinity : 0
    return { budget, limit, spent, remaining: limit - spent, ratio, state: ratio > 1 ? "over" : ratio >= 0.8 ? "warning" : "ok" }
  })
}

/**
 * Totals without double counting: a subcategory budget is ignored in the total when its
 * parent category also has a budget (the category budget already includes it).
 */
export function budgetTotals(statuses: BudgetStatus[]) {
  const categoryBudgets = new Set(statuses.filter((s) => !s.budget.subcategoryId).map((s) => s.budget.categoryId))
  const counted = statuses.filter((s) => !s.budget.subcategoryId || !categoryBudgets.has(s.budget.categoryId))
  const limit = counted.reduce((a, s) => a + s.limit, 0)
  const spent = counted.reduce((a, s) => a + s.spent, 0)
  return { limit, spent, remaining: limit - spent, ratio: limit > 0 ? spent / limit : 0 }
}
