import { describe, expect, it } from "vitest"

import { filterTransactions } from "../analytics"
import {
  elapsedDaysForPeriods,
  filterBySelectedPeriods,
  overviewDrillParams,
  overviewGroupSum,
  overviewKpiTotal,
  overviewPeriodSeries,
  toggleSelection,
} from "../dashboard-filters"
import { defaultConfig } from "../defaults"
import { buildLookup } from "../taxonomy"
import type { Transaction } from "../types"

const config = defaultConfig()
const lookup = buildLookup(config, [])

let n = 0
const txn = (p: Partial<Transaction>): Transaction => ({
  id: `df-${++n}`,
  date: "2026-04-10",
  amount: 100,
  typeId: "expense",
  categoryId: "food",
  sourceId: "bank-1",
  createdAt: "",
  updatedAt: "",
  ...p,
})

describe("dashboard interactive filters", () => {
  const sample: Transaction[] = [
    txn({ date: "2026-04-05", amount: 500, categoryId: "food", merchantId: "zomato" }),
    txn({ date: "2026-04-10", amount: 200, categoryId: "food", merchantId: "zomato", refund: true }),
    txn({ date: "2026-04-15", amount: 10000, typeId: "income", categoryId: "salary" }),
    txn({ date: "2026-05-03", amount: 3000, typeId: "investment", categoryId: "mutual-fund" }),
    txn({ date: "2026-05-12", amount: 800, categoryId: "travel", reimbursementKind: "reimbursable" }),
    txn({ date: "2026-06-01", amount: 1500, typeId: "transfer", categoryId: "inter-account", toSourceId: "bank-2" }),
    txn({ date: "2026-06-20", amount: 600, categoryId: "shopping", reimbursementKind: "reimbursable", reimbursed: true }),
  ]

  it("toggles multi-select items", () => {
    expect(toggleSelection([], "2026-04")).toEqual(["2026-04"])
    expect(toggleSelection(["2026-04"], "2026-06")).toEqual(["2026-04", "2026-06"])
    expect(toggleSelection(["2026-04", "2026-06"], "2026-04")).toEqual(["2026-06"])
  })

  it("filters transactions by multi-select months or days", () => {
    expect(filterBySelectedPeriods(sample, [], "month")).toHaveLength(sample.length)
    expect(filterBySelectedPeriods(sample, ["2026-04", "2026-06"], "month")).toHaveLength(5)
    expect(filterBySelectedPeriods(sample, ["2026-04-05", "2026-04-15"], "day")).toHaveLength(2)
  })

  it("calculates elapsed days for selected months and days", () => {
    const now = { month: "2026-06", day: 15 }
    expect(elapsedDaysForPeriods(["2026-04", "2026-05", "2026-06"], [], "month", now)).toBe(30 + 31 + 15)
    expect(elapsedDaysForPeriods(["2026-04", "2026-05", "2026-06"], ["2026-04", "2026-06"], "month", now)).toBe(30 + 15)
    expect(elapsedDaysForPeriods(["2026-04"], ["2026-04-05", "2026-04-10"], "day", now)).toBe(2)
  })

  it("computes monthly and daily series for single and multi-selected KPIs without double counting", () => {
    const range = { from: "2026-04", to: "2026-06" }
    const now = { month: "2026-06", day: 20 }

    expect(overviewPeriodSeries(sample, range, null, [], lookup, now).map((d) => d.amount)).toEqual([300, 800, 600])
    expect(overviewPeriodSeries(sample, range, null, ["inflow"], lookup, now).map((d) => d.amount)).toEqual([10000, 0, 0])
    expect(overviewPeriodSeries(sample, range, null, ["invested"], lookup, now).map((d) => d.amount)).toEqual([0, 3000, 0])
    expect(overviewPeriodSeries(sample, range, null, ["transfers"], lookup, now).map((d) => d.amount)).toEqual([0, 0, 1500])
    expect(overviewPeriodSeries(sample, range, null, ["pending"], lookup, now).map((d) => d.amount)).toEqual([0, 800, 0])
    expect(overviewPeriodSeries(sample, range, null, ["avg-per-day"], lookup, now).map((d) => d.amount)).toEqual([10, 25.81, 30])
    // Multi-select non-overlapping union
    expect(overviewPeriodSeries(sample, range, null, ["inflow", "invested"], lookup, now).map((d) => d.amount)).toEqual([10000, 3000, 0])
    // Multi-select overlapping union (pending is a subset of spent; must not double count)
    expect(overviewPeriodSeries(sample, range, null, ["spent", "pending"], lookup, now).map((d) => d.amount)).toEqual([300, 800, 600])

    // Single-month daily series
    const aprDaily = overviewPeriodSeries(sample, { from: "2026-04", to: "2026-04" }, "2026-04", ["inflow"], lookup, now)
    expect(aprDaily.find((d) => d.key === "2026-04-15")?.amount).toBe(10000)
    expect(aprDaily.find((d) => d.key === "2026-04-05")?.amount).toBe(0)
  })

  it("groups and totals categories across non-expense and multi-selected KPIs", () => {
    expect(overviewGroupSum(sample, (t) => t.categoryId, ["invested"], lookup)).toEqual([
      { key: "mutual-fund", amount: 3000, count: 1 },
    ])
    expect(overviewKpiTotal(sample, ["inflow", "invested"], lookup)).toBe(13000)
    expect(overviewKpiTotal(sample, ["spent", "pending"], lookup)).toBe(1700)
  })

  it("builds transaction drill-down params for contiguous, non-contiguous, daily, and KPI selections", () => {
    const fy = { preset: "this-fy", range: { from: "2026-04", to: "2026-12" } }
    expect(overviewDrillParams(fy, "all", ["2026-05"], null, [], config)).toEqual({
      from: "2026-05",
      to: "2026-05",
    })
    expect(overviewDrillParams(fy, "all", ["2026-05", "2026-06"], null, [], config)).toEqual({
      from: "2026-05",
      to: "2026-06",
    })
    expect(overviewDrillParams(fy, "all", ["2026-04", "2026-06"], null, ["inflow", "invested"], config)).toEqual({
      from: "2026-04",
      to: "2026-06",
      months: "2026-04,2026-06",
      types: "income,investment",
    })
    expect(overviewDrillParams(fy, "all", ["2026-04-05", "2026-04-15"], "2026-04", ["pending"], config)).toEqual({
      from: "2026-04",
      to: "2026-04",
      dates: "2026-04-05,2026-04-15",
      reimbursement: "pending",
    })
  })

  it("supports months, dates, and typeIds in filterTransactions", () => {
    expect(filterTransactions(sample, { months: ["2026-04", "2026-06"] }, lookup)).toHaveLength(5)
    expect(filterTransactions(sample, { dates: ["2026-04-05", "2026-05-03"] }, lookup)).toHaveLength(2)
    expect(filterTransactions(sample, { typeIds: ["income", "investment"] }, lookup)).toHaveLength(2)
  })
})
