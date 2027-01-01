import { describe, expect, it } from "vitest"

import { filterFromParams, listParamsFromState } from "../../components/tabs/transactions"
import { accountBalances, clearReview, collectReviewBuckets, filterTransactions, monthlySeries, netGroupSum, NO_LOCATION, NO_MERCHANT, summarize } from "../analytics"
import { budgetStatuses, budgetTotals } from "../budgets"
import { defaultConfig } from "../defaults"
import { findMerchant, merchantStats, repeatPayees, suggestMerchants } from "../merchants"
import { buildLookup, validateConfig } from "../taxonomy"
import type { Budget, Merchant, PaymentSource, Transaction } from "../types"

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

  it("filters for-others transactions with no reimbursement subcategory without matching personal spends", () => {
    const personal = txn({ amount: 400, categoryId: "food" })
    const nonReimbNoSub = txn({ amount: 1116, categoryId: "shopping", reimbursementKind: "non-reimbursable" })
    const nonReimbFamily = txn({ amount: 900, categoryId: "shopping", reimbursementKind: "non-reimbursable", reimbursementSubcategoryId: "family-support" })
    const reimbNoSub = txn({ amount: 500, categoryId: "travel", reimbursementKind: "reimbursable" })
    const txns = [personal, nonReimbNoSub, nonReimbFamily, reimbNoSub]

    expect(filterTransactions(txns, { reimbursementSubcategoryIds: [NO_LOCATION] }, lookup).map((t) => t.id)).toEqual([nonReimbNoSub.id, reimbNoSub.id])
    expect(filterTransactions(txns, { reimbursement: "non-reimbursable", reimbursementSubcategoryIds: [NO_LOCATION] }, lookup).map((t) => t.id)).toEqual([nonReimbNoSub.id])
    expect(filterTransactions(txns, { reimbursement: "non-reimbursable", reimbursementSubcategoryId: NO_LOCATION }, lookup).map((t) => t.id)).toEqual([nonReimbNoSub.id])
    expect(filterTransactions(txns, { reimbursement: "non-reimbursable", reimbursementSubcategoryIds: [NO_LOCATION, "family-support"] }, lookup).map((t) => t.id)).toEqual([nonReimbNoSub.id, nonReimbFamily.id])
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

  it("isolates a single transaction by id even when date, merchant, category, tags and amount match", () => {
    const target = txn({ id: "txn-target", date: "2026-11-29", amount: 624, categoryId: "food", subcategoryId: "online-order", merchantId: "zomato", tags: ["poha"] })
    const sibling = txn({ id: "txn-sibling", date: "2026-11-29", amount: 624, categoryId: "food", subcategoryId: "online-order", merchantId: "zomato", tags: ["poha"] })
    const otherDay = txn({ id: "txn-other", date: "2026-12-19", amount: 227, categoryId: "food", subcategoryId: "online-order", merchantId: "zomato", tags: ["poha"] })
    expect(filterTransactions([target, sibling, otherDay], { id: "txn-target" }, lookup)).toEqual([target])
    expect(filterTransactions([target, sibling, otherDay], { id: "missing" }, lookup)).toEqual([])
  })

  it("round-trips the txn query parameter for single-transaction list links", () => {
    const parsed = filterFromParams(new URLSearchParams("from=2026-11&to=2026-11&txn=txn-target"))
    expect(parsed.id).toBe("txn-target")
    const serialized = listParamsFromState({ preset: "custom", range: { from: "2026-11", to: "2026-11" } }, parsed)
    expect(serialized).toMatchObject({ from: "2026-11", to: "2026-11", txn: "txn-target" })
    expect(listParamsFromState({ preset: "custom", range: { from: "2026-11", to: "2026-11" } }, { ...parsed, id: undefined }).txn).toBeUndefined()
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
  it("nets refunds in merchantStats and repeatPayees instead of double-counting them", () => {
    const txns = [
      txn({ amount: 11154, categoryId: "shopping", subcategoryId: "clothes", merchantId: "cc" }),
      txn({ amount: 7106.02, categoryId: "shopping", subcategoryId: "clothes", merchantId: "cc", refund: true }),
      txn({ amount: 500, categoryId: "food", payee: "Local Cafe" }),
      txn({ amount: 200, categoryId: "food", payee: "Local Cafe", refund: true }),
      txn({ amount: 100, typeId: "transfer", categoryId: "refund", merchantId: "kb" }),
      txn({ amount: 400, categoryId: "food", merchantId: "kb" }),
    ]
    const stats = merchantStats(txns, lookup)
    expect(stats.get("cc")).toMatchObject({ count: 2, total: 4047.98 })
    expect(stats.get("kb")).toMatchObject({ count: 2, total: 300 })

    const payees = repeatPayees(txns, 2, lookup)
    expect(payees).toHaveLength(1)
    expect(payees[0]).toMatchObject({ name: "Local Cafe", count: 2, total: 300 })
  })
})

describe("accountBalances and cashflow", () => {
  it("tracks opening balances, CC bill payoff, app wallet top-up + SIP, pass-through in/out, and payroll separation", () => {
    const cfg = defaultConfig()
    const sources: PaymentSource[] = [
      { id: "bank-1", name: "Bank", kind: "bank", openingBalance: 10000, openingBalanceDate: "2026-04-01" },
      { id: "card-1", name: "Card", kind: "credit_card", openingBalance: -3000, openingBalanceDate: "2026-04-01" },
      { id: "app-w", name: "Invest Wallet", kind: "app_wallet", openingBalance: 0, openingBalanceDate: "2026-04-01" },
      { id: "payroll", name: "Payroll", kind: "payroll" },
    ]
    cfg.sources = sources
    const l = buildLookup(cfg, [])
    const txns: Transaction[] = [
      // Before openingBalanceDate -> ignored by balance calculation
      txn({ date: "2026-03-31", amount: 9999, typeId: "expense", categoryId: "food", sourceId: "bank-1" }),
      // Pay off opening March CC bill from bank
      txn({ date: "2026-04-02", amount: 3000, typeId: "transfer", categoryId: "inter-account", sourceId: "bank-1", toSourceId: "card-1" }),
      // Salary inflow
      txn({ date: "2026-04-28", amount: 50000, typeId: "income", categoryId: "salary", sourceId: "bank-1" }),
      // Bank MF SIP + App Wallet funding + US Stock SIP from App Wallet + Payroll EPF & Corporate NPS
      txn({ date: "2026-04-03", amount: 10000, typeId: "investment", categoryId: "mutual-fund", sourceId: "bank-1" }),
      txn({ date: "2026-04-10", amount: 5000, typeId: "transfer", categoryId: "app-wallet", sourceId: "bank-1", toSourceId: "app-w" }),
      txn({ date: "2026-04-13", amount: 1200, typeId: "investment", categoryId: "us-stocks", sourceId: "app-w" }),
      txn({ date: "2026-04-28", amount: 8000, typeId: "investment", categoryId: "retirement", subcategoryId: "epf", sourceId: "payroll" }),
      txn({ date: "2026-04-28", amount: 4000, typeId: "investment", categoryId: "retirement", subcategoryId: "corporate-nps", sourceId: "payroll" }),
      // Card spend + categorized refund
      txn({ date: "2026-04-15", amount: 1500, typeId: "expense", categoryId: "food", sourceId: "card-1" }),
      txn({ date: "2026-04-16", amount: 200, typeId: "expense", categoryId: "food", sourceId: "card-1", refund: true }),
      // Pass-through in & out
      txn({ date: "2026-04-20", amount: 1400, typeId: "transfer", categoryId: "pass-through", sourceId: "bank-1", direction: "in" }),
      txn({ date: "2026-04-21", amount: 1400, typeId: "transfer", categoryId: "pass-through", sourceId: "bank-1", direction: "out" }),
    ]

    const bal = accountBalances(sources, txns, l)
    const byId = new Map(bal.accounts.map((a) => [a.source.id, a.balance]))
    // Bank: 10000 - 3000 + 50000 - 10000 - 5000 + 1400 - 1400 = 42000
    expect(byId.get("bank-1")).toBe(42000)
    // Card: -3000 + 3000 - 1500 + 200 = -1300 (1300 due)
    expect(byId.get("card-1")).toBe(-1300)
    // App wallet: 0 + 5000 - 1200 = 3800
    expect(byId.get("app-w")).toBe(3800)
    expect(bal.creditCardDues).toBe(1300)
    expect(bal.netLiquidCash).toBe(42000 + 3800 - 1300)

    const aprOnly = txns.filter((x) => x.date >= "2026-04-01")
    const sum = summarize(aprOnly, l)
    expect(sum.income).toBe(50000)
    expect(sum.netSpent).toBe(1300)
    expect(sum.bankInvested).toBe(11200)
    expect(sum.epfInvested).toBe(8000)
    expect(sum.npsInvested).toBe(4000)
    expect(sum.payrollInvested).toBe(12000)
    expect(sum.invested).toBe(23200)
    expect(sum.netCashflow).toBe(50000 - 1300 - 11200)

    const ms = monthlySeries(aprOnly, { from: "2026-04", to: "2026-04" }, l)
    expect(ms[0].income).toBe(50000)
    expect(ms[0].bankInvested).toBe(11200)
    expect(ms[0].epfInvested).toBe(8000)
    expect(ms[0].npsInvested).toBe(4000)
    expect(ms[0].payrollInvested).toBe(12000)
    expect(ms[0].netCashflow).toBe(37500)
  })

  it("excludes EPF and Corporate NPS from net cashflow and liquid balances even when logged with a bank source, while keeping voluntary bank-funded NPS in bank outflows", () => {
    const cfg = defaultConfig()
    const l = buildLookup(cfg, [])
    const txns: Transaction[] = [
      txn({ date: "2026-12-28", amount: 100000, typeId: "income", categoryId: "salary", sourceId: "bank-1" }),
      txn({ date: "2026-12-10", amount: 20000, typeId: "expense", categoryId: "food", sourceId: "bank-1" }),
      txn({ date: "2026-12-03", amount: 15000, typeId: "investment", categoryId: "mutual-fund", subcategoryId: "mf-sip", sourceId: "bank-1" }),
      // Logged with bank-1 instead of payroll — still pre-salary payroll deductions
      txn({ date: "2026-12-28", amount: 16884, typeId: "investment", categoryId: "retirement", subcategoryId: "epf", sourceId: "bank-1" }),
      txn({ date: "2026-12-28", amount: 9849, typeId: "investment", categoryId: "retirement", subcategoryId: "corporate-nps", sourceId: "bank-1" }),
      // Voluntary NPS paid out of wallet — post-salary outflow
      txn({ date: "2026-12-18", amount: 250, typeId: "investment", categoryId: "retirement", subcategoryId: "nps-voluntary", sourceId: "wallet-1" }),
    ]

    const sum = summarize(txns, l)
    expect(sum.bankInvested).toBe(15250)
    expect(sum.epfInvested).toBe(16884)
    expect(sum.npsInvested).toBe(9849)
    expect(sum.payrollInvested).toBe(26733)
    expect(sum.invested).toBe(15250 + 26733)
    expect(sum.netCashflow).toBe(100000 - 20000 - 15250)

    const [dec] = monthlySeries(txns, { from: "2026-12", to: "2026-12" }, l)
    expect(dec.bankInvested).toBe(15250)
    expect(dec.epfInvested).toBe(16884)
    expect(dec.npsInvested).toBe(9849)
    expect(dec.payrollInvested).toBe(26733)
    expect(dec.netCashflow).toBe(64750)

    const bal = accountBalances(cfg.sources, txns, l)
    const byId = new Map(bal.accounts.map((a) => [a.source.id, a.balance]))
    expect(byId.get("bank-1")).toBe(100000 - 20000 - 15000)
    expect(byId.get("wallet-1")).toBe(-250)
    expect(bal.netLiquidCash).toBe(64750)
  })
})

describe("defaultConfig", () => {
  it("produces a valid taxonomy with no duplicate ids or broken parent links", () => {
    const cfg = defaultConfig()
    expect(validateConfig(cfg)).toEqual([])
    expect(cfg.sources.some((s) => s.id === "payroll" && s.kind === "payroll")).toBe(true)
    expect(cfg.categories.some((c) => c.id === "education" && c.typeId === "expense")).toBe(true)
    expect(cfg.categories.some((c) => c.id === "fitness" && c.typeId === "expense" && c.name === "Sports & Fitness")).toBe(true)
    expect(cfg.subcategories.some((s) => s.id === "gym" && s.categoryId === "fitness")).toBe(true)
    expect(cfg.subcategories.some((s) => s.id === "sports" && s.categoryId === "fitness")).toBe(true)
    expect(cfg.subcategories.some((s) => s.id === "sports-gear" && s.categoryId === "fitness" && s.name === "Sports Equipment")).toBe(true)
    expect(cfg.subcategories.some((s) => s.id === "toiletries" && s.categoryId === "personal-care" && s.name === "Toiletries")).toBe(true)
    expect(cfg.subcategories.some((s) => s.id === "toiletries" && s.categoryId === "housing")).toBe(false)
    expect(cfg.subcategories.some((s) => s.id === "outing" && s.categoryId === "entertainment" && s.name === "Outing")).toBe(true)
    expect(cfg.subcategories.some((s) => s.id === "travel-luggage" && s.categoryId === "shopping")).toBe(true)
    expect(cfg.subcategories.some((s) => s.id === "street-food-chai" && s.categoryId === "food")).toBe(true)
  })
})

describe("review queue", () => {
  it("collects flagged transactions, filters/searches by review reason, and clears review fields cleanly", () => {
    const flagged = txn({ amount: 629, subcategoryId: "others", categoryId: "shopping", needsReview: true, reviewReason: "Amazon ASSPL — confirm personal vs reimbursable" })
    const missingSub = txn({ amount: 150, categoryId: "food" })
    const pendingReimb = txn({ amount: 500, categoryId: "travel", subcategoryId: "cab", reimbursementKind: "reimbursable" })
    const broken = txn({ amount: 200, categoryId: "deleted-cat" })
    const clean = txn({ amount: 120, categoryId: "food", subcategoryId: "online-order" })

    const txns = [flagged, missingSub, pendingReimb, broken, clean]
    const buckets = collectReviewBuckets(txns, lookup)

    expect(buckets.needsReview).toEqual([flagged])
    expect(buckets.pendingReimbursement).toEqual([pendingReimb])
    expect(buckets.missingSubcategory).toEqual([missingSub])
    expect(buckets.brokenReferences).toEqual([broken])

    expect(filterTransactions(txns, { needsReview: true }, lookup)).toEqual([flagged])
    expect(filterTransactions(txns, { needsReview: false }, lookup)).toHaveLength(4)
    expect(filterTransactions(txns, { search: "asspl" }, lookup)).toEqual([flagged])

    const resolved = clearReview(flagged, "2026-12-28T12:00:00.000Z")
    expect(resolved.needsReview).toBeUndefined()
    expect(resolved.reviewReason).toBeUndefined()
    expect("needsReview" in resolved).toBe(false)
    expect("reviewReason" in resolved).toBe(false)
    expect(resolved.updatedAt).toBe("2026-12-28T12:00:00.000Z")
  })
})

