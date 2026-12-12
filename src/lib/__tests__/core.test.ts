import { describe, expect, it } from "vitest"

import { filterTransactions, monthlySeries, netGroupSum, NO_MERCHANT, summarize } from "../analytics"
import { budgetStatuses, budgetTotals } from "../budgets"
import { defaultConfig } from "../defaults"
import { findMerchant, suggestMerchants } from "../merchants"
import { buildLookup } from "../taxonomy"
import type { Budget, Merchant, Transaction } from "../types"

const lookup = buildLookup(defaultConfig(), [])
let n = 0
const txn = (p: Partial<Transaction>): Transaction => ({
  id: `t${++n}`,
  date: "2026-12-05",
  amount: 100,
  typeId: "expense",
  categoryId: "food",
  sourceId: "bank-1",
  createdAt: "",
  updatedAt: "",
  ...p,
})

describe("summarize", () => {
  it("separates spending, refunds, investments, transfers and pending reimbursements", () => {
    const s = summarize(
      [
        txn({ amount: 500 }),
        txn({ amount: 200, reimbursementKind: "reimbursable", reimbursementSubcategoryId: "friends-split" }),
        txn({ amount: 300, reimbursementKind: "reimbursable", reimbursementSubcategoryId: "work-reimb", reimbursed: true }),
        txn({ amount: 80, typeId: "transfer", categoryId: "refund" }),
        txn({ amount: 5000, typeId: "investment", categoryId: "mutual-fund" }),
        txn({ amount: 1000, typeId: "transfer", categoryId: "inter-account", toSourceId: "bank-2" }),
      ],
      lookup
    )
    expect(s).toMatchObject({ spent: 1000, personalSpent: 500, reimbursableSpent: 500, nonReimbursableSpent: 0, refunds: 80, netSpent: 920, invested: 5000, transferred: 1000, pendingReimbursement: 200, spendCount: 3 })
  })

  it("tracks orthogonal reimbursable and non-reimbursable expenses across regular categories", () => {
    const txns = [
      txn({ amount: 400, categoryId: "food" }),
      txn({ amount: 979, categoryId: "subscriptions", subcategoryId: "recharges", reimbursementKind: "non-reimbursable", reimbursementSubcategoryId: "family-support" }),
      txn({ amount: 600, categoryId: "entertainment", subcategoryId: "cinema", reimbursementKind: "reimbursable", reimbursementSubcategoryId: "friends-split" }),
      txn({ amount: 1200, categoryId: "travel", reimbursementKind: "reimbursable", reimbursementSubcategoryId: "work-reimb", reimbursed: true }),
    ]
    const s = summarize(txns, lookup)
    expect(s).toMatchObject({ spent: 3179, personalSpent: 400, reimbursableSpent: 1800, nonReimbursableSpent: 979, pendingReimbursement: 600 })
    expect(filterTransactions(txns, { reimbursement: "personal" }, lookup)).toHaveLength(1)
    expect(filterTransactions(txns, { reimbursement: "pending" }, lookup)).toHaveLength(1)
    expect(filterTransactions(txns, { reimbursement: "reimbursed" }, lookup)).toHaveLength(1)
    expect(filterTransactions(txns, { reimbursement: "non-reimbursable", reimbursementSubcategoryId: "family-support" }, lookup)).toHaveLength(1)
    expect(filterTransactions(txns, { search: "friends / split" }, lookup)).toHaveLength(1)
  })

  it("filters by multiple merchants and transactions with no merchant", () => {
    const txns = [
      txn({ amount: 100, merchantId: "zomato" }),
      txn({ amount: 200, merchantId: "swiggy" }),
      txn({ amount: 300 }),
      txn({ amount: 5000, typeId: "transfer", categoryId: "inter-account", toSourceId: "bank-2" }),
      txn({ amount: 500, categoryId: "other", subcategoryId: "money-transfer" }),
    ]
    expect(filterTransactions(txns, { merchantIds: [NO_MERCHANT] }, lookup)).toHaveLength(1)
    expect(filterTransactions(txns, { typeId: "transfer", merchantIds: [NO_MERCHANT] }, lookup)).toHaveLength(1)
    expect(filterTransactions(txns, { categoryId: "other", merchantIds: [NO_MERCHANT] }, lookup)).toHaveLength(1)
    expect(filterTransactions(txns, { merchantIds: ["zomato", "swiggy"] }, lookup)).toHaveLength(2)
    expect(filterTransactions(txns, { merchantIds: [NO_MERCHANT, "zomato"] }, lookup)).toHaveLength(2)
  })

  it("nets categorized refunds against categories, merchants, trends and budgets", () => {
    const txns = [
      txn({ amount: 5000, categoryId: "shopping", subcategoryId: "clothes", merchantId: "myntra" }),
      txn({ amount: 2000, categoryId: "shopping", subcategoryId: "clothes", merchantId: "myntra", refund: true }),
      txn({ amount: 400, categoryId: "food", subcategoryId: "online-order", merchantId: "zomato" }),
    ]
    expect(summarize(txns, lookup)).toMatchObject({ spent: 5400, refunds: 2000, netSpent: 3400, personalSpent: 3400 })
    expect(netGroupSum(txns, (t) => t.categoryId, lookup)).toEqual([
      { key: "shopping", amount: 3000, count: 1 },
      { key: "food", amount: 400, count: 1 },
    ])
    expect(netGroupSum(txns, (t) => t.merchantId, lookup)).toEqual([
      { key: "myntra", amount: 3000, count: 1 },
      { key: "zomato", amount: 400, count: 1 },
    ])
    const [dec] = monthlySeries(txns, { from: "2026-12", to: "2026-12" }, lookup)
    expect(dec).toMatchObject({ total: 3400, byCategory: { shopping: 3000, food: 400 } })
    const [shopBudget] = budgetStatuses([{ id: "b1", categoryId: "shopping", subcategoryId: "clothes", amount: 4000 }], txns, "2026-12", lookup)
    expect(shopBudget).toMatchObject({ spent: 3000, remaining: 1000, state: "ok" })
    expect(filterTransactions(txns, { reimbursement: "refunds" }, lookup)).toHaveLength(1)
  })

  it("supports multi-select categories, subcategories, locations and amount bounds", () => {
    const txns = [
      txn({ amount: 200, categoryId: "food", subcategoryId: "online-order", locationId: "bengaluru" }),
      txn({ amount: 1500, categoryId: "shopping", subcategoryId: "clothes", locationId: "ahmedabad" }),
      txn({ amount: 4000, categoryId: "travel", subcategoryId: "flight", locationId: "goa" }),
    ]
    expect(filterTransactions(txns, { categoryIds: ["food", "shopping"] }, lookup)).toHaveLength(2)
    expect(filterTransactions(txns, { subcategoryIds: ["clothes", "flight"] }, lookup)).toHaveLength(2)
    expect(filterTransactions(txns, { locationIds: ["ahmedabad", "goa"] }, lookup)).toHaveLength(2)
    expect(filterTransactions(txns, { minAmount: 500, maxAmount: 2000 }, lookup)).toHaveLength(1)
  })
})

