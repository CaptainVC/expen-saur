import { describe, expect, it } from "vitest"

import { defaultConfig } from "../defaults"
import { buildLookup } from "../taxonomy"
import {
  computeCategoryDeepDive,
  computeDimensionTrends,
  computeTrendsAnalysis,
  NO_SUBCATEGORY,
  scopeTransactions,
} from "../trends"
import type { Budget, Merchant, Transaction } from "../types"

const merchants: Merchant[] = [
  {
    id: "gym-pro",
    name: "Gym Pro",
    categoryId: "fitness",
    subcategoryId: "gym",
  },
  {
    id: "foodhub",
    name: "FoodHub",
    categoryId: "food",
    subcategoryId: "online-order",
  },
  {
    id: "ai-sub",
    name: "AI Sub",
    categoryId: "subscriptions",
    subcategoryId: "ai-subscription",
  },
]

const lookup = buildLookup(defaultConfig(), merchants)

let seq = 0
const txn = (p: Partial<Transaction>): Transaction => ({
  id: `tr-${++seq}`,
  date: "2026-10-05",
  amount: 100,
  typeId: "expense",
  categoryId: "food",
  sourceId: "bank-1",
  createdAt: "",
  updatedAt: "",
  ...p,
})

describe("trends analytics", () => {
  const now = new Date("2026-12-10T12:00:00Z")
  const range = { from: "2026-09", to: "2026-12" }

  const txns: Transaction[] = [
    // September 2026: 10000 rent + 2000 food + 1500 gym = 13500; income 60000; invest 15000
    txn({
      date: "2026-09-01",
      amount: 10000,
      categoryId: "housing",
      subcategoryId: "rent",
    }),
    txn({
      date: "2026-09-03",
      amount: 1500,
      categoryId: "fitness",
      subcategoryId: "gym",
      merchantId: "gym-pro",
    }),
    txn({
      date: "2026-09-05",
      amount: 2000,
      categoryId: "food",
      subcategoryId: "online-order",
      merchantId: "foodhub",
      tags: ["online"],
    }),
    txn({
      date: "2026-09-25",
      amount: 60000,
      typeId: "income",
      categoryId: "salary",
    }),
    txn({
      date: "2026-09-10",
      amount: 15000,
      typeId: "investment",
      categoryId: "mutual-fund",
    }),

    // October 2026: 10000 rent + 1500 gym + 4000 shopping - 1000 refund + 1000 food = 15500
    txn({
      date: "2026-10-01",
      amount: 10000,
      categoryId: "housing",
      subcategoryId: "rent",
    }),
    txn({
      date: "2026-10-04",
      amount: 1500,
      categoryId: "fitness",
      subcategoryId: "gym",
      merchantId: "gym-pro",
    }),
    txn({
      date: "2026-10-08",
      amount: 4000,
      categoryId: "shopping",
      subcategoryId: "clothes",
      locationId: "mumbai",
    }),
    txn({
      date: "2026-10-12",
      amount: 1000,
      categoryId: "shopping",
      subcategoryId: "clothes",
      refund: true,
    }),
    txn({
      date: "2026-10-15",
      amount: 1000,
      categoryId: "food",
      subcategoryId: "online-order",
      merchantId: "foodhub",
    }),
    txn({
      date: "2026-10-25",
      amount: 60000,
      typeId: "income",
      categoryId: "salary",
    }),
    txn({
      date: "2026-10-10",
      amount: 15000,
      typeId: "investment",
      categoryId: "mutual-fund",
    }),

    // November 2026: 11000 rent (hiked +1000!) + 1500 gym + 500 food + 6000 travel = 19000
    txn({
      date: "2026-11-01",
      amount: 11000,
      categoryId: "housing",
      subcategoryId: "rent",
    }),
    txn({
      date: "2026-11-04",
      amount: 1500,
      categoryId: "fitness",
      subcategoryId: "gym",
      merchantId: "gym-pro",
    }),
    txn({
      date: "2026-11-06",
      amount: 500,
      categoryId: "food",
      subcategoryId: "online-order",
      merchantId: "foodhub",
    }),
    txn({
      date: "2026-11-20",
      amount: 6000,
      categoryId: "travel",
      subcategoryId: "flight",
      locationId: "goa",
    }),
    txn({
      date: "2026-11-25",
      amount: 65000,
      typeId: "income",
      categoryId: "salary",
    }),
    txn({
      date: "2026-11-10",
      amount: 20000,
      typeId: "investment",
      categoryId: "mutual-fund",
    }),

    // December 2026 (MTD day 10 of 31): 11000 rent + 1500 gym = 12500
    txn({
      date: "2026-12-01",
      amount: 11000,
      categoryId: "housing",
      subcategoryId: "rent",
    }),
    txn({
      date: "2026-12-04",
      amount: 1500,
      categoryId: "fitness",
      subcategoryId: "gym",
      merchantId: "gym-pro",
    }),
  ]

  const budgets: Budget[] = [
    {
      id: "b-rent",
      categoryId: "housing",
      subcategoryId: "rent",
      amount: 10500,
    },
    { id: "b-food", categoryId: "food", amount: 2500 },
  ]

  it("excludes partial current month from benchmark stats when enabled and computes MTD projections", () => {
    const res = computeTrendsAnalysis({
      transactions: txns,
      budgets,
      range,
      lookup,
      excludeCurrentPartial: true,
      now,
    })

    expect(res.excludingPartial).toBe(true)
    expect(res.benchmarkMonths.map((m) => m.month)).toEqual([
      "2026-09",
      "2026-10",
      "2026-11",
    ])
    // Avg of 13500, 15500, 19000 = 16000; median = 15500
    expect(res.avgSpend).toBe(16000)
    expect(res.medianSpend).toBe(15500)
    expect(res.minMonth?.month).toBe("2026-09")
    expect(res.maxMonth?.month).toBe("2026-11")

    const dec = res.monthRows.find((r) => r.month === "2026-12")!
    expect(dec.isCurrent).toBe(true)
    expect(dec.elapsedDays).toBe(10)
    expect(dec.totalDays).toBe(31)
    expect(dec.netSpent).toBe(12500)
    expect(dec.dailyBurn).toBe(1250)
    expect(dec.projectedSpend).toBe(38750)

    // Including partial month brings avg down across all 4 months
    const incl = computeTrendsAnalysis({
      transactions: txns,
      budgets,
      range,
      lookup,
      excludeCurrentPartial: false,
      now,
    })
    expect(incl.excludingPartial).toBe(false)
    expect(incl.benchmarkMonths).toHaveLength(4)
    expect(incl.avgSpend).toBe(15125)
  })

  it("computes rolling 3-month average, MoM deltas, and category momentum", () => {
    const res = computeTrendsAnalysis({
      transactions: txns,
      budgets,
      range,
      lookup,
      excludeCurrentPartial: true,
      now,
    })
    const [sep, oct, nov] = res.monthRows
    expect(sep.rolling3).toBe(13500)
    expect(sep.momPct).toBeNull()
    expect(oct.rolling3).toBe(14500)
    expect(oct.momDelta).toBe(2000)
    expect(nov.rolling3).toBe(16000)
    expect(nov.topCategory).toEqual({ categoryId: "housing", amount: 11000 })

    const food = res.categories.find((c) => c.categoryId === "food")!
    // Food dropped from 2000 -> 1000 -> 500 across completed months
    expect(food.momentumDelta).toBeLessThan(0)
    expect(food.subcategories[0].subcategoryId).toBe("online-order")
    expect(food.topMerchants[0].merchantId).toBe("foodhub")
  })

  it("detects recurring commitments with drift and tracks current-month presence", () => {
    const res = computeTrendsAnalysis({
      transactions: txns,
      budgets,
      range,
      lookup,
      excludeCurrentPartial: true,
      now,
    })
    const rent = res.recurring.find((r) => r.subcategoryId === "rent")
    const gym = res.recurring.find((r) => r.merchantId === "gym-pro")

    expect(rent).toBeDefined()
    expect(rent?.monthsSeen).toBe(4)
    expect(rent?.seenInCurrentMonth).toBe(true)
    expect(rent?.typicalAmount).toBe(10500) // median of [10000, 10000, 11000, 11000]

    expect(gym).toBeDefined()
    expect(gym?.typicalAmount).toBe(1500)
    expect(gym?.driftAmount).toBe(0)
  })

  it("builds cumulative MTD pace comparison, daily heatmap streaks, and ticket distribution", () => {
    const res = computeTrendsAnalysis({
      transactions: txns,
      budgets,
      range,
      lookup,
      excludeCurrentPartial: true,
      now,
    })

    expect(res.pace.comparison).not.toBeNull()
    expect(res.pace.comparison?.latestMonth).toBe("2026-12")
    expect(res.pace.comparison?.cutoffDay).toBe(10)
    expect(res.pace.comparison?.latestAmount).toBe(12500)
    // By day 10: Sep=13500, Oct=15500 (refund is day 12, food day 15 -> 10000+1500+4000=15500), Nov=13000 -> avg=14000
    expect(res.pace.comparison?.typicalAmount).toBe(14000)
    expect(res.pace.comparison?.diffAmount).toBe(-1500)

    expect(res.heatmap.elapsedDays).toBe(30 + 31 + 30 + 10)
    expect(res.heatmap.noSpendDays).toBeGreaterThan(0)
    expect(res.heatmap.longestNoSpendStreak).toBeGreaterThan(0)
    expect(res.heatmap.maxDay?.date).toBe("2026-11-01")

    expect(res.tickets.buckets.find((b) => b.id === "big")?.count).toBe(5) // 4 rents + 1 flight
    expect(res.tickets.totalTxns).toBe(13) // 3 Sep + 4 Oct + 4 Nov + 2 Dec (refund excluded)
  })

  it("computes multi-month budget adherence history and dimension trends", () => {
    const res = computeTrendsAnalysis({
      transactions: txns,
      budgets,
      range,
      lookup,
      excludeCurrentPartial: true,
      now,
    })
    expect(res.budgetHistory).not.toBeNull()
    expect(res.budgetHistory?.months).toEqual([
      "2026-09",
      "2026-10",
      "2026-11",
      "2026-12",
    ])
    // Total budget = 13000; Sep total = 12000 (ok), Oct = 11000 (ok), Nov = 11500 (ok), Dec = 11000 (ok) -> 4/4
    expect(res.budgetHistory?.monthsOnTrack).toBe(4)

    const places = computeDimensionTrends(
      txns,
      res.months,
      res.benchmarkMonths,
      "locations",
      lookup
    )
    expect(places.map((p) => p.key)).toContain("goa")
    expect(places.map((p) => p.key)).toContain("mumbai")
  })

  it("scopes personal vs for-others expenses cleanly without dropping non-expense rows in personal mode", () => {
    const mixed: Transaction[] = [
      txn({ amount: 500, categoryId: "food" }),
      txn({
        amount: 1200,
        categoryId: "travel",
        reimbursementKind: "reimbursable",
      }),
      txn({ amount: 50000, typeId: "income", categoryId: "salary" }),
    ]
    const personal = scopeTransactions(mixed, "personal", lookup)
    const others = scopeTransactions(mixed, "for-others", lookup)
    expect(personal).toHaveLength(2)
    expect(others).toHaveLength(1)
    expect(others[0].amount).toBe(1200)
  })

  it("aligns cumulative pace with uncategorized refunds and formats huge category surges cleanly", () => {
    const refundTxns: Transaction[] = [
      txn({
        date: "2026-10-01",
        amount: 5000,
        categoryId: "housing",
        subcategoryId: "rent",
      }),
      txn({ date: "2026-10-02", amount: 500, categoryId: "travel" }),
      txn({ date: "2026-11-01", amount: 1000, categoryId: "travel" }),
      txn({
        date: "2026-11-05",
        amount: 5000,
        categoryId: "housing",
        subcategoryId: "rent",
      }),
      txn({
        date: "2026-12-01",
        amount: 5000,
        categoryId: "housing",
        subcategoryId: "rent",
      }),
      txn({ date: "2026-12-03", amount: 15000, categoryId: "travel" }),
      txn({
        date: "2026-12-05",
        amount: 1000,
        typeId: "transfer",
        categoryId: "refund",
      }),
    ]
    const res = computeTrendsAnalysis({
      transactions: refundTxns,
      budgets: [],
      range: { from: "2026-10", to: "2026-12" },
      lookup,
      excludeCurrentPartial: false,
      now,
    })
    const dec = res.monthRows.find((r) => r.month === "2026-12")!
    expect(dec.netSpent).toBe(19000)
    expect(res.pace.comparison?.latestAmount).toBe(19000)

    const catUp = res.insights.find((i) => i.id === "cat-up")
    expect(catUp?.title).toContain("surged")
    expect(catUp?.title).not.toContain("+1400%")
  })

  it("nets categorized refunds in recurring commitments and separates merchant categories", () => {
    const storeMerchants: Merchant[] = [
      ...merchants,
      { id: "souled-store", name: "The Souled Store" },
    ]
    const storeLookup = buildLookup(defaultConfig(), storeMerchants)
    const decOnly: Transaction[] = [
      // One-off clothes purchases + partial/full refunds at the same merchant as a recurring membership
      txn({
        date: "2026-12-02",
        amount: 1618.92,
        categoryId: "shopping",
        subcategoryId: "clothes",
        merchantId: "souled-store",
      }),
      txn({
        date: "2026-12-02",
        amount: 179.08,
        categoryId: "subscriptions",
        subcategoryId: "memberships",
        merchantId: "souled-store",
        tags: ["online", "recurring"],
      }),
      txn({
        date: "2026-12-06",
        amount: 1618.92,
        categoryId: "shopping",
        subcategoryId: "clothes",
        merchantId: "souled-store",
        refund: true,
      }),
      txn({
        date: "2026-12-21",
        amount: 11154,
        categoryId: "shopping",
        subcategoryId: "clothes",
        merchantId: "souled-store",
      }),
      txn({
        date: "2026-12-28",
        amount: 7106.02,
        categoryId: "shopping",
        subcategoryId: "clothes",
        merchantId: "souled-store",
        refund: true,
      }),
      // Recurring subscription with partial refund in the same month
      txn({
        date: "2026-12-05",
        amount: 1999,
        categoryId: "subscriptions",
        subcategoryId: "ai-subscription",
        merchantId: "ai-sub",
        tags: ["recurring"],
      }),
      txn({
        date: "2026-12-07",
        amount: 500,
        categoryId: "subscriptions",
        subcategoryId: "ai-subscription",
        merchantId: "ai-sub",
        refund: true,
      }),
      // Fully refunded recurring item should be excluded
      txn({
        date: "2026-12-03",
        amount: 1500,
        categoryId: "health",
        subcategoryId: "gym",
        merchantId: "gym-pro",
        tags: ["recurring"],
      }),
      txn({
        date: "2026-12-08",
        amount: 1500,
        categoryId: "health",
        subcategoryId: "gym",
        merchantId: "gym-pro",
        refund: true,
      }),
    ]

    const res = computeTrendsAnalysis({
      transactions: decOnly,
      budgets: [],
      range: { from: "2026-12", to: "2026-12" },
      lookup: storeLookup,
      excludeCurrentPartial: false,
      now: new Date("2026-12-29T12:00:00Z"),
    })

    const souledItems = res.recurring.filter(
      (r) => r.merchantId === "souled-store"
    )
    expect(souledItems).toHaveLength(1)
    expect(souledItems[0]).toMatchObject({
      categoryId: "subscriptions",
      subcategoryId: "memberships",
      typicalAmount: 179.08,
      totalAmount: 179.08,
    })

    const aiItem = res.recurring.find((r) => r.merchantId === "ai-sub")
    expect(aiItem).toMatchObject({
      typicalAmount: 1499,
      totalAmount: 1499,
    })

    expect(res.recurring.find((r) => r.merchantId === "gym-pro")).toBeUndefined()
  })

  it("filters category deep-dive spend, monthly curve, peak, shares, and top merchants by subcategories", () => {
    const foodMerchants: Merchant[] = [
      ...merchants,
      { id: "bistro", name: "Bistro" },
      { id: "corner-cafe", name: "Corner Cafe" },
    ]
    const foodLookup = buildLookup(defaultConfig(), foodMerchants)
    const foodTxns: Transaction[] = [
      // Sep: Dine-in 6000 (Bistro), Online 2000 (FoodHub), Uncategorized 500
      txn({
        date: "2026-09-05",
        amount: 6000,
        categoryId: "food",
        subcategoryId: "dine-in",
        merchantId: "bistro",
      }),
      txn({
        date: "2026-09-10",
        amount: 2000,
        categoryId: "food",
        subcategoryId: "online-order",
        merchantId: "foodhub",
      }),
      txn({
        date: "2026-09-12",
        amount: 500,
        categoryId: "food",
      }),
      // Oct: Online 4000 - 500 refund = 3500 (FoodHub), Cafe 1500 (Corner Cafe)
      txn({
        date: "2026-10-03",
        amount: 4000,
        categoryId: "food",
        subcategoryId: "online-order",
        merchantId: "foodhub",
      }),
      txn({
        date: "2026-10-06",
        amount: 500,
        categoryId: "food",
        subcategoryId: "online-order",
        merchantId: "foodhub",
        refund: true,
      }),
      txn({
        date: "2026-10-14",
        amount: 1500,
        categoryId: "food",
        subcategoryId: "cafes",
        merchantId: "corner-cafe",
      }),
    ]
    const analysis = computeTrendsAnalysis({
      transactions: foodTxns,
      budgets: [],
      range: { from: "2026-09", to: "2026-10" },
      lookup: foodLookup,
      excludeCurrentPartial: false,
      now: new Date("2026-11-01T12:00:00Z"),
    })
    const food = analysis.categories.find((c) => c.categoryId === "food")!
    expect(food.total).toBe(13500)
    expect(food.peak).toEqual({ month: "2026-09", amount: 8500 })

    // Default (null) returns all subcategories selected and full metrics
    const full = computeCategoryDeepDive({
      category: food,
      selectedSubIds: null,
      monthRows: analysis.monthRows,
      benchmarkMonths: analysis.benchmarkMonths,
      transactions: foodTxns,
      lookup: foodLookup,
    })
    expect(full.isFiltered).toBe(false)
    expect(full.total).toBe(13500)
    expect(full.shareOfCategory).toBe(1)
    expect(full.topMerchants.map((m) => m.merchantId)).toEqual([
      "bistro",
      "foodhub",
      "corner-cafe",
    ])

    // Exclude Dine-in -> Online (5500 net) + Cafes (1500) + Uncategorized (500) = 7500; peak shifts to Oct (5000)
    const noDineIn = computeCategoryDeepDive({
      category: food,
      selectedSubIds: ["online-order", "cafes", NO_SUBCATEGORY],
      monthRows: analysis.monthRows,
      benchmarkMonths: analysis.benchmarkMonths,
      transactions: foodTxns,
      lookup: foodLookup,
    })
    expect(noDineIn.isFiltered).toBe(true)
    expect(noDineIn.selectedSubcategoryCount).toBe(3)
    expect(noDineIn.total).toBe(7500)
    expect(noDineIn.avg).toBe(3750)
    expect(noDineIn.peak).toEqual({ month: "2026-10", amount: 5000 })
    expect(noDineIn.shareOfCategory).toBeCloseTo(7500 / 13500, 5)
    expect(noDineIn.monthly.map((m) => m.amount)).toEqual([2500, 5000])
    expect(noDineIn.topMerchants).toEqual([
      { merchantId: "foodhub", name: "FoodHub", total: 5500, count: 2 },
      { merchantId: "corner-cafe", name: "Corner Cafe", total: 1500, count: 1 },
    ])
    const dineInRow = noDineIn.subcategories.find(
      (s) => s.key === "dine-in"
    )!
    expect(dineInRow.selected).toBe(false)
    expect(dineInRow.filteredShare).toBe(0)
    const onlineRow = noDineIn.subcategories.find(
      (s) => s.key === "online-order"
    )!
    expect(onlineRow.selected).toBe(true)
    expect(onlineRow.filteredShare).toBeCloseTo(5500 / 7500, 5)

    // Filter strictly to uncategorized transactions
    const onlyNone = computeCategoryDeepDive({
      category: food,
      selectedSubIds: [NO_SUBCATEGORY],
      monthRows: analysis.monthRows,
      benchmarkMonths: analysis.benchmarkMonths,
      transactions: foodTxns,
      lookup: foodLookup,
    })
    expect(onlyNone.total).toBe(500)
    expect(onlyNone.topMerchants).toEqual([])

    // Empty selection zeros everything out cleanly
    const empty = computeCategoryDeepDive({
      category: food,
      selectedSubIds: [],
      monthRows: analysis.monthRows,
      benchmarkMonths: analysis.benchmarkMonths,
      transactions: foodTxns,
      lookup: foodLookup,
    })
    expect(empty.isFiltered).toBe(true)
    expect(empty.selectedSubcategoryCount).toBe(0)
    expect(empty.total).toBe(0)
    expect(empty.avg).toBe(0)
    expect(empty.peak).toBeNull()
    expect(empty.topMerchants).toEqual([])
  })
})
