import { describe, expect, it } from "vitest"

import { summarize } from "../analytics"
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
        txn({ amount: 200, typeId: "other-expense", categoryId: "reimbursable" }),
        txn({ amount: 300, typeId: "other-expense", categoryId: "reimbursable", reimbursed: true }),
        txn({ amount: 80, typeId: "transfer", categoryId: "refund" }),
        txn({ amount: 5000, typeId: "investment", categoryId: "mutual-fund" }),
        txn({ amount: 1000, typeId: "transfer", categoryId: "inter-account", toSourceId: "bank-2" }),
      ],
      lookup
    )
    expect(s).toMatchObject({ spent: 1000, refunds: 80, netSpent: 920, invested: 5000, transferred: 1000, pendingReimbursement: 200, spendCount: 3 })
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