describe("budgets", () => {
  const budgets: Budget[] = [
    { id: "food", categoryId: "food", amount: 1000, overrides: { "2026-11": 500 } },
    { id: "online", categoryId: "food", subcategoryId: "online-order", amount: 300 },
    { id: "travel", categoryId: "travel", amount: 400 },
  ]
  const txns = [
    txn({ amount: 250, subcategoryId: "online-order" }),
    txn({ amount: 150, subcategoryId: "online-order" }),
    txn({ amount: 100, subcategoryId: "fruits" }),
    txn({ amount: 50, typeId: "transfer", categoryId: "refund" }),
    txn({ amount: 999, date: "2026-11-30" }),
  ]

  it("tracks category and subcategory budgets for the month only", () => {
    const [food, online, travel] = budgetStatuses(budgets, txns, "2026-12", lookup)
    expect(food).toMatchObject({ limit: 1000, spent: 500, state: "ok" })
    expect(online).toMatchObject({ limit: 300, spent: 400, remaining: -100, state: "over" })
    expect(travel).toMatchObject({ spent: 0, ratio: 0 })
  })

  it("applies per-month overrides", () => {
    expect(budgetStatuses(budgets, txns, "2026-11", lookup)[0]).toMatchObject({ limit: 500, spent: 999, state: "over" })
  })

  it("does not double count subcategory budgets inside a budgeted category", () => {
    expect(budgetTotals(budgetStatuses(budgets, txns, "2026-12", lookup))).toMatchObject({ limit: 1400, spent: 500 })
  })
})

describe("merchant matching", () => {
  const merchants: Merchant[] = [
    { id: "cc", name: "Corner Cafe", aliases: ["CC"] },
    { id: "old", name: "Corner Canteen", archived: true },
    { id: "kb", name: "King's Bakery" },
    { id: "bl", name: "Bakery Lane" },
  ]
  it("finds by name or alias ignoring case and punctuation", () => {
    expect(findMerchant(merchants, "cc")?.id).toBe("cc")
    expect(findMerchant(merchants, "kings bakery")?.id).toBe("kb")
    expect(findMerchant(merchants, "corner canteen")).toBeUndefined()
  })
  it("ranks prefix matches before substring matches and skips archived", () => {
    expect(suggestMerchants(merchants, "cor").map((m) => m.id)).toEqual(["cc"])
    expect(suggestMerchants(merchants, "bakery").map((m) => m.id)).toEqual(["bl", "kb"])
  })
})
